/**
 * What the app and the account routes of the API (`src/server/accounts/`) agree on, as
 * `contract.ts` is for the rest: plain data only. Answers are JSON and never cached; an error has
 * a status and no body, and 429 and 5xx mean later. Besides the errors listed with each request:
 *
 * - 400 for a body that isn't the shape given here, 413 for one over its limit;
 * - 401 on every route that needs a session, when the cookie holds no live one or `ACCOUNT_HEADER`
 *   names another account;
 * - 403 for anything but a GET sent from another site;
 * - 503 from a host this deployment doesn't serve accounts on.
 */

import type { PlayerExport } from "./contract";

/**
 * The request header a signed-in device sends to the game's own routes instead of the player ID:
 * its account's ID, which the session cookie must match. Otherwise the answer is a 401: this device
 * is no longer signed in. That is also the answer to a player ID that was merged into an account.
 *
 * The account and friends routes go by the cookie, and check this header too when it is sent, so a
 * tab still showing one account can't act on another. `POST /api/account/sync` and
 * `POST /api/account/device` require it: a 400 without it.
 */
export const ACCOUNT_HEADER = "Akle-Account";

/** A body larger than this is a 413, but for the sync's and those with a passkey response. */
export const MAX_ACCOUNT_BODY_BYTES = 1024;
export const MAX_SYNC_BODY_BYTES = 64 * 1024;
export const MAX_PASSKEY_BODY_BYTES = 16 * 1024;

export const LOGIN_CODE_DIGITS = 8;
export const LOGIN_CODE_MINUTES = 10;
/** How long after giving the right code a new player can still choose a username. */
export const SIGN_UP_MINUTES = 30;
/** Deleting the account and adding a passkey need a login this recent. */
export const RECENT_LOGIN_MINUTES = 10;

/** `POST /api/account/sync` takes at most this many entries; more is a 400. */
export const MAX_SYNC_ENTRIES = 400;
export const MAX_PASSKEYS = 10;
export const MAX_FRIENDS = 100;
/** How many friend requests one player can have waiting for an answer. */
export const MAX_WAITING_REQUESTS = 20;
export const INVITE_DAYS = 7;

/** Times in every type below are milliseconds since 1970, UTC. */
type Timestamp = number;

/** An account as its own devices know it; in the friends lists `id` is something else, see there. */
export interface AccountName {
  id: string;
  username: string;
}

// Login

/**
 * `POST /api/login/code`: emails a code. The answer is the same whether or not the address has an
 * account. 400 not an address; 422 the address can't get mail; 429 too many codes for this address,
 * or from this IP address, with `Retry-After`; 503 accounts are closed, too many codes for everyone, or
 * sending failed.
 */
export interface LoginCodeRequest {
  email: string;
}

export interface LoginCodeResponse {
  /** Needed with the code; only the browser that asked has it. */
  loginId: string;
}

/**
 * `POST /api/login/verify`, which may carry the player ID. 409 the code is right but not for
 * `confirmAccount`; 410 expired, used or out of attempts; 422 wrong code; 429 too many tries from this
 * IP address.
 */
export interface LoginVerifyRequest {
  loginId: string;
  /** The digits, without spaces. */
  code: string;
  /** The ID of the account that must be the one signing in, to confirm who is there. */
  confirmAccount?: string;
}

export type LoginVerifyResponse =
  /** With the session cookie. */
  | { kind: "signed-in"; account: AccountName }
  /** No account has the address: `POST /api/account` with the same `loginId` creates one. */
  | {
      kind: "sign-up";
      /** The calling player's Smeknamn, when it is free as a username. */
      suggestedUsername: string | null;
    };

/**
 * `POST /api/account`: a 201 with an `AccountName` and the session cookie. 400 a name against the
 * rules; 409 taken; 410 more than `SIGN_UP_MINUTES` since the code; 422 on the blocklist.
 */
export interface SignUpRequest {
  loginId: string;
  username: string;
  /** The date of the privacy notice the player was shown, YYYY-MM-DD. */
  noticeDate: string;
}

/**
 * WebAuthn's options and responses in their JSON form, passed between the browser and the passkey
 * library untouched, so only those two know their shape.
 */
export type PasskeyOptions = object;
export type PasskeyResponse = object;

/**
 * `POST /api/passkeys/login/options` answers `PasskeyOptions`, 429 for too many from this IP
 * address, or 503 when too many logins are under way or no account at all has a passkey.
 * `POST /api/passkeys/login` then takes this and answers `PasskeyLoginResponse` with the session
 * cookie. 409 as for a code; 410 the challenge is gone; 422 not verified.
 */
export interface PasskeyLoginRequest {
  response: PasskeyResponse;
  confirmAccount?: string;
}

export interface PasskeyLoginResponse {
  account: AccountName;
}

// Account: every route needs a session

/** `GET /api/account`. */
export interface AccountResponse extends AccountName {
  createdAt: Timestamp;
  passkeys: PasskeySummary[];
  /** How many other devices are signed in. */
  otherSessions: number;
}

export interface PasskeySummary {
  id: string;
  createdAt: Timestamp;
  lastUsedAt: Timestamp | null;
}

/** `PUT /api/account/username`, answering with the name as saved. 400, 409 and 422 as at sign-up. */
export interface UsernameRequest {
  username: string;
}

export interface UsernameResponse {
  username: string;
}

/**
 * `POST /api/account/device`: merges this device's player into the account. A 204, also when it
 * already was or there is none; 409 when another account has it.
 */
