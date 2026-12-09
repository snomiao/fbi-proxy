import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getFbiProxyFilename } from "./getProxyFilename";

// The names the GitHub release gives the binaries (.releaserc.json), which a
// checkout downloads into ./release.
const assets: string[] = JSON.parse(
  readFileSync(new URL("../.releaserc.json", import.meta.url), "utf8"),
)
  .plugins.find(
    (p: unknown) => Array.isArray(p) && p[0] === "@semantic-release/github",
  )[1]
  .assets.map((a: { name: string }) => a.name);

describe("getFbiProxyFilename", () => {
  for (const [platform, arch] of [
    ["linux", "x64"],
    ["linux", "arm64"],
    ["darwin", "x64"],
    ["darwin", "arm64"],
    ["win32", "x64"],
    ["win32", "arm64"],
  ]) {
    it(`names a release asset on ${platform}-${arch}`, () => {
      expect(assets).toContain(getFbiProxyFilename(platform, arch));
    });
  }

  it("names the macOS binaries by their CPU", () => {
    expect(getFbiProxyFilename("darwin", "arm64")).toBe(
      "fbi-proxy-macos-arm64",
    );
    expect(getFbiProxyFilename("darwin", "x64")).toBe("fbi-proxy-macos-x64");
  });
});
