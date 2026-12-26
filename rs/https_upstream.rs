//! Exercise the HTTP listener, route engine and HTTPS client on loopback.
//! Only the test proxy trusts the temporary certificate.

use super::*;
use http_body_util::Empty;
use tokio_rustls::TlsAcceptor;
use tokio_rustls::rustls::{
    ClientConfig, RootCertStore, ServerConfig, pki_types::PrivatePkcs8KeyDer,
};

async fn through_proxy(proxy: FBIProxy) -> Response<Bytes> {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let proxy = Arc::new(proxy);
    let serve = async {
        let (stream, _) = listener.accept().await.unwrap();
        http1::Builder::new()
            .keep_alive(false)
            .serve_connection(
                TokioIo::new(stream),
                service_fn(|req| handle_connection(req, proxy.clone())),
            )
            .await
            .unwrap();
    };
    let request = async {
        let req = Request::get(format!("http://{addr}/zen?test=1"))
            .header(HOST, "anything.example")
            .body(Empty::<Bytes>::new())
            .unwrap();
        let client = Client::builder(TokioExecutor::new()).build_http();
        let (parts, body) = client.request(req).await.unwrap().into_parts();
        Response::from_parts(parts, body.collect().await.unwrap().to_bytes())
    };
    let (_, response) = tokio::join!(serve, request);
    response
}

#[tokio::test]
async fn verifies_upstream_certificate_and_forwards_response() {
    check_upstream(StatusCode::OK, b"local zen").await;
}

#[tokio::test]
async fn forwards_an_upstream_refusal_unchanged() {
    check_upstream(StatusCode::FORBIDDEN, b"upstream refused").await;
}

async fn check_upstream(status: StatusCode, body: &'static [u8]) {
    let upstream = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = upstream.local_addr().unwrap();
    let yaml = format!(
        r#"version: 1
routes:
  - name: local-https
    match: "{{anything:multi}}"
    target: "https://{addr}"
    headers:
      Host: "origin.example"
"#
    );
    let routes = || load_routes(&yaml, "https-upstream");

    let rcgen::CertifiedKey { cert, signing_key } =
        rcgen::generate_simple_self_signed(vec!["127.0.0.1".to_owned()]).unwrap();
    let mut roots = RootCertStore::empty();
    roots.add(cert.der().clone()).unwrap();
    let key = PrivatePkcs8KeyDer::from(signing_key.serialize_der());
    let server_config = ServerConfig::builder()
        .with_no_client_auth()
        .with_single_cert(vec![cert.into()], key.into())
        .unwrap();
    let acceptor = TlsAcceptor::from(Arc::new(server_config));

    let origin = async {
        // With the public root store the handshake must fail.
        let (first, _) = upstream.accept().await.unwrap();
        assert!(acceptor.accept(first).await.is_err());

        let (second, _) = upstream.accept().await.unwrap();
        let tls = acceptor.accept(second).await.unwrap();
        let service = service_fn(|req: Request<Incoming>| async move {
            assert_eq!(req.method(), Method::GET);
            assert_eq!(req.uri().path_and_query().unwrap().as_str(), "/zen?test=1");
            assert_eq!(req.headers()[HOST], "origin.example");
            Ok::<_, Infallible>(
                Response::builder()
                    .status(status)
                    .header("x-origin-test", "via-tls")
                    .body(Full::new(Bytes::from_static(body)))
                    .unwrap(),
            )
        });
        http1::Builder::new()
            .keep_alive(false)
            .serve_connection(TokioIo::new(tls), service)
            .await
            .unwrap();
    };
    let client = async {
        let rejected = through_proxy(FBIProxy::new(None, routes())).await;
        assert_eq!(rejected.status(), StatusCode::BAD_GATEWAY);

        let config = ClientConfig::builder()
            .with_root_certificates(roots)
            .with_no_client_auth();
        let tls = hyper_rustls::HttpsConnectorBuilder::new().with_tls_config(config);
        let response = through_proxy(FBIProxy::with_upstream_tls(None, routes(), tls)).await;
        assert_eq!(response.status(), status);
        assert_eq!(response.headers()["x-origin-test"], "via-tls");
        assert_eq!(response.body().as_ref(), body);
    };
    timeout(Duration::from_secs(10), async {
        tokio::join!(origin, client)
    })
    .await
    .expect("timed out while proxying to the local HTTPS upstream");
}
