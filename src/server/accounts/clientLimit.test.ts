import { describe, expect, test } from "bun:test";
import { DEC_20, TEST_SITE } from "../testApi";
import { type LimitedRequest, secondsOverClientLimit } from "./clientLimit";

const HOUR = 60 * 60 * 1000;

/** What each of `times` requests from `ip` is answered; the counts are the module's, so use a new IP per test. */
const ask = (kind: LimitedRequest, ip: string | undefined, times = 1, now = DEC_20) => {
  const request = new Request(TEST_SITE, { headers: ip ? { "CF-Connecting-IP": ip } : {} });
  return Array.from({ length: times }, () => secondsOverClientLimit(kind, request, now));
};
const allowed = (answers: (number | undefined)[]) =>
  answers.filter((answer) => answer === undefined).length;

describe("the limit per IP address", () => {
  test.each([
    ["login-code", 20, "192.0.2.1"],
    ["login-check", 60, "192.0.2.2"],
    ["passkey-options", 60, "192.0.2.3"],
  ] as const)("lets through %s %d times an hour", (kind, limit, ip) => {
    expect(allowed(ask(kind, ip, limit))).toBe(limit);
    expect(ask(kind, ip)).toEqual([3600]);
  });

  test("says how long is left, and starts over after the hour", () => {
    const ip = "192.0.2.4";
    ask("login-code", ip, 20);

    expect(ask("login-code", ip, 1, DEC_20 + HOUR - 1500)).toEqual([2]);
    expect(allowed(ask("login-code", ip, 21, DEC_20 + HOUR))).toBe(20);
  });

  test("counts each kind and each address for itself", () => {
    ask("login-code", "192.0.2.5", 21);

    expect(ask("login-check", "192.0.2.5")).toEqual([undefined]);
    expect(ask("login-code", "192.0.2.6")).toEqual([undefined]);
  });

  test("takes an IPv6 network, a /64, as one address", () => {
    ask("login-code", "2001:db8:0:1::1", 20);

    expect(ask("login-code", "2001:db8:0:1:ffff:2:3:4")).toEqual([3600]);
    expect(ask("login-code", "2001:0DB8::1:0:0:0:9")).toEqual([3600]);
    expect(ask("login-code", "2001:db8:0:2::1")).toEqual([undefined]);
  });

  test("lets everything through without an address, as on the dev server", () => {
    expect(allowed(ask("login-code", undefined, 50))).toBe(50);
  });

  test("remembers at most 10,000 addresses, forgetting the oldest first", () => {
    const later = DEC_20 + 2 * HOUR;
    ask("login-code", "192.0.2.7", 20, later);
    ask("login-code", "192.0.2.8", 20, later);
    for (let index = 0; index < 9_999; index++) {
      ask("login-code", `198.51.${index >> 8}.${index & 255}`, 1, later);
    }

    expect(ask("login-code", "192.0.2.8", 1, later)).toEqual([3600]);
    expect(ask("login-code", "192.0.2.7", 1, later)).toEqual([undefined]);
  });
});
