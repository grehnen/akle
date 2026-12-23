import { expect, test } from "bun:test";
import { standInsIn } from "./standIns";

test("finds either stand-in for the login email in a bundle", () => {
  expect(standInsIn("console.log(`[akle-login-stand-in] ${code}`)")).toEqual([
    "akle-login-stand-in",
  ]);
  expect(standInsIn("INSERT INTO preview_login_outbox")).toEqual(["preview_login_outbox"]);
});

test("passes a bundle without them", () => {
  expect(standInsIn("INSERT INTO login_codes")).toEqual([]);
});
