import { existsSync } from "fs";
import { chmod } from "fs/promises";
import path from "path";
import { getFbiProxyFilename } from "./getProxyFilename";
import { nativeBinary } from "./nativeBinary";
import { $ } from "./dSpawn";
import { installLabel, packageRoot } from "../updates.mjs";

if (import.meta.main) {
  await getFbiProxyBinary();
}

export async function getFbiProxyBinary({
  rebuild = false,
  originalCwd = "",
} = {}) {
  const isWin = process.platform === "win32";
  const binaryName = getFbiProxyFilename();
  const binarySuffix = isWin ? ".exe" : "";

  // This package's own directory: the checkout, or where it is installed.
  const root = packageRoot(import.meta.url, "fbi-proxy") ?? process.cwd();

  // Check for local build in original working directory first
  // This allows users to run `bunx fbi-proxy` from their local repo and use their own build
  // Only for bunx and the like, which run what the directory holds anyway. An
  // installed fbi-proxy runs its own binary wherever it is started, and a
  // checkout its own build (below).
  const oneOff = ["bunx", "npx", "pnpm dlx"].includes(installLabel(root));
  if (!rebuild && originalCwd && oneOff) {
    const localBuilt = path.join(
      originalCwd,
      `target/release/fbi-proxy${binarySuffix}`,
    );
    if (existsSync(localBuilt)) {
      console.log(`Using local build: ${localBuilt}`);
      await chmod(localBuilt, 0o755).catch(() => {});
      return localBuilt;
    }
  }

  // Check for pre-built binary in Docker container
  const dockerBinary = "/app/bin/fbi-proxy";
  if (!rebuild && existsSync(dockerBinary)) {
    return dockerBinary;
  }

  // Installed from npm with the binary for this machine in its own platform
  // package (fbi-proxy-<os>-<arch>). Absent in a checkout, and where optional
  // dependencies were left out; the lookups below apply there.
  const packaged = rebuild
    ? null
    : nativeBinary("fbi-proxy", "fbi-proxy", import.meta.url);
  if (packaged) {
    await chmod(packaged, 0o755).catch(() => {});
    return packaged;
  }

  const release = path.join(root, "release", binaryName);
  const built = path.join(root, `target/release/fbi-proxy${binarySuffix}`);

  // return built if exists
  if (!rebuild && existsSync(built)) {
    // Ensure the binary has execute permissions
    await chmod(built, 0o755).catch(() => {}); // Ignore errors if we can't change permissions
    return built;
  }

  // return release if exists
  if (!rebuild && existsSync(release)) {
    // Ensure the binary has execute permissions
    await chmod(release, 0o755).catch(() => {}); // Ignore errors if we can't change permissions
    return release;
  }

  // build and return built target
  await $.cwd(root)`cargo build --release --bin fbi-proxy`;
  if (existsSync(built)) {
    // Ensure the binary has execute permissions
    await chmod(built, 0o755).catch(() => {}); // Ignore errors if we can't change permissions
    return built;
  }

  throw new Error(
    "Oops, failed to build fbi-proxy binary. Please check your Rust setup.",
  );
}
