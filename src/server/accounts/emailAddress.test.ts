import { describe, expect, test } from "bun:test";
import { normalizeEmailAddress } from "./emailAddress";

describe("an email address", () => {
  test.each([
    ["  Ada@Example.COM \n", "ada@example.com"],
    ["ada.l+akle@mejl.example.com", "ada.l+akle@mejl.example.com"],
    ["o'brien@example.com", "o'brien@example.com"],
    ["ada@räksmörgås.se", "ada@xn--rksmrgs-5wao1o.se"],
    ["A\u030Asa@example.com", "\u00E5sa@example.com"],
    // The Kelvin sign is a K to Unicode, so the code goes to the plain address too.
    ["\u212Aim@example.com", "kim@example.com"],
  ])("%p is normalised to %p", (typed, address) => {
    expect(normalizeEmailAddress(typed)).toBe(address);
  });

  test("keeps dots and plus tags, which can be different people", () => {
    expect(normalizeEmailAddress("a.da@example.com")).not.toBe(
      normalizeEmailAddress("ada@example.com"),
    );
  });

  test.each([
    "",
    "ada",
    "@example.com",
    "ada@",
    "ada@example",
    "ada@bo@example.com",
    "ada@example.com,bo@example.com",
    "ada@example.com;bo@example.com",
    "ada@example.com bo@example.com",
    "ada @example.com",
    "ada\u00A0b@example.com",
    "ada\r\nBcc: bo@example.com",
    "ada\u0000@example.com",
    "ada\u200B@example.com",
    "Ada <ada@example.com>",
    "<ada@example.com>",
    '"ada"@example.com',
    "ada(comment)@example.com",
    "ada@example.com/path",
    "ada@example.com:25",
    "ada@example.com?x",
    "ada@example%2ecom",
    "ada@[127.0.0.1]",
    "ada@127.0.0.1",
    "ada@0x7f.1",
    "ada@-example.com",
    "ada@example..com",
    "ada@example.com.",
    ".ada@example.com",
    "ada..b@example.com",
  ])("%p is refused", (typed) => {
    expect(normalizeEmailAddress(typed)).toBeUndefined();
  });

  test("is at most 254 characters", () => {
    const address = (length: number) => `ada@${"a.".repeat((length - 6) / 2)}se`;
    expect(address(254)).toHaveLength(254);
    expect(normalizeEmailAddress(address(254))).toBe(address(254));
    expect(normalizeEmailAddress(address(256))).toBeUndefined();
  });
});
