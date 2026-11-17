import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";

test("no arrow function's default parameter calls a function", () => {
  const folder = join(process.cwd(), "src");
  const offenders = readdirSync(folder)
    .filter((name) => name.endsWith(".ts"))
    .flatMap((name) =>
      [...readFileSync(join(folder, name), "utf8").matchAll(/\(\s*\w+\s*(?::[^)=]*)?=\s*\w+\([^)]*\)\s*\)\s*=>/g)].map(
        (match) => `${name}: ${match[0]}`,
      ),
    );
  expect(offenders).toEqual([]);
});
