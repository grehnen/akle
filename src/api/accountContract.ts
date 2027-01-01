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

import type { DailyOutcome, PlayerExport } from "./contract";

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
/** Deleting the account, changing its address and adding a passkey need a login this recent. */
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
  /**
   * The form said that friends will see the profile, so every item starts at `friends`. Without it,
   * as from a tab older than profiles, the account is asked later.
   */
  toldAboutProfile?: true;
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
  /** Who may see each profile item; null when the account hasn't been asked yet. */
  profile: ProfileVisibility | null;
  /** Whether other players can ask the account to be friends. */
  acceptsFriendRequests: boolean;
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
 * `PUT /api/account/email`: gives the account another address, which the code from
 * `POST /api/login/code` was sent to. 403 without a recent login, checked first, so the code can
 * still be used; 409 the code is right but another account has the address; 410, 422 and 429 as for
 * `POST /api/login/verify`; 503 accounts are closed.
 */
export interface ChangeEmailRequest {
  loginId: string;
  /** The digits, without spaces. */
  code: string;
}

export interface ChangeEmailResponse {
  /** False when the address was the account's already. */
  changed: boolean;
}

/**
 * `PUT /api/account/friend-requests`, answering with the same as saved. Off stops new requests, by
 * username and from the profile alike; requests already waiting and the invite link still work.
 */
export interface FriendRequestsSetting {
  acceptsFriendRequests: boolean;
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
  /** Whether the account still has to answer who may see its profile. */
  askAboutProfile: boolean;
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
    acceptsFriendRequests: boolean;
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
  /** Who may see each profile item, and when the player answered that or signed up; null: not asked. */
  profile: (ProfileVisibility & { answeredAt: string }) | null;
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

// Profiles

/** What a profile can show besides the username, each with a visibility of its own. */
export const PROFILE_ITEMS = ["statistics", "recentTrips"] as const;
export type ProfileItem = (typeof PROFILE_ITEMS)[number];

/** Whom an item is shown to; the holder always sees it, and `anyone` needs no account. */
export const VISIBILITIES = ["nobody", "friends", "anyone"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export type ProfileVisibility = Record<ProfileItem, Visibility>;

/**
 * `POST /api/account/profile`, which needs a session: answers the question put to accounts from
 * before profiles, `show` meaning every item at `friends` and otherwise `nobody`. The answer is the
 * `ProfileVisibility` as it now is: the first answer stays, so it can differ from this one.
 */
export interface ProfileAnswerRequest {
  show: boolean;
}

/**
 * `PUT /api/account/profile/<item>`, which needs a session: changes one item and answers with the
 * whole `ProfileVisibility`. 404 no such item; 409 the account hasn't been asked yet.
 */
export interface ProfileVisibilityRequest {
  visibility: Visibility;
}

/** The personal stats, but not which row of the distribution today's trip is in. */
export interface ProfileStatistics {
  played: number;
  winPercent: number;
  perfectPercent: number;
  hintFreeWinPercent: number;
  hints: number;
  last10: number;
  currentStreak: number;
  longestStreak: number;
  distribution: { label: DailyOutcome; games: number; withHints: number }[];
}

/** How a finished daily trip went, never with its guesses or emoji line. */
export interface ProfileTrip {
  trip: number;
  won: boolean;
  perfect: boolean;
  /** Guesses over the distance, for a win. */
  extra: number | null;
  /** For a loss. */
  away: number | null;
  hintsUsed: number;
}

/**
 * Who is asking, to the profile's holder: `requested` has asked to be friends, also when the holder
 * declined, and `asked` has a request from the holder to answer. One the viewer declined is a
 * `stranger`'s.
 */
export type ProfileViewer = "holder" | "friend" | "requested" | "asked" | "stranger" | "signed-out";

/**
 * `GET /api/profiles/<username>`, open to anyone. `ACCOUNT_HEADER` names a signed-in viewer, with a
 * 401 when the session doesn't match; without it the viewer is `signed-out`. 404 no account has
 * the username, in any spelling that counts as the same.
 *
 * An item the viewer may not see is left out, and nothing says that it was, or why.
 */
export interface ProfileResponse {
  /** As the holder writes it. */
  username: string;
  viewer: ProfileViewer;
  /**
   * Only to a `friend`: the holder's `id` in the viewer's own `GET /api/friends`, which stays the
   * same when the holder changes username. Missing from a Worker older than the page.
   */
  friendId?: string;
  /**
   * The holder takes no friend requests. Only to a `stranger` or `signed-out`, and not to one who
   * turned down a request the holder still has waiting: asking then makes the two friends. To
   * `requested` it is never sent, so nobody can tell a request declined from one waiting by it.
   */
  requestsOff?: true;
  /** Only to the holder; null when the account hasn't been asked yet. */
  visibility?: ProfileVisibility | null;
  statistics?: ProfileStatistics;
  /** The latest finished daily trips before today's, newest first, at most 10. */
  recentTrips?: ProfileTrip[];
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
 * `POST /api/friends/requests`. 400 for oneself; 403 the player takes no requests; 404 no such
 * username; 409 at `MAX_FRIENDS` or `MAX_WAITING_REQUESTS`. One already sent, declined or not, is
 * still `requested`, and someone who has asked the caller still becomes a friend, whatever that
 * player takes.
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