export interface DeviceRequest {
  playerId?: string;
}

/** `POST /api/account/sync`: sends finished daily trips and gets what other devices have sent. */
export interface SyncRequest {
  /** The revision this device last got, or null after signing in. */
  revision: number | null;
  entries: SyncedTrip[];
}

/** A finished daily trip as a device sends it; the server works out the rest. */
export interface SyncedTrip {
  trip: number;
  /** One ✅/🟩/🟧/🟥 per guess, in guess order. */
  emojiLine: string;
  /** How many hints were taken, 0–3. */
  hints: number;
  /**
   * Kommun codes, in the order they were guessed; absent when the device doesn't have them any more.
   * Ones that don't fit the trip and the line are left out, and the rest of the entry kept.
   */
  guesses?: string[];
}

/** A finished daily trip as the account has it. */
export interface SyncedHistoryEntry extends SyncedTrip {
  won: boolean;
  /** Guesses over the distance, for a win. */
  extra: number | null;
  perfect: boolean;
}

export interface SyncResponse {
  revision: number;
  username: string;
  /** How many friend requests wait for this player's answer. */
  friendRequests: number;
  /** The trips sent that can't have been played like that; sending them again won't help. */
  rejected: number[];
  /** The account's whole history; left out when the device already has all of it. */
  entries?: SyncedHistoryEntry[];
}

/**
 * `GET /api/account/export`: everything the server holds for the account, but for the hashes of its
 * session cookies, its login codes, an attempt to add a passkey that is under way, and a request
 * the player took back, which stays stored if the other player had declined it. `/konto`, the
 * privacy notice and the runbook name the same exceptions. Times are ISO 8601, as in the rest of
 * the export.
 */
export interface AccountExport extends PlayerExport {
  account: AccountName & {
    /** The username's folded form, which is what must be unique. */
    usernameKey: string;
    createdAt: string;
    noticeDate: string;
    /** The SHA-256 of the email address; the address isn't stored. */
    emailHash: string;
    /** How many entries `history` has had added. */
    historyRevision: number;
  };
  passkeys: {
    id: string;
    publicKey: string;
    counter: number;
    /** How the browser said it can be reached, such as `internal` or `usb`. */
    transports: string[];
    createdAt: string;
    lastUsedAt: string | null;
  }[];
  sessions: {
    createdAt: string;
    authenticatedAt: string;
    /** The day (YYYY-MM-DD, UTC) it was last renewed. */
    renewedOn: string;
    expiresAt: string;
  }[];
  /** The ID hashes of the players merged into the account, as `player.idHash` was in their exports. */
  claimedPlayers: string[];
  history: (SyncedHistoryEntry & { away: number | null })[];
  friends: { username: string; since: string }[];
  friendRequests: {
    /** A request the other player declined reads as waiting, here as everywhere. */
    sent: { username: string; sentAt: string }[];
    received: { username: string; sentAt: string }[];
    /** Those this player declined; `sentAt` is null once the sender has taken the request back. */
    declined: { username: string; sentAt: string | null; declinedAt: string }[];
  };
  /** The invite link, also one that has expired but isn't cleaned up yet. */
  invite: { token: string; expiresAt: string } | null;
}

/*
 * Without a body: `DELETE /api/account` (204; 403 without a recent login) and
 * `DELETE /api/account/session` (204, also without a session), both clearing the cookie;
 * `DELETE /api/account/sessions` (204), signing out every other device;
 * `DELETE /api/account/passkeys/<id>` (204); and `POST /api/account/passkeys/options`, answering
 * `PasskeyOptions` (403 without a recent login, 409 at `MAX_PASSKEYS`).
 */

/** `POST /api/account/passkeys`: a 201. 410 the challenge is gone; 422 not verified. */
export interface AddPasskeyRequest {
  response: PasskeyResponse;
}

// Friends: every route but `GET /api/invites/<token>` needs a session

/**
 * `GET /api/friends`. Each `id` is what the caller's own requests below name that player by: always
 * the same for the same player, but neither their account's ID nor what others know them by.
 */
export interface FriendsResponse {
  friends: (AccountName & { since: Timestamp })[];
  incoming: FriendRequestSummary[];
  outgoing: FriendRequestSummary[];
  invite: FriendInvite | null;
}

export interface FriendRequestSummary extends AccountName {
  sentAt: Timestamp;
}

/** Also the 201 answer to `POST /api/friends/invite`, which replaces any older link. */
export interface FriendInvite {
  token: string;
  expiresAt: Timestamp;
}

/**
 * `POST /api/friends/requests`. 400 for oneself; 404 no such username; 409 at `MAX_FRIENDS` or
 * `MAX_WAITING_REQUESTS`.
 */
export interface FriendRequestRequest {
  username: string;
}

export interface FriendRequestResponse {
  /** `friends` when the other player had already asked. */
  status: "requested" | "friends";
}

/*
 * Without a body, all 204: `PUT /api/friends/requests/<id>` accepts (404 none, 409 at the
 * limit), `DELETE` of the same declines or takes back, `DELETE /api/friends/<id>` ends a
 * friendship and `DELETE /api/friends/invite` turns the link off, as declining and ending do too.
 */

/**
 * `GET /api/invites/<token>`, and `POST /api/invites/<token>/accept`, which makes the two friends:
 * the username of the player who made the link. 404 for a link that isn't open; accepting one's own
 * is a 400, and 409 at the limit.
 */
export interface InviteResponse {
  username: string;
}
