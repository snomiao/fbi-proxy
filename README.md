# fbi-proxy

[![npm version](https://img.shields.io/npm/v/fbi-proxy)](https://www.npmjs.com/package/fbi-proxy)
[![crates.io](https://img.shields.io/crates/v/fbi-proxy)](https://crates.io/crates/fbi-proxy)
[![GitHub release](https://img.shields.io/github/v/release/snomiao/fbi-proxy)](https://github.com/snomiao/fbi-proxy/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

FBI-Proxy provides easy HTTPS access to your local services with intelligent domain routing.

## Features

### Current Features ✅

- **One-command HTTPS gateway**: `bunx fbi-proxy --with-caddy --with-auth --provider snolab --domain fbi.com` brings up Caddy (auto-downloaded), fbi-auth (Firebase-backed Google sign-in), and the Rust proxy together — zero config needed on `.fbi.com`.
- **Rule-based Domain Routing** via `routes.yaml`:
  - Port-based routing (e.g., `3000.fbi.com` → `localhost:3000`)
  - Host--Port routing (e.g., `api--3001.fbi.com` → `api:3001`)
  - Subdomain routing with Host headers (e.g., `admin.app.fbi.com` → `app:80`)
  - Direct host forwarding (e.g., `myserver.fbi.com` → `myserver:80`)
  - Placeholder syntax (`{name}`, `{name:int}`, `{name:slug}`, `{name:multi}`) for custom rules — see [docs/routing.md](docs/routing.md)
- **HTTPS Upstreams**: Targets with an `https://` prefix connect to upstream over TLS (Mozilla webpki roots).
- **WebSocket Support**: Full WebSocket forwarding (`ws://` and `wss://`) for all routing patterns.
- **Auth Gateway**: Google OAuth / Firebase Auth / zero-config snolab default IdP — JWT cookie scoped to `Domain=.your-domain` for cross-subdomain SSO. Audit log at `~/.config/fbi-proxy/audit.log`.
- **High Performance**: Built with Rust for optimal performance and low resource usage.
- **Easy Setup**: Simple one-command installation and startup.
- **Docker Support**: Available as a Docker image for containerized deployments.
- **Flexible Configuration**: Environment variables, CLI options, and `routes.yaml` overrides.
- **Cross-Platform**: Pre-built binaries for macOS, Linux, and Windows (x64 + arm64).
- **Integration Ready**: Compatible with reverse proxies like Caddy for HTTPS (and bundles its own `--with-caddy` automation).

## Roadmap

### Shipped ✅

- [x] **Auto Caddy Setup** — One-command bootstrap that generates a Caddyfile for the chosen domain and supervises Caddy alongside fbi-proxy and fbi-auth (`bunx fbi-proxy --with-caddy --with-auth --domain example.dev`). Caddy binary is auto-downloaded from GitHub Releases on first run (SHA-512 verified against the release's `checksums.txt`), cached at `~/.fbi-proxy/bin/caddy`. Set `FBI_CADDY_AUTO_DOWNLOAD=false` to opt out.
- [x] **Auth Gateway** — Google OAuth, Firebase Auth, and a **zero-config snolab default IdP** (Firebase-based, live on `fbi.com`). Cookie-based SSO across `*.your-domain`. Sliding-window refresh, configurable threshold, JSONL audit log at `~/.config/fbi-proxy/audit.log`. See [lib/fbi-auth/docs/setup.md](lib/fbi-auth/docs/setup.md) and [lib/fbi-auth/docs/snolab.md](lib/fbi-auth/docs/snolab.md).
- [x] **Rule-based Routing** — `routes.yaml` with placeholder syntax (`{name}`, `{name:int}`, `{name:slug}`, `{name:multi}`). DNS-passthrough, k8s, Docker, and PR-preview recipes in [docs/routing.md](docs/routing.md). Override the bundled defaults with `--routes` or `FBI_PROXY_ROUTES`.
- [x] **HTTPS Upstream Support** — Route target with an `https://` prefix triggers TLS to upstream via `hyper-rustls` + Mozilla webpki roots. Backward compatible — plain `host:port` still uses HTTP. WebSocket upgrades flip to `wss://` automatically.
- [x] **Cross-platform Releases** — Every push builds six platforms in parallel (linux x64/arm64, macOS x64/arm64, windows x64/arm64). See [docs/cross-compile-tradeoffs.html](docs/cross-compile-tradeoffs.html).

### Next Up 🚧

- [x] **Custom Domain Wizard polish** — Print the DNS A-records to add (`*.example.dev → <ip>`) and a Caddyfile-with-DNS-01 sample for Cloudflare during `--reconfigure` on a non-fbi.com domain
- [x] **Hot Reload** — `routes.yaml` is watched; edits reload atomically without a restart (typos keep the previous rules live)
- [x] **Metrics** — Set `FBI_PROXY_METRICS_PORT=<port>` to expose Prometheus counters on a separate 127.0.0.1-bound admin endpoint: requests, 2xx/3xx/4xx/5xx, upstream connect failures, upstream timeouts, WebSocket upgrades, host-rejected. (fbi-auth-side session counters still on the to-do.)
- [ ] **Health Checks** — Active upstream liveness probes, not just per-request failure detection
- [ ] **Cloudflare Tunnel / ngrok Integration** — Expose `*.your-domain` publicly without owning a static IP

### Future Improvements 🔮

- [ ] **Load Balancing** — Round-robin between multiple upstream targets for one route
- [ ] **Custom Headers per route** — Beyond `Host:`, add response headers or rewrite request headers

### Won't do

- ~~**Built-in HTTPS via rustls + ACME**~~ — Caddy already does this very well, and the `--with-caddy` UX is one extra flag. Adding another ACME client to the Rust binary is more code, more attack surface, and another implementation of a solved problem. Caddy stays the canonical TLS path.
- ~~**SQLite session storage**~~ — JWT + `sessionSecret` rotation covers the threat model for fbi-proxy's intended scale (solo / small-team self-hosted). See [revoking sessions](lib/fbi-auth/docs/setup.md#revoking-sessions).

## Routing Examples

```bash
# Port forwarding
https://3000.fbi.com        → localhost:3000
https://8080.fbi.com        → localhost:8080

# Host--Port forwarding
https://api--3001.fbi.com   → api:3001
https://db--5432.fbi.com    → db:5432

# Subdomain routing (with Host header)
https://admin.app.fbi.com   → app:80 (Host: admin)
https://v2.api.fbi.com      → api:80 (Host: v2)

# Direct host forwarding
https://myserver.fbi.com    → myserver:80
```

WebSocket connections are supported for all patterns.

## 🕶️ Why `fbi.com`? — The Story

Slip on your shades and look at this. 🕶️

There's a public DNS quirk that makes `fbi.com` ridiculously fun for local dev: **every `*.fbi.com` wildcard A record resolves to `127.0.0.1`**. No `/etc/hosts` edits. No DNS server. Just open `https://3000.fbi.com` and your browser is already talking to your laptop.

That's why `bunx fbi-proxy` defaults to `fbi.com` — it's the path of least resistance to a working demo. Spin up a dev server on `:3000`, run the proxy, and you've got a real-looking subdomain pointing at it instantly.

### 🕶️ …but please don't ship on it

This is **a toy for testing and playing**, not infrastructure:

- **It's somebody else's DNS.** Whoever owns `fbi.com` can change those records any time. Your "production" disappears the moment they do.
- **Caddy's `tls internal` CA is local-only.** The root cert is installed into the trust store of _the machine running Caddy_. Anyone else who visits your `*.fbi.com` site sees a TLS warning. It cannot be shared with teammates, mobile devices, or end users.
- **Anyone can issue certs for `*.fbi.com`.** Because the apex isn't yours, you have zero control over who else asks Let's Encrypt for a cert on the same name.

### 🕶️ For anything real — bring your own domain

```bash
bunx fbi-proxy --domain example.dev
```

Then point `*.example.dev` at your server's IP, run Caddy with proper public-CA TLS (Let's Encrypt via HTTP-01 or DNS-01), and you own the whole stack end-to-end. Production-grade. Shareable. Trustworthy.

`fbi.com` is the costume sunglasses. Your own domain is the prescription pair.

### 🕶️ Cousins in the wild: `*.vercel.app`, `*.pages.dev`

You've probably noticed `*.fbi.com` looks a lot like `*.vercel.app` or `*.pages.dev` — same wildcard-DNS trick, very different tradeoffs.

|                                               | `*.fbi.com` (fbi-proxy)                                         | `*.vercel.app` / `*.pages.dev`                             |
| --------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------- |
| Who owns the apex                             | A third party (`snomiao` doesn't own `fbi.com`)                 | The platform (Vercel / Cloudflare)                         |
| Wildcard resolves to                          | `127.0.0.1` — your own laptop                                   | The platform's edge servers                                |
| Where code actually runs                      | Your laptop                                                     | The platform's infrastructure                              |
| TLS                                           | None on the DNS layer — Caddy `tls internal` (machine-local CA) | Public CA, auto-issued, trusted on every device            |
| Shareable with teammates / mobile / strangers | No (CA only trusts on your box)                                 | Yes (it's the whole point)                                 |
| Privacy                                       | All traffic stays on your machine                               | Goes through the platform's network                        |
| Lock-in                                       | None — drop the dependency by switching `--domain`              | You're on the platform's runtime, build system, and limits |
| Best for                                      | Local dev, demos, "look it works on my laptop"                  | Actual deployed apps that real users hit                   |

Same shape — public wildcard apex points at _something_ — but `*.fbi.com` points it at **your machine**, while `*.vercel.app` and `*.pages.dev` point it at **someone else's machines running your code for you**. fbi-proxy is the DIY-at-home cousin of those platforms' subdomain UX.

## Usage

Installed globally (`npm i -g fbi-proxy` or `cargo install fbi-proxy`), `fbip` is a short alias for `fbi-proxy`.

```sh
# Default: one-shot setup → daemon + system-trusted cert + pf :443→:8443.
# Pops a single macOS auth dialog the first time, then https://fbi.com/
# (and *.fbi.com) just works with a green lock. Re-running is idempotent.
bunx fbi-proxy

# Custom apex (any wildcard-DNS domain that resolves to 127.0.0.1)
bunx fbi-proxy --domain example.dev

# Tear it all down (oxmgr daemon + pf rule + /etc/pf.conf reference + plist)
bunx fbi-proxy setup --uninstall

# Legacy foreground modes (no daemon, no system trust):
bunx fbi-proxy --with-caddy --domain example.dev   # Caddy-fronted TLS
bunx fbi-proxy --dev                               # dev / Caddy-internal CA
bunx fbi-proxy --tls --port 443                    # raw Rust TLS, foreground
FBI_PROXY_PORT=2432 bunx fbi-proxy                 # explicit non-default port

# Docker (foreground, no system integration)
docker run --rm --name fbi-proxy --network=host snomiao/fbi-proxy
```

The default does the full macOS integration: registers an [oxmgr](https://github.com/oxmgr)-managed daemon on `:8443`, writes `/etc/pf.anchors/com.snomiao.fbi-proxy` plus a `/Library/LaunchDaemons/com.snomiao.fbi-proxy-pf.plist` that re-applies the pf rule at boot, and adds the cert to the System keychain. Subsequent boots restore everything without any password prompt.

### `serve` — name one service (tailscale-serve style)

```sh
bunx fbi-proxy serve myapp 3000                 # https://myapp.fbi.com → localhost:3000 (Ctrl+C to stop)
bunx fbi-proxy serve --bg docs http://127.0.0.1:4000   # keep it after the command exits
bunx fbi-proxy serve api.example.test 8080      # any host; bare names get .fbi.com (--domain to change)
bunx fbi-proxy serve up https+insecure://localhost:8443
bunx fbi-proxy serve myapp off                  # remove one
bunx fbi-proxy serve status                     # list; `reset` clears all
```

`serve` runs its own managed Caddy (admin `127.0.0.1:2430`, override with `FBI_SERVE_ADMIN`) with certificates from Caddy's local CA, which it trusts once on first start (`FBI_SERVE_NO_TRUST=1` to skip). It works on macOS, Linux and Windows and doesn't need the Rust proxy. Routes live in `~/.config/fbi-proxy/serve.json`. Every change reloads the whole Caddy config, and Caddy stops when the last route goes away. If `:443` already belongs to another server, `serve` refuses to start rather than shadow it: pass `--https 8443` (sticky) instead. Dev servers that reject unknown `Host` headers (e.g. Vite `allowedHosts`) work with `--rewrite-host`.

### Running next to `tailscale serve`

Both can use `:443` at the same time because they bind different addresses:

|                   | Binds                                           | Hostnames                    | Cert           | Reachable from    |
| ----------------- | ----------------------------------------------- | ---------------------------- | -------------- | ----------------- |
| `fbi-proxy serve` | `127.0.0.1:443` (default `--bind`)              | `*.fbi.com` → `127.0.0.1`    | Caddy local CA | this machine only |
| `tailscale serve` | tailnet IP only (`100.x.y.z:443`, `fd7a:…:443`) | `<machine>.<tailnet>.ts.net` | Let's Encrypt  | tailnet peers     |

- Tested on Windows (tailscale 1.102): tailscaled holds `100.x:443`, and fbi-proxy still binds `127.0.0.1:443` (or even `0.0.0.0:443`). Loopback traffic reaches fbi-proxy and tailnet traffic reaches tailscaled. `serve`'s "port in use" check only probes loopback, so the tailnet listener doesn't block it.
- On macOS the `:443 → :8443` pf redirect is `rdr on lo0` only, so tailnet traffic on `utun` is never redirected.
- On Linux, tailscaled usually handles serve traffic inside its own network stack without binding a host socket (not tested).
- Keep the default `--bind 127.0.0.1`. With `0.0.0.0`, Caddy is also exposed on the LAN, and if tailscale serve is off, tailnet peers hitting `100.x:443` reach Caddy with a `*.fbi.com` cert that doesn't match.
- The hostnames don't cross over. `*.fbi.com` resolves to each peer's own loopback, so share things on the tailnet with tailscale serve pointed straight at the port (`tailscale serve --set-path /app http://127.0.0.1:3000`). Chaining tailscale serve → the host-routed Rust proxy doesn't work, because the upstream sees `Host: <machine>.ts.net`, which matches no route.

## Updates

A global install (bun, npm or pnpm) asks the npm registry about a newer fbi-proxy at most once a day, in the background, and says so:

- **Commands** print a notice on stderr when they exit, only at a terminal:

  ```
  fbi-proxy 1.20.0 is available (this is 1.19.0). Update: bun add -g fbi-proxy@latest
  (FBI_PROXY_UPDATES=off turns these notices off.)
  ```

- **The running proxy** (the daemon `fbi-proxy setup` registers, or a foreground run) checks once a day too, and writes each new notice once to its log, with `[update]` in front (`oxmgr logs fbi-proxy` for the daemon). It never restarts by itself, because the services behind it would go down with it. A proxy started with sudo, such as `--tls` on port 443, has no checks and logs no notices: under sudo, root would write into your cache.

`fbi-proxy upgrade [--check] [--to <version>]` installs the latest version with the package manager that installed it. `--check` only reports, and `--to` takes a version or a dist-tag. A running proxy keeps its version until it restarts (`oxmgr restart fbi-proxy`).

- `FBI_PROXY_UPDATES=off|notify|auto` picks what happens. The default is `notify`. `auto` also installs the update in the background, and it runs from the proxy's next start. Set it in your shell: an `auto` in a `.env` file does not count, and fbi-proxy says so once. A `.env` can only turn updates down or off.
- `FBI_PROXY_NO_UPDATE_NOTIFIER=1` or `NO_UPDATE_NOTIFIER=1` turns it all off.
- The daemon takes these, your npm registry and `XDG_CACHE_HOME` from the environment `fbi-proxy setup` ran in, and no update settings from the one oxmgr was started in. After an update from 1.20.1 or earlier, run `fbi-proxy setup` once more: until then the daemon does not look for updates, and its log says so. If you ran `fbi-proxy setup` with 1.20.2 or earlier in a directory whose `.env` sets `FBI_PROXY_UPDATES=auto`, run it once more after the update too: until then the daemon keeps that `auto` as your own.
- It is off in CI, under sudo, and when `NODE_ENV=test`.
- A copy that isn't a global install (npx, bunx, a project's dependency, a checkout) gets no notice, and `upgrade` leaves it alone.
- The background check and any install run in fbi-proxy's cache directory, with only the variables they need (paths, npm, bun and pnpm settings, proxies). An install also gets the variables that your own npm configuration names, such as `${NPM_TOKEN}` in `~/.npmrc` (one that the daemon starts does not). Where a `.env` in the current directory sets such a token too, the install goes on without it and says so if it fails. No other token reaches them.
- The directory you run fbi-proxy in never decides where an update comes from, what installs it or where it goes: a `.env` or `.npmrc` there does not count, for the commands, the proxy and the daemon alike. Where its settings cannot be told from yours (a `.env` that names a registry, proxy, `PATH` or the like that you have set too, or a variable your `~/.npmrc` uses for more than signing in, or npm running fbi-proxy in a project whose `.npmrc` sets such a thing), nothing is checked or installed, and `fbi-proxy upgrade` says to run it from another directory. A daemon set up there does not look for updates until `fbi-proxy setup` runs elsewhere, and `setup` says so.

It follows [rustify's update standard](https://github.com/snomiao/rustify/blob/main/docs/updates.md).

## Using with Caddy (Optional)

FBI-Proxy focuses on the core proxy functionality. For HTTPS and advanced routing, you can use Caddy as a reverse proxy:

### Install Caddy

```bash
# macOS
brew install caddy

# Ubuntu/Debian
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install caddy

# Or download from https://caddyserver.com/download
```

### Caddyfile Example

Create a `Caddyfile` to route `*.fbi.com` to FBI-Proxy:

```caddyfile
*.fbi.com {
    reverse_proxy localhost:2432
    tls internal
}
```

### Run Both Services

```bash
# Terminal 1: Start FBI-Proxy
bunx fbi-proxy

# Terminal 2: Start Caddy
caddy run --config Caddyfile
```

Now you can access your services via HTTPS at `https://*.fbi.com`!

## Development

```bash
# Install dependencies
bun install

# Start development
bun run dev

# Or production
bun run build && bun run start
```

### Prerequisites

- **Bun**: https://bun.sh/
- **Rust**: https://rustup.rs/

### Configuration

#### Environment Variables

FBI-Proxy supports the following environment variables for configuration:

| Variable         | Description                                                    | Default     |
| ---------------- | -------------------------------------------------------------- | ----------- |
| `FBI_PROXY_PORT` | Port for the proxy server to listen on                         | `2432`      |
| `FBI_PROXY_HOST` | Host/IP address to bind to                                     | `127.0.0.1` |
| `RUST_LOG`       | Log level for the Rust proxy (error, warn, info, debug, trace) | `info`      |
| `FBIPROXY_PORT`  | Internal proxy port (auto-assigned)                            | Auto        |

Command-line arguments take precedence over environment variables.

#### CLI Options

- Default domain: `fbi.com` (change with `--fbihost`)
- Host binding: `--host` or `FBI_PROXY_HOST` env var
- Port binding: `--port` or `FBI_PROXY_PORT` env var

## Alternatives & Tradeoffs

fbi-proxy isn't the only way to get `https://myapp.something → localhost:port`. Below are five well-known alternatives covering the two halves of the problem: **subdomain → loopback resolution** (Group A) and **forward-auth gateways** (Group B).

| Name                                                                  | What it does                                                                                                           | Setup                                                             | Cross-machine?                                             | HTTPS story                                                                       | WebSocket              | vs fbi-proxy                                                                                                                                                                                                         |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [mDNS / Bonjour / Avahi](https://en.wikipedia.org/wiki/Multicast_DNS) | Resolves `*.local` hostnames via UDP multicast — no DNS server needed                                                  | Low (built into macOS/iOS/Win10+, `avahi-daemon` on Linux)        | LAN-only (same broadcast domain); not for prod or cellular | None — needs own CA / self-signed; browser warnings                               | N/A (DNS layer only)   | Beats fbi-proxy for zero-config LAN service discovery; loses on wildcard subdomains (mDNS publishes individual names, not `*.local`) and TLS UX                                                                      |
| [dnsmasq](https://thekelleys.org.uk/dnsmasq/doc.html)                 | Tiny local DNS+DHCP; `address=/test/127.0.0.1` wildcards any `*.test` to loopback                                      | Med (install, edit config, point resolver at it)                  | Yes if installed on the LAN gateway                        | None — DNS only, you still need TLS via Caddy / nginx / mkcert                    | N/A                    | Beats fbi-proxy when you want a generic LAN-wide wildcard resolver decoupled from any specific proxy; loses because you still have to bolt on a reverse proxy + TLS yourself                                         |
| [Pi-hole](https://pi-hole.net)                                        | Network-wide DNS ad-blocker built on dnsmasq/FTL; UI for custom local DNS / CNAME records                              | Med (dedicated host or container, router DNS pointed at it)       | LAN-wide                                                   | None — DNS only                                                                   | N/A                    | Beats fbi-proxy if you already run Pi-hole; loses for single-laptop dev (overkill, no TLS, no proxy)                                                                                                                 |
| [vercel-labs/portless](https://github.com/vercel-labs/portless)       | CLI that wraps `npm`/dev-server processes and exposes them as `https://name.localhost` with an auto-installed local CA | Low (`npm i -g portless` then `portless myapp next dev`)          | Laptop-only by default                                     | Auto-generates a local CA and installs it in the system trust store — no warnings | Yes (HTTP/2 proxy)     | Beats fbi-proxy on TLS UX (no separate Caddy step) and per-app naming; loses on the "any port, any subdomain, zero config per service" model — portless registers apps explicitly, fbi-proxy is pure pattern routing |
| [Authelia](https://www.authelia.com/)                                 | Self-hosted SSO + 2FA + OIDC provider; plugs into reverse proxies as a `forward_auth` endpoint                         | High (DB / LDAP / session store, YAML config, separate container) | Yes — production-grade                                     | Inherits from front proxy (Caddy/Traefik/nginx)                                   | Pass-through via proxy | Beats fbi-proxy when you want real SSO, OIDC issuance, WebAuthn/passkeys, group policies; loses when you only need "is this user logged in?" with one binary                                                         |
| [tinyauth](https://github.com/steveiliop56/tinyauth)                  | Minimal Go forward-auth server: OAuth/OIDC, LDAP, TOTP, simple ACLs                                                    | Low–Med (single binary / container, env-var config)               | Yes                                                        | Inherits from front proxy                                                         | Pass-through via proxy | Beats fbi-proxy when you outgrow basic auth but don't want Authelia's surface area; loses because fbi-proxy ships routing in the same binary                                                                         |

### When to use which

- **Pure local dev, one laptop, throwaway demo** — fbi-proxy's default `fbi.com` mode or **portless** are both fine. portless wins on TLS-trusted-out-of-the-box; fbi-proxy wins if you want pattern routing (`<port>.<host>`) without registering each service.
- **LAN-wide / teammates on the same Wi-Fi** — **dnsmasq** or **Pi-hole** for the DNS half, then put fbi-proxy (or Caddy directly) in front for TLS + routing. **mDNS** works for hostname discovery but not wildcards.
- **Production / public domain** — fbi-proxy with `--domain yourdomain.com` + Caddy for ACME TLS. Pair with **tinyauth** (lightweight) or **Authelia** (full IAM) for real auth.
- **Honest tradeoffs:** fbi-proxy's default `*.fbi.com` is a toy meant for demos — for anything serious you need `--domain` and a real TLS terminator (Caddy is the documented path). It does not replace an SSO server, a DNS server, or a CDN; it's the glue that wires `subdomain → port` and optionally calls out to one of the above.

## License

MIT License - see [LICENSE](LICENSE) file for details
