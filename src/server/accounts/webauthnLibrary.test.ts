import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dir, "../..");

test("the passkey library is loaded only by its own module, and only when needed", () => {
  const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => ({ file, code: readFileSync(join(SRC, file), "utf8") }));
  const filesWith = (pattern: RegExp) =>
    sources.filter(({ code }) => pattern.test(code)).map(({ file }) => file);

  expect(filesWith(/["']@simplewebauthn\/server/)).toEqual(["server/accounts/webauthnLibrary.ts"]);
  expect(filesWith(/import\(["'][^"']*\/webauthnLibrary["']\)/)).toEqual([
    "server/accounts/passkeys.ts",
  ]);
  expect(filesWith(/from ["'][^"']*\/webauthnLibrary["']/)).toEqual([]);
});
