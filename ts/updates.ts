/**
 * Updates (README "Updates"). updates.mjs, at the package root, does the
 * work: a registry check at most once a day in the background, the notice,
 * and `fbi-proxy upgrade`. This file wires it in.
 *
 * Commands tell about a newer version when they exit (ts/cli.ts calls
 * onStart). The Rust proxy, which runs for days, looks while it runs and
 * logs each new notice once (rs/fbi-proxy.rs). Nothing installs or restarts
 * by itself: the proxy fronts other services.
 */
import yargs from "yargs";
import {
  packageRoot,
  steers,
  updateEnv,
  upgrade,
  versionAt,
} from "../updates.mjs";
import { packageVersion } from "./packageVersion";

export const PKG = "fbi-proxy";

/** `fbi-proxy upgrade [--check] [--to <version>]`; resolves to the exit code. */
export async function runUpgrade(args: string[]): Promise<number> {
  await yargs(args)
    .scriptName("fbi-proxy upgrade")
    .usage(
      "$0 [--check] [--to <version>]\n\n" +
        "Installs the latest fbi-proxy with the package manager that installed\n" +
        "it. A copy that is not a global install (npx, bunx, a project's\n" +
        "dependency, a checkout) is left alone. A running proxy keeps its\n" +
        "version until it restarts.",
    )
    .option("check", {
      type: "boolean",
      description: "Only say whether a newer version exists",
    })
    .option("to", {
      type: "string",
      description: "Install this version or dist-tag instead of latest",
    })
    .wrap(null)
    .strict()
    .demandCommand(0, 0)
    .version(packageVersion())
    .help()
    .parse();
  const root = packageRoot(import.meta.url, PKG);
  const current = (root && versionAt(root)) || packageVersion();
  return upgrade({ pkg: PKG, tool: PKG, current, root, args });
}

/**
 * The variables update checks go by, which the daemon `setup` registers
 * would not get otherwise. (Under sudo there are no checks: updates.mjs and
 * update_check.rs turn them off when SUDO_USER is set.)
 */
const UPDATE_ENV = [
  "FBI_PROXY_UPDATES",
  "FBI_PROXY_NO_UPDATE_NOTIFIER",
  "NO_UPDATE_NOTIFIER",
  "XDG_CACHE_HOME",
  "npm_config_registry",
  "NPM_CONFIG_REGISTRY",
];

/**
 * The environment the Rust proxy needs to look for updates while it runs:
 * the package it was installed with (FBI_PROXY_PACKAGE_ROOT; the binary sits
 * in a package of its own, one per platform), and the user's switches.
 *
 * Only the user's own settings: not those of a `.env` or `.npmrc` in the
 * directory the command runs in. UPDATES_ENV names what else in the proxy's
 * environment (HOME and PATH, for the daemon) is not the user's. Where the
 * two cannot be told apart, the proxy looks for no updates.
 */
export function proxyUpdateEnv(
  env: Record<string, string | undefined> = process.env,
  from: string = import.meta.url,
): Record<string, string> {
  const out: Record<string, string> = {};
  const root = packageRoot(from, PKG);
  if (root) out.FBI_PROXY_PACKAGE_ROOT = root;
  const { env: own, blocked } = updateEnv(env);
  for (const name of UPDATE_ENV) {
    const value = own[name];
    if (value && !(blocked && steers(name))) out[name] = value;
  }
  if (env.UPDATES_ENV) out.UPDATES_ENV = env.UPDATES_ENV;
  if (blocked) out.FBI_PROXY_UPDATES = "off";
  // Everything else in the proxy's environment is accounted for as well.
  out.FBI_PROXY_UPDATE_ENV = "*";
  return out;
}

/**
 * The variables of the daemon `setup` registers: `vars`, and what the proxy
 * needs to look for updates. The daemon also inherits whatever its process
 * manager was started with, perhaps in some project's directory, so
 * FBI_PROXY_UPDATE_ENV names the ones registered here: of the others, none
 * decides where an update comes from (rs/fbi-proxy.rs).
 */
export function daemonEnv(
  vars: Record<string, string>,
  env: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const out = { ...vars, ...proxyUpdateEnv(env) };
  delete out.FBI_PROXY_UPDATE_ENV;
  return { ...out, FBI_PROXY_UPDATE_ENV: Object.keys(out).join(" ") };
}

/** Why a daemon registered from here would not look for updates, or null. */
export function daemonBlocked(): string | null {
  return updateEnv().blocked;
}
