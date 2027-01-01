import { describe, expect, test } from "bun:test";
import type { ApiFetch } from "../globalStats/apiClient";
import * as client from "./accountClient";

/** What one call sent: `METHOD path`, its identity header if any, and its body if any. */
async function sent(makeCall: (fetch: ApiFetch) => Promise<unknown>) {
  let request: unknown[] = [];
  await makeCall(async (path, init) => {
    const headers = new Headers(init?.headers);
    const identity = [...headers].filter(([name]) => name.startsWith("akle-"));
    request = [`${init?.method} ${path}`, ...identity.map((header) => header.join(": "))];
    if (init?.body !== undefined) {
      expect(headers.get("Content-Type")).toBe("application/json");
      request.push(JSON.parse(String(init.body)));
    }
    return Response.json({});
  });
  return request;
}

const ADA = "akle-account: ada";
const SIGN_UP = { loginId: "l", username: "Ada", noticeDate: "2026-12-23" };

describe("the account and friends calls go where the contract says", () => {
  test.each<[string, (fetch: ApiFetch) => Promise<unknown>, unknown[]]>([
    [
      "a login code",
      (fetch) => client.askForLoginCode(fetch, "ada@example.com"),
      ["POST /api/login/code", { email: "ada@example.com" }],
    ],
    [
      "checking a code typed with a space, with the device's player",
      (fetch) => client.verifyLoginCode(fetch, "p-1", { loginId: "l", code: "1234 5678 " }),
      ["POST /api/login/verify", "akle-player-id: p-1", { loginId: "l", code: "12345678" }],
    ],
    [
      "confirming who is there with a code",
      (fetch) =>
        client.verifyLoginCode(fetch, undefined, {
          loginId: "l",
          code: "12345678",
          confirmAccount: "ada",
        }),
      ["POST /api/login/verify", { loginId: "l", code: "12345678", confirmAccount: "ada" }],
    ],
    ["signing up", (fetch) => client.signUp(fetch, SIGN_UP), ["POST /api/account", SIGN_UP]],
    [
      "passkey login options",
      (fetch) => client.passkeyLoginOptions(fetch),
      ["POST /api/passkeys/login/options"],
    ],
    [
      "a passkey login",
      (fetch) => client.logInWithPasskey(fetch, { response: { id: "k" } }),
      ["POST /api/passkeys/login", { response: { id: "k" } }],
    ],
    ["the account, whoever it is", (fetch) => client.loadAccount(fetch), ["GET /api/account"]],
    [
      "the account the device has",
      (fetch) => client.loadAccount(fetch, "ada"),
      ["GET /api/account", ADA],
    ],
    [
      "a new username",
      (fetch) => client.changeUsername(fetch, "ada", "Ada2"),
      ["PUT /api/account/username", ADA, { username: "Ada2" }],
    ],
    [
      "merging a player",
      (fetch) => client.mergeDevicePlayer(fetch, "ada", "p-1"),
      ["POST /api/account/device", ADA, { playerId: "p-1" }],
    ],
    [
      "a sync",
      (fetch) => client.syncHistory(fetch, "ada", { revision: null, entries: [] }),
      ["POST /api/account/sync", ADA, { revision: null, entries: [] }],
    ],
    [
      "the export",
      (fetch) => client.loadAccountExport(fetch, "ada"),
      ["GET /api/account/export", ADA],
    ],
    ["deletion", (fetch) => client.eraseAccount(fetch, "ada"), ["DELETE /api/account", ADA]],
    [
      "signing out",
      (fetch) => client.endSession(fetch, "ada"),
      ["DELETE /api/account/session", ADA],
    ],
    [
      "signing out the others",
      (fetch) => client.endOtherSessions(fetch, "ada"),
      ["DELETE /api/account/sessions", ADA],
    ],
    [
      "new passkey options",
      (fetch) => client.newPasskeyOptions(fetch, "ada"),
      ["POST /api/account/passkeys/options", ADA],
    ],
    [
      "a new address, its code typed with a space",
      (fetch) => client.changeEmail(fetch, "ada", { loginId: "l", code: "1234 5678" }),
      ["PUT /api/account/email", ADA, { loginId: "l", code: "12345678" }],
    ],
    [
      "a new passkey",
      (fetch) => client.addPasskey(fetch, "ada", { id: "k" }),
      ["POST /api/account/passkeys", ADA, { response: { id: "k" } }],
    ],
    [
      "removing a passkey",
      (fetch) => client.removePasskey(fetch, "ada", "k-1"),
      ["DELETE /api/account/passkeys/k-1", ADA],
    ],
    [
      "a profile, as the account sees it",
      (fetch) => client.loadProfile(fetch, "ada", "Bo Ek/Å"),
      ["GET /api/profiles/Bo%20Ek%2F%C3%85", ADA],
    ],
    [
      "a profile, as anyone sees it",
      (fetch) => client.loadProfile(fetch, undefined, "Bo"),
      ["GET /api/profiles/Bo"],
    ],
    [
      "the answer to the profile question",
      (fetch) => client.answerProfileQuestion(fetch, "ada", false),
      ["POST /api/account/profile", ADA, { show: false }],
    ],
    [
      "who sees a profile item",
      (fetch) => client.setProfileVisibility(fetch, "ada", "recentTrips", "anyone"),
      ["PUT /api/account/profile/recentTrips", ADA, { visibility: "anyone" }],
    ],
    ["the friends", (fetch) => client.loadFriends(fetch, "ada"), ["GET /api/friends", ADA]],
    [
      "a friend request",
      (fetch) => client.askToBeFriends(fetch, "ada", "Bo"),
      ["POST /api/friends/requests", ADA, { username: "Bo" }],
    ],
    [
      "accepting one",
      (fetch) => client.acceptFriendRequest(fetch, "ada", "bo"),
      ["PUT /api/friends/requests/bo", ADA],
    ],
    [
      "declining or taking back one",
      (fetch) => client.dropFriendRequest(fetch, "ada", "bo"),
      ["DELETE /api/friends/requests/bo", ADA],
    ],
    [
      "ending a friendship",
      (fetch) => client.removeFriend(fetch, "ada", "bo"),
      ["DELETE /api/friends/bo", ADA],
    ],
    [
      "a new invite link",
      (fetch) => client.createInvite(fetch, "ada"),
      ["POST /api/friends/invite", ADA],
    ],
    [
      "turning it off",
      (fetch) => client.closeInvite(fetch, "ada"),
      ["DELETE /api/friends/invite", ADA],
    ],
    ["whose link it is", (fetch) => client.loadInvite(fetch, "t"), ["GET /api/invites/t"]],
    [
      "accepting an invite",
      (fetch) => client.acceptInvite(fetch, "ada", "t"),
      ["POST /api/invites/t/accept", ADA],
    ],
  ])("%s", async (_name, makeCall, expected) => {
    expect(await sent(makeCall)).toEqual(expected);
  });
});
