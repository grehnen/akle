import { describe, expect, test } from "bun:test";
import { bunVersionViolation } from "./bunVersion";

describe("bunVersionViolation", () => {
  test("passes when @types/bun matches the packageManager Bun version", () => {
    expect(bunVersionViolation({ packageManager: "bun@1.4.5", typesBun: "1.4.5" })).toBeNull();
  });

  test("tells the reader to bump packageManager when the versions differ", () => {
    const violation = bunVersionViolation({ packageManager: "bun@1.4.4", typesBun: "1.4.5" });
    expect(violation).toContain("Bump");
    expect(violation).toContain("bun@1.4.5");
  });

  test("rejects a range for @types/bun", () => {
    expect(bunVersionViolation({ packageManager: "bun@1.4.5", typesBun: "^1.4.5" })).toContain(
      "exact version",
    );
  });

  test("rejects a packageManager that is not Bun", () => {
    expect(bunVersionViolation({ packageManager: "npm@11.0.0", typesBun: "1.4.5" })).toContain(
      "bun@<version>",
    );
  });
});
