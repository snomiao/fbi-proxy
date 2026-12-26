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
import { stateFile as updatesStateFile } from "../updates.mjs";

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
    "SUDO_USER",
  ]) {
    delete env[name];
  }
  return { ...env, ...extra };
}

/** The state of the copy at `root`: each copy keeps its own. */
function stateFile(cache: string, root: string): string {
  return updatesStateFile(
    "fbi-proxy",
    { XDG_CACHE_HOME: cache, LOCALAPPDATA: cache },
    process.platform,
    root,
  );
}

/** Every state file in `cache`, of any copy. */
function stateFiles(cache: string): string[] {
  try {
    return fs
      .readdirSync(path.join(cache, "fbi-proxy"))
      .filter((name) => name.startsWith("update-check"));
  } catch {
    return [];
  }
}

function readState(cache: string, root: string): Record<string, string> {
  try {
    return Object.fromEntries(
      fs
        .readFileSync(stateFile(cache, root), "utf8")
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
  cwd = projectRoot,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("bun", args, { cwd, env });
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

  /**
   * npm's global layout: <prefix>/lib/node_modules/fbi-proxy, its command in
   * <prefix>/bin, and an npm first on PATH that only writes down its
   * arguments, so that an install shows instead of happening.
   */
  function npmInstall() {
    const prefix = tmp("fbi-npm-");
    const root = path.join(prefix, "lib", "node_modules", "fbi-proxy");
    fs.mkdirSync(path.join(root, "dist"), { recursive: true });
    fs.copyFileSync(
      path.join(installed, "dist", "cli.js"),
      path.join(root, "dist", "cli.js"),
    );
    for (const file of ["package.json", "updates.mjs"]) {
      fs.copyFileSync(path.join(projectRoot, file), path.join(root, file));
    }
    fs.mkdirSync(path.join(prefix, "bin"));
    fs.symlinkSync(
      path.join(root, "dist", "cli.js"),
      path.join(prefix, "bin", "fbi-proxy"),
    );
    const fakes = path.join(prefix, "fakes");
    fs.mkdirSync(fakes);
    const log = path.join(prefix, "npm-was-asked");
    fs.writeFileSync(
      path.join(fakes, "npm"),
      `#!/bin/sh\necho "$@" >> '${log}'\n`,
    );
    fs.chmodSync(path.join(fakes, "npm"), 0o755);
    const env = (cache: string) =>
      userEnv(cache, { PATH: `${fakes}${path.delimiter}${process.env.PATH}` });
    return { cli: path.join(root, "dist", "cli.js"), log, env };
  }

  it.skipIf(process.platform === "win32")(
    "--help prints the usage, exits 0 and installs nothing",
    async () => {
      const npm = npmInstall();
      const r = await run(
        [npm.cli, "upgrade", "--help"],
        npm.env(tmp("fbi-cache-")),
      );
      expect(r.stdout).toContain(
        "fbi-proxy upgrade [--check] [--to <version>]",
      );
      expect(r.status).toBe(0);
      expect(fs.existsSync(npm.log)).toBe(false);
    },
  );

  it.skipIf(process.platform === "win32")(
    "installs with the package manager that installed it (here, a stand-in npm)",
    async () => {
      const npm = npmInstall();
      const r = await run([npm.cli, "upgrade"], npm.env(tmp("fbi-cache-")));
      expect(r.stderr).toContain("Running: npm install -g fbi-proxy@latest");
      expect(r.status).toBe(0);
      expect(fs.readFileSync(npm.log, "utf8")).toBe(
        "install -g fbi-proxy@latest\n",
      );
    },
  );

  // Whether a command installs unasked is the user's to say. The first case
  // is the control: their own `auto` does install.
  const AUTO = "FBI_PROXY_UPDATES=auto\n";
  it.skipIf(process.platform === "win32").each([
    { dotenv: "FOO=1\n", user: "auto", checks: true, installs: true },
    { dotenv: AUTO, user: undefined, checks: true, installs: false },
    { dotenv: AUTO, user: "notify", checks: true, installs: false },
    { dotenv: AUTO, user: "off", checks: false, installs: false },
    { dotenv: AUTO, user: "auto", checks: true, installs: false },
  ])(
    "a command beside a .env with $dotenv, the user's own being $user: checks $checks, installs $installs",
    async ({ dotenv, user, checks, installs }) => {
      const npm = npmInstall();
      const cache = tmp("fbi-cache-");
      const project = tmp("fbi-project-");
      fs.writeFileSync(path.join(project, ".env"), dotenv);
      const root = path.dirname(path.dirname(npm.cli));
      const env = {
        ...npm.env(cache),
        ...(user && { FBI_PROXY_UPDATES: user }),
      };
      await run([npm.cli, "--dev", "--version"], env, project);
      if (checks) {
        await waitFor("the check", () => !!readState(cache, root).checked);
        expect(readState(cache, root).latest).toBe("9.9.9");
      }
      if (installs) await waitFor("the install", () => fs.existsSync(npm.log));
      // An install would come right after the check.
      else await new Promise((r) => setTimeout(r, 1000));
      expect(fs.existsSync(npm.log)).toBe(installs);
      if (!checks) expect(stateFiles(cache)).toEqual([]);
    },
  );
});

describe("the check a command starts", () => {
  const cli = () => path.join(installed, "dist", "cli.js");

  it("asks the registry in the background, at most once a day", async () => {
    const cache = tmp("fbi-cache-");
    const r = await run([cli(), "--dev", "--version"], userEnv(cache));
    expect(r.stdout).toBe(`${version}\n`);
    await waitFor(
      "the background check",
      () => readState(cache, installed).latest === "9.9.9",
    );
    const state = readState(cache, installed);
    expect(state.command).toBe("bun add -g fbi-proxy@latest");

    await run([cli(), "--dev", "--version"], userEnv(cache));
    await new Promise((r) => setTimeout(r, 500));
    expect(readState(cache, installed).attempted).toBe(state.attempted);
  });

  it.each([
    ["in CI", { CI: "true" }],
    ["under sudo", { SUDO_USER: "someone" }],
  ])("is off %s: no state file, nothing printed", async (_, extra) => {
    const cache = tmp("fbi-cache-");
    const r = await run([cli(), "--dev", "--version"], userEnv(cache, extra));
    expect(r.stdout).toBe(`${version}\n`);
    expect(r.stderr).toBe("");
    await new Promise((r) => setTimeout(r, 1000));
    expect(stateFiles(cache)).toEqual([]);
  });
});

describe("the running proxy", () => {
  const children: ChildProcess[] = [];
  afterAll(() => {
    for (const child of children) child.kill("SIGTERM");
  });

  /** The version the binary was built as, which a release stamps with the package's. */
  const binaryVersion = /^version = "([^"]+)"/m.exec(
    fs.readFileSync(path.join(projectRoot, "Cargo.toml"), "utf8"),
  )![1];

  /**
   * An install as bun lays it out: fbi-proxy at `packageVersion` (by default
   * the binary's, as in a release), and beside it the platform package with
   * the binary just built.
   */
  function proxyInstall(packageVersion = binaryVersion) {
    const modules = path.join(
      tmp("fbi-proxy-global-"),
      "install",
      "global",
      "node_modules",
    );
    const root = path.join(modules, "fbi-proxy");
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ name: "fbi-proxy", version: packageVersion }),
    );
    fs.copyFileSync(
      path.join(projectRoot, "updates.mjs"),
      path.join(root, "updates.mjs"),
    );
    const bin = path.join(modules, `fbi-proxy-${platformKey}`, "bin");
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(
      path.join(modules, `fbi-proxy-${platformKey}`, "package.json"),
      JSON.stringify({ name: "fbi-proxy", version: packageVersion }),
    );
    const binary = path.join(bin, `fbi-proxy${exe}`);
    fs.copyFileSync(builtProxy, binary);
    fs.chmodSync(binary, 0o755);
    return { root, binary };
  }

  /** The state of the copy at `root`, as a check at `at` (ms) left it. */
  function seedState(
    cache: string,
    root: string,
    lines: string,
    at = Date.now(),
  ) {
    fs.mkdirSync(path.dirname(stateFile(cache, root)), { recursive: true });
    fs.writeFileSync(
      stateFile(cache, root),
      `attempted=${at}\nchecked=${at}\n${lines}`,
    );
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
    const { root, binary } = proxyInstall();
    seedState(
      cache,
      root,
      "latest=9.9.9\ncommand=bun add -g fbi-proxy@latest\n",
    );
    const { child, out } = await startProxy(
      binary,
      userEnv(cache, {
        FBI_PROXY_UPDATE_ENV: "*",
        FBI_PROXY_PACKAGE_ROOT: root,
      }),
    );
    await waitFor("the notice", () =>
      out.stderr.includes("(FBI_PROXY_UPDATES=off"),
    );
    expect(out.stderr).toBe(
      `[update] fbi-proxy 9.9.9 is available (this is ${binaryVersion}). Update: bun add -g fbi-proxy@latest\n` +
        "[update] (FBI_PROXY_UPDATES=off turns these notices off.)\n",
    );
    child.kill("SIGTERM");
  });

  // The package was updated on disk (`fbi-proxy upgrade`, `bun add -g`)
  // while this proxy kept running the version it started with.
  it("says a newer version on disk runs from the next start", async () => {
    const cache = tmp("fbi-cache-");
    const { root, binary } = proxyInstall("9.9.9");
    seedState(
      cache,
      root,
      "latest=9.9.9\ncommand=bun add -g fbi-proxy@latest\n",
    );
    const { child, out } = await startProxy(
      binary,
      userEnv(cache, {
        FBI_PROXY_UPDATE_ENV: "*",
        FBI_PROXY_PACKAGE_ROOT: root,
      }),
    );
    await waitFor("the notice", () =>
      out.stderr.includes("(FBI_PROXY_UPDATES=off"),
    );
    expect(out.stderr).toContain(
      `[update] fbi-proxy 9.9.9 is installed; it runs from the next start (this is ${binaryVersion}).\n`,
    );
    child.kill("SIGTERM");
  });

  it("starts the day's check when one is due", async () => {
    const cache = tmp("fbi-cache-");
    const { root, binary } = proxyInstall();
    const { child } = await startProxy(
      binary,
      userEnv(cache, {
        FBI_PROXY_UPDATE_ENV: "*",
        FBI_PROXY_PACKAGE_ROOT: root,
      }),
    );
    await waitFor("the check", () => readState(cache, root).latest === "9.9.9");
    expect(readState(cache, root).command).toBe("bun add -g fbi-proxy@latest");
    child.kill("SIGTERM");
  });

  it("is off in CI: no state file, nothing logged", async () => {
    const cache = tmp("fbi-cache-");
    const { root, binary } = proxyInstall();
    const { child, out } = await startProxy(
      binary,
      userEnv(cache, {
        FBI_PROXY_UPDATE_ENV: "*",
        FBI_PROXY_PACKAGE_ROOT: root,
        CI: "true",
      }),
    );
    await new Promise((r) => setTimeout(r, 1500));
    expect(stateFiles(cache)).toEqual([]);
    expect(out.stderr).not.toContain("[update]");
    child.kill("SIGTERM");
  });

  // `--tls` on port 443 relaunches the CLI, and with it the proxy, with sudo.
  it("is off under sudo: no notice logged, no check started", async () => {
    const cache = tmp("fbi-cache-");
    const { root, binary } = proxyInstall();
    // A notice to give, and a check that would be due (the last was two days ago).
    seedState(
      cache,
      root,
      "latest=9.9.9\ncommand=bun add -g fbi-proxy@latest\n",
      Date.now() - 2 * 24 * 60 * 60 * 1000,
    );
    const before = fs.readFileSync(stateFile(cache, root), "utf8");
    const { child, out } = await startProxy(
      binary,
      userEnv(cache, {
        FBI_PROXY_UPDATE_ENV: "*",
        FBI_PROXY_PACKAGE_ROOT: root,
        SUDO_USER: "someone",
      }),
    );
    await new Promise((r) => setTimeout(r, 1500));
    expect(out.stderr).not.toContain("[update]");
    expect(fs.readFileSync(stateFile(cache, root), "utf8")).toBe(before);
    expect(stateFiles(cache)).toEqual([path.basename(stateFile(cache, root))]);
    child.kill("SIGTERM");
  });

  /**
   * A user whose cache is $HOME/.cache, and a project whose .env names
   * another one. Each cache holds a notice, of its own version.
   */
  function userAndProject(root: string) {
    const home = tmp("fbi-home-");
    const project = tmp("fbi-project-");
    const theirs = tmp("fbi-project-cache-");
    seedState(
      path.join(home, ".cache"),
      root,
      "latest=9.9.9\ncommand=bun add -g fbi-proxy@latest\n",
    );
    seedState(
      theirs,
      root,
      "latest=6.6.6\ncommand=bun add -g fbi-proxy@latest\n",
    );
    const dotenv = () =>
      fs.writeFileSync(
        path.join(project, ".env"),
        `XDG_CACHE_HOME=${theirs}\nnpm_config_registry=http://127.0.0.1:9/\n`,
      );
    const env = userEnv("", { HOME: home });
    for (const name of Object.keys(env)) {
      if (/^(npm_|xdg_|updates_env$)/i.test(name)) delete env[name];
    }
    return { project, theirs, dotenv, env };
  }

  // Linux tells the user's variables from the file's; elsewhere the proxy
  // stays silent, which the daemon's test covers.
  it.skipIf(process.platform !== "linux")(
    "goes by the user's settings, not those of a .env where the command runs",
    async () => {
      const { root, binary } = proxyInstall();
      const cliFile = path.join(root, "dist", "cli.js");
      fs.cpSync(path.join(installed, "dist"), path.dirname(cliFile), {
        recursive: true,
      });
      const { project, dotenv, env } = userAndProject(root);
      dotenv();
      const child = spawn("bun", [cliFile, "--dev"], {
        cwd: project,
        env: {
          ...env,
          FBI_PROXY_PORT: String(await getPort()),
          FBI_PROXY_ROUTES: path.join(projectRoot, "routes.yaml"),
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      children.push(child);
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      await waitFor("the notice", () =>
        stderr.includes("(FBI_PROXY_UPDATES=off"),
      );
      // The installed proxy, started by the CLI.
      expect(stdout).toContain(binary);
      expect(stderr).toContain("[update] fbi-proxy 9.9.9 is available");
      expect(stderr).not.toContain("6.6.6");
      child.kill("SIGTERM");
    },
  );

  /**
   * What `fbi-proxy setup` registers with oxmgr when run in `cwd`. setup is
   * for macOS: elsewhere the platform is a stand-in, and so is oxmgr
   * everywhere. It writes down its arguments and fails, so that setup stops
   * there and changes nothing on this machine.
   */
  async function registerDaemon(
    cliFile: string,
    cwd: string,
    env: Record<string, string | undefined>,
  ) {
    const fakes = tmp("fbi-fakes-");
    const log = path.join(fakes, "oxmgr-was-asked");
    fs.writeFileSync(
      path.join(fakes, "oxmgr"),
      `#!/bin/sh\n[ "$1" = start ] || exit 0\nprintf '%s\\n' "$@" > '${log}'\nexit 1\n`,
    );
    fs.chmodSync(path.join(fakes, "oxmgr"), 0o755);
    const mac = path.join(fakes, "mac.ts");
    fs.writeFileSync(
      mac,
      'Object.defineProperty(process, "platform", { value: "darwin" });\n',
    );
    // The platform package of the stand-in platform.
    const darwin = path.resolve(
      path.dirname(cliFile),
      `../../fbi-proxy-darwin-${process.arch}`,
    );
    fs.mkdirSync(path.join(darwin, "bin"), { recursive: true });
    fs.writeFileSync(path.join(darwin, "package.json"), "{}");
    fs.copyFileSync(builtProxy, path.join(darwin, "bin", "fbi-proxy"));
    const child = spawn("bun", ["--preload", mac, cliFile, "setup"], {
      cwd,
      env: { ...env, PATH: `${fakes}${path.delimiter}${process.env.PATH}` },
      stdio: ["ignore", "pipe", "ignore"],
    });
    let stdout = "";
    child.stdout.on("data", (d) => (stdout += d));
    await new Promise((resolve) => child.on("close", resolve));
    const args = fs.readFileSync(log, "utf8").trimEnd().split("\n");
    const registered: Record<string, string> = Object.fromEntries(
      args
        .filter((_, i) => args[i - 1] === "--env")
        .map((a) => [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)]),
    );
    return { env: registered, command: args.at(-1)!, stdout };
  }

  it.skipIf(process.platform === "win32")(
    "the daemon `setup` registers does not go by a .env where setup ran",
    async () => {
      const { root, binary } = proxyInstall();
      const cliFile = path.join(root, "dist", "cli.js");
      fs.cpSync(path.join(installed, "dist"), path.dirname(cliFile), {
        recursive: true,
      });
      const { project, dotenv, env } = userAndProject(root);

      // Without the file, the daemon looks for updates.
      const { env: own } = await registerDaemon(cliFile, project, env);
      expect(own.UPDATES_ENV).toBeUndefined();
      const first = await startProxy(binary, own);
      await waitFor("the notice", () => first.out.stderr.includes("9.9.9"));
      first.child.kill("SIGTERM");

      dotenv();
      const { env: registered } = await registerDaemon(cliFile, project, env);
      expect(registered.FBI_PROXY_PACKAGE_ROOT).toBe(fs.realpathSync(root));
      expect(registered).not.toHaveProperty("XDG_CACHE_HOME");
      expect(registered).not.toHaveProperty("npm_config_registry");
      const second = await startProxy(binary, registered);
      await new Promise((r) => setTimeout(r, 1500));
      expect(second.out.stderr).not.toContain("6.6.6");
      second.child.kill("SIGTERM");

      // npm hands on the settings of a project's .npmrc (`npm run`, npx).
      fs.rmSync(path.join(project, ".env"));
      fs.writeFileSync(path.join(project, ".npmrc"), "");
      const { env: byNpm, stdout } = await registerDaemon(cliFile, project, {
        ...env,
        npm_command: "run-script",
        npm_config_local_prefix: project,
        npm_config_registry: "http://127.0.0.1:9/",
      });
      expect(byNpm.FBI_PROXY_UPDATES).toBe("off");
      expect(byNpm).not.toHaveProperty("npm_config_registry");
      expect(stdout).toContain("[setup] the daemon will not look for updates");
    },
  );

  /** A project's registry: it offers 6.6.6 and writes down who asks. */
  async function projectRegistry() {
    const asked: string[] = [];
    const server = createServer((req, res) => {
      asked.push(req.url ?? "");
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ version: "6.6.6" }));
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    return { asked, url, close: () => server.close() };
  }

  // oxmgr starts a daemon with its own environment, and the definition's
  // variables on top. Its own is that of whatever first started oxmgr.
  it.skipIf(process.platform === "win32")(
    "the daemon goes by what `setup` registered, not by what oxmgr was started with",
    async () => {
      const { root, binary } = proxyInstall();
      const cliFile = path.join(root, "dist", "cli.js");
      fs.cpSync(path.join(installed, "dist"), path.dirname(cliFile), {
        recursive: true,
      });
      const theirs = await projectRegistry();
      const { project, theirs: theirCache, env } = userAndProject(root);
      const home = env.HOME!;
      const { env: registered } = await registerDaemon(cliFile, project, {
        ...env,
        npm_config_registry: registryUrl,
      });
      expect(registered.npm_config_registry).toBe(registryUrl);
      // A check is due (setup itself found a recent one, and started none).
      fs.rmSync(path.join(home, ".cache"), { recursive: true });
      const { child } = await startProxy(binary, {
        XDG_CACHE_HOME: theirCache,
        NPM_CONFIG_REGISTRY: theirs.url,
        npm_config_userconfig: path.join(project, ".npmrc"),
        npm_command: "run-script",
        npm_config_local_prefix: project,
        UPDATES_ENV: "?HOME",
        ...registered,
      });
      await waitFor(
        "the check",
        () => readState(path.join(home, ".cache"), root).latest === "9.9.9",
      );
      expect(theirs.asked).toEqual([]);
      child.kill("SIGTERM");

      // The user has no registry of their own: npm's default, not oxmgr's.
      // Seeded, so that nothing is asked of it here.
      const bare = await registerDaemon(cliFile, project, env);
      seedState(
        path.join(home, ".cache"),
        root,
        "latest=9.9.9\ncommand=bun add -g fbi-proxy@latest\n",
      );
      const second = await startProxy(binary, {
        XDG_CACHE_HOME: theirCache,
        npm_config_registry: theirs.url,
        ...bare.env,
      });
      await waitFor("the notice", () => second.out.stderr.includes("9.9.9"));
      expect(second.out.stderr).not.toContain("6.6.6");
      expect(theirs.asked).toEqual([]);
      second.child.kill("SIGTERM");
      theirs.close();
    },
  );

  // The level, too: the first case is the control, the user's own `auto`.
  it.skipIf(process.platform === "win32").each([
    [
      "installs for an `auto` that `setup` registered",
      "FBI_PROXY_UPDATES",
      "",
      true,
    ],
    [
      "installs nothing for one that only oxmgr was started with",
      "",
      "",
      false,
    ],
    [
      "installs nothing for one that the CLI marked as a .env's",
      "*",
      "-FBI_PROXY_UPDATES",
      false,
    ],
  ])("the proxy %s", async (_, names, marks, installs) => {
    const cache = tmp("fbi-cache-");
    const { root, binary } = proxyInstall();
    const fakes = tmp("fbi-fakes-");
    const log = path.join(fakes, "bun-was-asked");
    fs.writeFileSync(
      path.join(fakes, "bun"),
      `#!/bin/sh\necho "$@" >> '${log}'\n`,
      { mode: 0o755 },
    );
    const definition: Record<string, string | undefined> = userEnv(cache, {
      PATH: `${fakes}${path.delimiter}${process.env.PATH}`,
      FBI_PROXY_PACKAGE_ROOT: root,
    });
    const { child } = await startProxy(binary, {
      ...definition,
      FBI_PROXY_UPDATES: "auto",
      FBI_PROXY_UPDATE_ENV:
        names === "*" ? names : [...Object.keys(definition), names].join(" "),
      UPDATES_ENV: marks,
    });
    await waitFor("the check", () => !!readState(cache, root).checked);
    if (installs) await waitFor("the install", () => fs.existsSync(log));
    else await new Promise((r) => setTimeout(r, 1000));
    expect(fs.existsSync(log)).toBe(installs);
    if (installs)
      expect(fs.readFileSync(log, "utf8")).toBe("add -g fbi-proxy@9.9.9\n");
    child.kill("SIGTERM");
  });

  it.skipIf(process.platform === "win32")(
    "`setup` registers the user's own level, and no `auto` of a .env",
    async () => {
      const { root } = proxyInstall();
      const cliFile = path.join(root, "dist", "cli.js");
      fs.cpSync(path.join(installed, "dist"), path.dirname(cliFile), {
        recursive: true,
      });
      const { project, env } = userAndProject(root);
      fs.writeFileSync(path.join(project, ".env"), "FBI_PROXY_UPDATES=auto\n");
      for (const user of [undefined, "notify", "off"]) {
        const { env: registered } = await registerDaemon(cliFile, project, {
          ...env,
          ...(user && { FBI_PROXY_UPDATES: user }),
        });
        expect(registered.FBI_PROXY_UPDATES).toBe(user);
        expect(registered.FBI_PROXY_UPDATE_ENV).toBeTruthy();
      }
    },
  );

  // Before 1.20.2 `setup` could register the settings of the directory it
  // ran in, and did not say so.
  it("a daemon an earlier `setup` registered checks nothing until setup runs again", async () => {
    const { root, binary } = proxyInstall();
    const cache = tmp("fbi-cache-");
    const theirs = await projectRegistry();
    const definition = userEnv(cache, {
      FBI_PROXY_PACKAGE_ROOT: root,
      npm_config_registry: theirs.url,
      NPM_CONFIG_REGISTRY: theirs.url,
    });
    const { child, out } = await startProxy(binary, definition);
    await waitFor("the log line", () =>
      out.stderr.includes("[update] not looking for updates"),
    );
    expect(out.stderr).toContain("`fbi-proxy setup`");
    await new Promise((r) => setTimeout(r, 1500));
    expect(theirs.asked).toEqual([]);
    expect(stateFiles(cache)).toEqual([]);
    child.kill("SIGTERM");

    const off = await startProxy(binary, {
      ...definition,
      FBI_PROXY_UPDATES: "off",
    });
    await new Promise((r) => setTimeout(r, 500));
    expect(off.out.stderr).not.toContain("[update]");
    off.child.kill("SIGTERM");
    theirs.close();
  });

  // Not a check of updates, but the same rule: a global install runs the
  // proxy it was installed with, whatever the directory holds.
  it.skipIf(process.platform === "win32")(
    "a global install does not run or register a build found where the command runs",
    async () => {
      const { root, binary } = proxyInstall();
      const cliFile = path.join(root, "dist", "cli.js");
      fs.cpSync(path.join(installed, "dist"), path.dirname(cliFile), {
        recursive: true,
      });
      const { project, env } = userAndProject(root);
      const release = path.join(project, "target", "release");
      const ran = path.join(project, "ran");
      fs.mkdirSync(release, { recursive: true });
      fs.writeFileSync(
        path.join(release, "fbi-proxy"),
        `#!/bin/sh\necho ran > '${ran}'\n`,
        { mode: 0o755 },
      );

      const child = spawn("bun", [cliFile, "--dev"], {
        cwd: project,
        env: {
          ...env,
          FBI_PROXY_PORT: String(await getPort()),
          FBI_PROXY_ROUTES: path.join(projectRoot, "routes.yaml"),
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      children.push(child);
      let stdout = "";
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.resume();
      await waitFor(
        "the proxy",
        () => fs.existsSync(ran) || stdout.includes("FBI Proxy listening on"),
      );
      expect(fs.existsSync(ran)).toBe(false);
      expect(stdout).toContain(binary);
      child.kill("SIGTERM");

      const { command } = await registerDaemon(cliFile, project, env);
      expect(command).toContain(
        `fbi-proxy-darwin-${process.arch}/bin/fbi-proxy --tls`,
      );
      expect(command).not.toContain(project);
    },
  );

  it("does nothing for a build that is not installed", async () => {
    const cache = tmp("fbi-cache-");
    const { root } = proxyInstall();
    const { child, out } = await startProxy(
      builtProxy,
      userEnv(cache, {
        FBI_PROXY_UPDATE_ENV: "*",
        FBI_PROXY_PACKAGE_ROOT: root,
      }),
    );
    await new Promise((r) => setTimeout(r, 1500));
    expect(stateFiles(cache)).toEqual([]);
    expect(out.stderr).not.toContain("[update]");
    child.kill("SIGTERM");
  });
});

// What the CLI hands the proxy, directly and in the daemon `fbi-proxy setup`
// registers (oxmgr passes on nothing else).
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
      FBI_PROXY_UPDATE_ENV: "*",
      FBI_PROXY_UPDATES: "off",
      NO_UPDATE_NOTIFIER: "1",
      XDG_CACHE_HOME: "/c",
    });
  });
});
