import { describe, expect, it } from "vitest";
import { $ } from "./dSpawn";

describe("$", () => {
  it("keeps an interpolated value with spaces as one argument", async () => {
    const script =
      "process.stdout.write(JSON.stringify(process.argv.slice(1)))";
    const { out, code } =
      await $`${process.execPath} -e ${script} ${"C:\\Users\\First Last\\a b"} two`;
    expect(code).toBe(0);
    expect(JSON.parse(out)).toEqual(["C:\\Users\\First Last\\a b", "two"]);
  });
});
