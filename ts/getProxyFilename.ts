// Name of the proxy binary for this machine under ./release, as the GitHub
// release assets are named (see .releaserc.json).
export function getFbiProxyFilename(
  platform: string = process.platform,
  arch: string = process.arch,
) {
  return (
    {
      "darwin-arm64": "fbi-proxy-macos-arm64",
      "darwin-x64": "fbi-proxy-macos-x64",
      "linux-arm64": "fbi-proxy-linux-arm64",
      "linux-x64": "fbi-proxy-linux-x64",
      "linux-x86_64": "fbi-proxy-linux-x64",
      "win32-arm64": "fbi-proxy-windows-arm64.exe",
      "win32-x64": "fbi-proxy-windows-x64.exe",
    }[platform + "-" + arch] || "fbi-proxy-linux-x64"
  );
}
