import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { packageVersion } from "./packageVersion";

let dir: string | undefined;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("packageVersion", () => {
  it("is the version of this checkout's package.json", async () => {
    const { default: pkg } = await import("../package.json");
    expect(packageVersion()).toBe(pkg.version);
  });

  // Installed: dist/cli.js inside node_modules/fbi-proxy, under a directory
  // that has a package.json of its own (bun's global one has no version).
  it("reads the package's own package.json from dist/, not the one above node_modules", () => {
    dir = mkdtempSync(path.join(tmpdir(), "fbi-version-"));
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ dependencies: {} }),
    );
    const pkg = path.join(dir, "node_modules", "fbi-proxy");
    mkdirSync(path.join(pkg, "dist"), { recursive: true });
    writeFileSync(
      path.join(pkg, "package.json"),
      JSON.stringify({ name: "fbi-proxy", version: "9.8.7" }),
    );
    expect(
      packageVersion(pathToFileURL(path.join(pkg, "dist", "cli.js")).href),
    ).toBe("9.8.7");
  });

  it("is unknown when there is no package.json to read", () => {
    dir = mkdtempSync(path.join(tmpdir(), "fbi-version-"));
    mkdirSync(path.join(dir, "dist"));
    expect(
      packageVersion(pathToFileURL(path.join(dir, "dist", "cli.js")).href),
    ).toBe("unknown");
  });
});
