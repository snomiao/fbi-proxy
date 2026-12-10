import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import getPort from "get-port";
import { proxyUpdateEnv } from "../ts/updates";

/**
 * Updates (README "Updates"), against a registry of our own on 127.0.0.1
 * that knows a newer fbi-proxy, 9.9.9: `fbi-proxy upgrade --check`, the
 * check a command starts, and the proxy binary that looks while it runs.
 * Installs are laid out in a temporary directory as bun lays out a global
 * install. Nothing is installed.
 */

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const version: string = JSON.parse(
  fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"),
).version;
const exe = process.platform === "win32" ? ".exe" : "";
const platformKey = `${process.platform === "android" ? "linux" : process.platform}-${process.arch}`;
const builtProxy = path.join(projectRoot, `target/release/fbi-proxy${exe}`);

let registry: Server;
let registryUrl: string;

/** bun's global layout: <tmp>/install/global/node_modules/fbi-proxy, and the platform package beside it. */
let globalModules: string;
let installed: string;

beforeAll(async () => {
  registry = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    const m = /^\/fbi-proxy\/([^/?]+)$/.exec(req.url ?? "");
    if (m?.[1] === "latest") res.end(JSON.stringify({ version: "9.9.9" }));
    else if (m) res.end(JSON.stringify({ version: decodeURIComponent(m[1]) }));
    else {
      res.statusCode = 404;
      res.end("{}");
    }
  });
  await new Promise<void>((resolve) =>
    registry.listen(0, "127.0.0.1", resolve),
  );
  registryUrl = `http://127.0.0.1:${(registry.address() as AddressInfo).port}/`;

  // The package as it is published: dist/cli.js, updates.mjs, package.json.
  globalModules = path.join(
    tmp("fbi-global-"),
    "install",
    "global",
    "node_modules",
  );
  installed = path.join(globalModules, "fbi-proxy");
  const build = spawnSync(
    "bun",
    [
      "build",
      "./ts/cli.ts",
      "--outdir",
      path.join(installed, "dist"),
      "--target",
      "node",
    ],
    { cwd: projectRoot, encoding: "utf8" },
  );
  expect(build.status, build.stderr).toBe(0);
  for (const file of ["package.json", "updates.mjs"]) {
    fs.copyFileSync(path.join(projectRoot, file), path.join(installed, file));
  }
});

const made: string[] = [];

