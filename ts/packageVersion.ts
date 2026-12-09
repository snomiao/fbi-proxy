// The version every `--version` of the CLI prints.
//
// yargs looks for package.json starting from the directory that holds
// node_modules, not from this package. Installed, the bundled dist/cli.js
// therefore printed "unknown" (a global install), or the version of the
// project it was installed into. This reads the package's own package.json:
// ts/ in a checkout and dist/ in the installed package are both one level
// below it.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function packageVersion(from: string = import.meta.url): string {
  try {
    const file = path.join(
      path.dirname(fileURLToPath(from)),
      "..",
      "package.json",
    );
    const { version } = JSON.parse(readFileSync(file, "utf8"));
    if (typeof version === "string" && version) return version;
  } catch {}
  return "unknown";
}