afterAll(() => {
  registry?.close();
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
}

/** A user's shell: updates on, the cache in `cache`, and our registry. */
function userEnv(cache: string, extra: Record<string, string> = {}) {
  const env: Record<string, string | undefined> = {
    ...process.env,
    npm_config_registry: registryUrl,
    NPM_CONFIG_REGISTRY: registryUrl,
    XDG_CACHE_HOME: cache,
    LOCALAPPDATA: cache,
  };
  for (const name of [
    "CI",
    "CONTINUOUS_INTEGRATION",
    "GITHUB_ACTIONS",
    "GITLAB_CI",
    "BUILDKITE",
    "TF_BUILD",
    "JENKINS_URL",
    "NODE_ENV",
    "NO_UPDATE_NOTIFIER",
    "FBI_PROXY_UPDATES",
    "FBI_PROXY_NO_UPDATE_NOTIFIER",
    "FBI_PROXY_PACKAGE_ROOT",
  ]) {
    delete env[name];
  }
  return { ...env, ...extra };
}

function stateFile(cache: string): string {
  return path.join(cache, "fbi-proxy", "update-check.txt");
}

function readState(cache: string): Record<string, string> {
  try {
    return Object.fromEntries(
      fs
        .readFileSync(stateFile(cache), "utf8")
        .split("\n")
        .filter((line) => line.includes("="))
        .map((line) => [
          line.slice(0, line.indexOf("=")),
          line.slice(line.indexOf("=") + 1),
        ]),
    );
  } catch {
    return {};
  }
}

async function waitFor(what: string, ok: () => boolean, ms = 15000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/**
 * Runs the CLI with bun. Not spawnSync: the registry answers from this
 * process, which has to go on while the command waits for it.
 */
function run(
  args: string[],
  env: Record<string, string | undefined>,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("bun", args, { cwd: projectRoot, env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

describe("fbi-proxy upgrade --check", () => {
  it("reports the newer version from a checkout, and leaves the checkout alone", async () => {
    const r = await run(
      ["ts/cli.ts", "upgrade", "--check"],
      userEnv(tmp("fbi-cache-")),
    );
    expect(r.stderr).toBe("");
    expect(r.stdout).toBe(
      `fbi-proxy 9.9.9 is available (this is ${version}).\n` +
        "Update it where it was installed (a checkout).\n",
    );
    expect(r.status).toBe(0);
  });

  it("names the command that updates a global install", async () => {
    const r = await run(
      [path.join(installed, "dist", "cli.js"), "upgrade", "--check"],
      userEnv(tmp("fbi-cache-")),
    );
    expect(r.stdout).toBe(
      `fbi-proxy 9.9.9 is available (this is ${version}).\n` +
        "Update: bun add -g fbi-proxy@latest\n",
    );
    expect(r.status).toBe(0);
  });

  it("turns down what is not an option of upgrade, instead of installing", async () => {
    const r = await run(
      ["ts/cli.ts", "upgrade", "--chek"],
      userEnv(tmp("fbi-cache-")),
    );
    expect(r.stderr).toContain("Unknown argument: chek");
    expect(r.status).toBe(1);
  });
});

describe("the check a command starts", () => {
  const cli = () => path.join(installed, "dist", "cli.js");

  it("asks the registry in the background, at most once a day", async () => {
    const cache = tmp("fbi-cache-");
    const r = await run([cli(), "--dev", "--version"], userEnv(cache));
    expect(r.stdout).toBe(`${version}\n`);
    await waitFor(
      "the background check",
      () => readState(cache).latest === "9.9.9",
    );
    const state = readState(cache);
    expect(state.command).toBe("bun add -g fbi-proxy@latest");

    await run([cli(), "--dev", "--version"], userEnv(cache));
    await new Promise((r) => setTimeout(r, 500));
    expect(readState(cache).attempted).toBe(state.attempted);
  });

  it("is off in CI: no state file, nothing printed", async () => {
    const cache = tmp("fbi-cache-");
    const r = await run(
      [cli(), "--dev", "--version"],
      userEnv(cache, { CI: "true" }),
    );
    expect(r.stdout).toBe(`${version}\n`);
    expect(r.stderr).toBe("");
    await new Promise((r) => setTimeout(r, 1000));
    expect(fs.existsSync(path.join(cache, "fbi-proxy"))).toBe(false);
  });
});

describe("the running proxy", () => {
  const children: ChildProcess[] = [];
  afterAll(() => {
    for (const child of children) child.kill("SIGTERM");
  });

  /** The proxy binary, installed in its platform package beside `installed`. */
  function installedProxy(): string {
    const bin = path.join(globalModules, `fbi-proxy-${platformKey}`, "bin");
    const file = path.join(bin, `fbi-proxy${exe}`);
    if (!fs.existsSync(file)) {
      fs.mkdirSync(bin, { recursive: true });
      fs.copyFileSync(builtProxy, file);
      fs.chmodSync(file, 0o755);
    }
    return file;
  }

  async function startProxy(
    binary: string,
    env: Record<string, string | undefined>,
  ) {
    const routes = path.join(tmp("fbi-routes-"), "routes.yaml");
    fs.copyFileSync(path.join(projectRoot, "routes.yaml"), routes);
    const port = await getPort();
    const child = spawn(
      binary,
      ["-p", String(port), "-h", "127.0.0.1", "-r", routes],
      {
        env: { ...env, RUST_LOG: "error" },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    children.push(child);
    const out = { stdout: "", stderr: "" };
    child.stdout!.on("data", (d) => (out.stdout += d));
    child.stderr!.on("data", (d) => (out.stderr += d));
    await waitFor("the proxy to listen", () =>
      out.stdout.includes("FBI Proxy listening on"),
    );
    return { child, out };
  }

  it("logs the notice the last check left", async () => {
    const cache = tmp("fbi-cache-");
    const now = String(Date.now());
    fs.mkdirSync(path.dirname(stateFile(cache)), { recursive: true });
    fs.writeFileSync(
      stateFile(cache),
      `attempted=${now}\nchecked=${now}\nlatest=9.9.9\ncommand=bun add -g fbi-proxy@latest\n`,
    );
    const { child, out } = await startProxy(
      installedProxy(),
      userEnv(cache, { FBI_PROXY_PACKAGE_ROOT: installed }),
    );
    await waitFor("the notice", () =>
      out.stderr.includes("(FBI_PROXY_UPDATES=off"),
    );
    expect(out.stderr).toMatch(
      /^\[update\] fbi-proxy 9\.9\.9 is available \(this is [^)]+\)\. Update: bun add -g fbi-proxy@latest$/m,
    );
    expect(out.stderr).toContain(
      "[update] (FBI_PROXY_UPDATES=off turns these notices off.)",
    );
    child.kill("SIGTERM");
  });

  it("starts the day's check when one is due", async () => {
    const cache = tmp("fbi-cache-");
    const { child } = await startProxy(
      installedProxy(),
      userEnv(cache, { FBI_PROXY_PACKAGE_ROOT: installed }),
    );
    await waitFor("the check", () => readState(cache).latest === "9.9.9");
    expect(readState(cache).command).toBe("bun add -g fbi-proxy@latest");
    child.kill("SIGTERM");
  });

  it("is off in CI", async () => {
    const cache = tmp("fbi-cache-");
    const { child, out } = await startProxy(
      installedProxy(),
      userEnv(cache, { FBI_PROXY_PACKAGE_ROOT: installed, CI: "true" }),
    );
    await new Promise((r) => setTimeout(r, 1500));
    expect(fs.existsSync(path.join(cache, "fbi-proxy"))).toBe(false);
    expect(out.stderr).not.toContain("[update]");
    child.kill("SIGTERM");
  });

  it("does nothing for a build that is not installed", async () => {
    const cache = tmp("fbi-cache-");
    const { child, out } = await startProxy(
      builtProxy,
      userEnv(cache, { FBI_PROXY_PACKAGE_ROOT: installed }),
    );
    await new Promise((r) => setTimeout(r, 1500));
    expect(fs.existsSync(path.join(cache, "fbi-proxy"))).toBe(false);
    expect(out.stderr).not.toContain("[update]");
    child.kill("SIGTERM");
  });
});

// What the CLI hands the proxy, directly, through sudo, and in the daemon
// `fbi-proxy setup` registers (sudo and oxmgr pass on nothing else).
describe("proxyUpdateEnv", () => {
  it("names the package and passes on the user's update switches", () => {
    const env = proxyUpdateEnv(
      {
        FBI_PROXY_UPDATES: "off",
        NO_UPDATE_NOTIFIER: "1",
        XDG_CACHE_HOME: "/c",
        PATH: "/bin",
        CI: "",
      },
      pathToFileURL(path.join(installed, "dist", "cli.js")).href,
    );
    expect(env).toEqual({
      FBI_PROXY_PACKAGE_ROOT: installed,
      FBI_PROXY_UPDATES: "off",
      NO_UPDATE_NOTIFIER: "1",
      XDG_CACHE_HOME: "/c",
    });
  });
});
