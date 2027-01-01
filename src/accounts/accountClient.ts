import type {
  AccountExport,
  AccountName,
  AccountResponse,
  AddPasskeyRequest,
  ChangeEmailRequest,
  ChangeEmailResponse,
  DeviceRequest,
  FriendInvite,
  FriendRequestRequest,
  FriendRequestResponse,
  FriendRequestsSetting,
  FriendsResponse,
  InviteResponse,
  LoginCodeRequest,
  LoginCodeResponse,
  LoginVerifyRequest,
  LoginVerifyResponse,
  PasskeyLoginRequest,
  PasskeyLoginResponse,
  PasskeyOptions,
  PasskeyResponse,
  ProfileAnswerRequest,
  ProfileItem,
  ProfileResponse,
  ProfileVisibility,
  ProfileVisibilityRequest,
  SignUpRequest,
  SyncRequest,
  SyncResponse,
  UsernameRequest,
  UsernameResponse,
  Visibility,
} from "../api/accountContract";
import { type ApiFetch, type ApiReply, call } from "../globalStats/apiClient";
import { accountCaller, type Caller, playerCaller } from "../globalStats/caller";

/*
 * Every call to the account and friends routes; `accountContract.ts` says what each refusal's
 * status means. Those that take an `accountId` need a session, and name the account the caller
 * believes it is signed in to, so a tab left on one account can't act on another: the answer is
 * then `signed-out`.
 */

type Method = "GET" | "POST" | "PUT" | "DELETE";

function request<T>(
  fetch: ApiFetch,
  caller: Caller | undefined,
  method: Method,
  path: string,
  body?: object,
  readBody?: (response: Response) => Promise<T>,
): Promise<ApiReply<T>> {
  const sent = body && {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
  return call<T>(fetch, path, caller, { method, ...sent }, readBody);
}

/** As `request`, for an answer without a body, or with one that isn't read. */
const act = (
  fetch: ApiFetch,
  caller: Caller | undefined,
  method: Method,
  path: string,
  body?: object,
) => request<void>(fetch, caller, method, path, body, async () => {});

// Login

export const askForLoginCode = (fetch: ApiFetch, email: string) =>
  request<LoginCodeResponse>(fetch, undefined, "POST", "/api/login/code", {
    email,
  } satisfies LoginCodeRequest);

const withoutSpaces = (code: string) => code.replace(/\s/g, "");

/**
 * Checks a code as typed, spaces and all. `playerId`, the device's own, is only for suggesting its
 * Smeknamn as the username. A right code works once: after `sign-up`, go on to `signUp` with the
 * same `loginId`, also after a reload, and after a 409 (`confirmAccount`) ask for a new code.
 */
export const verifyLoginCode = (
  fetch: ApiFetch,
  playerId: string | undefined,
  { code, ...verify }: LoginVerifyRequest,
) =>
  request<LoginVerifyResponse>(
    fetch,
    playerId === undefined ? undefined : playerCaller(playerId),
    "POST",
    "/api/login/verify",
    { ...verify, code: withoutSpaces(code) } satisfies LoginVerifyRequest,
  );

export const signUp = (fetch: ApiFetch, details: SignUpRequest) =>
  request<AccountName>(fetch, undefined, "POST", "/api/account", details);

/** The options for one try with a passkey: every try, failed or not, needs new ones. */
export const passkeyLoginOptions = (fetch: ApiFetch) =>
  request<PasskeyOptions>(fetch, undefined, "POST", "/api/passkeys/login/options");

export const logInWithPasskey = (fetch: ApiFetch, login: PasskeyLoginRequest) =>
  request<PasskeyLoginResponse>(fetch, undefined, "POST", "/api/passkeys/login", login);

// Account

/** The account; without `accountId`, whichever one the browser's session is for. */
export const loadAccount = (fetch: ApiFetch, accountId?: string) =>
  request<AccountResponse>(
    fetch,
    accountId === undefined ? undefined : accountCaller(accountId),
    "GET",
    "/api/account",
  );

export const changeUsername = (fetch: ApiFetch, accountId: string, username: string) =>
  request<UsernameResponse>(fetch, accountCaller(accountId), "PUT", "/api/account/username", {
    username,
  } satisfies UsernameRequest);

/**
 * Moves the account's login to the address a code from `askForLoginCode` went to, the code as
 * typed. A 403 needs a new login first, and after a 409 ask for a code to another address.
 */
export const changeEmail = (
  fetch: ApiFetch,
  accountId: string,
  { loginId, code }: ChangeEmailRequest,
) =>
  request<ChangeEmailResponse>(fetch, accountCaller(accountId), "PUT", "/api/account/email", {
    loginId,
    code: withoutSpaces(code),
  } satisfies ChangeEmailRequest);

/** Whether others can ask the account to be friends; answers with what the server now has. */
export const setAcceptsFriendRequests = async (
  fetch: ApiFetch,
  accountId: string,
  acceptsFriendRequests: boolean,
): Promise<ApiReply<boolean>> => {
  const reply = await request<FriendRequestsSetting>(
    fetch,
    accountCaller(accountId),
    "PUT",
    "/api/account/friend-requests",
    { acceptsFriendRequests } satisfies FriendRequestsSetting,
  );
  return reply.kind === "ok" ? { kind: "ok", value: reply.value.acceptsFriendRequests } : reply;
};

/** Merges a player into the account; `accountSync.ts` does it for the device's own. */
export const mergeDevicePlayer = (fetch: ApiFetch, accountId: string, playerId: string) =>
  act(fetch, accountCaller(accountId), "POST", "/api/account/device", {
    playerId,
  } satisfies DeviceRequest);

export const syncHistory = (fetch: ApiFetch, accountId: string, sync: SyncRequest) =>
  request<SyncResponse>(fetch, accountCaller(accountId), "POST", "/api/account/sync", sync);

export const loadAccountExport = (fetch: ApiFetch, accountId: string) =>
  request<AccountExport>(fetch, accountCaller(accountId), "GET", "/api/account/export");

/** Erases the account on the server; use `deleteAccount` in `signIn.ts`, which readies the device. */
export const eraseAccount = (fetch: ApiFetch, accountId: string) =>
  act(fetch, accountCaller(accountId), "DELETE", "/api/account");

/** Ends this browser's session; use `signOut` in `signIn.ts`, which readies the device. */
export const endSession = (fetch: ApiFetch, accountId: string) =>
  act(fetch, accountCaller(accountId), "DELETE", "/api/account/session");

/** Signs out every other device. */
export const endOtherSessions = (fetch: ApiFetch, accountId: string) =>
  act(fetch, accountCaller(accountId), "DELETE", "/api/account/sessions");

/** The options for one try at adding a passkey; a 403 needs a new login first. */
export const newPasskeyOptions = (fetch: ApiFetch, accountId: string) =>
  request<PasskeyOptions>(fetch, accountCaller(accountId), "POST", "/api/account/passkeys/options");

export const addPasskey = (fetch: ApiFetch, accountId: string, response: PasskeyResponse) =>
  act(fetch, accountCaller(accountId), "POST", "/api/account/passkeys", {
    response,
  } satisfies AddPasskeyRequest);

export const removePasskey = (fetch: ApiFetch, accountId: string, passkeyId: string) =>
  act(
    fetch,
    accountCaller(accountId),
    "DELETE",
    `/api/account/passkeys/${encodeURIComponent(passkeyId)}`,
  );

// Profiles

/** The profile at a username, as the account sees it; without `accountId`, as anyone does. */
export const loadProfile = (fetch: ApiFetch, accountId: string | undefined, username: string) =>
  request<ProfileResponse>(
    fetch,
    accountId === undefined ? undefined : accountCaller(accountId),
    "GET",
    `/api/profiles/${encodeURIComponent(username)}`,
  );

/** Whether friends may see the profile; an answer already given, on any device, stays. */
export const answerProfileQuestion = (fetch: ApiFetch, accountId: string, show: boolean) =>
  request<ProfileVisibility>(fetch, accountCaller(accountId), "POST", "/api/account/profile", {
    show,
  } satisfies ProfileAnswerRequest);

export const setProfileVisibility = (
  fetch: ApiFetch,
  accountId: string,
  item: ProfileItem,
  visibility: Visibility,
) =>
  request<ProfileVisibility>(
    fetch,
    accountCaller(accountId),
    "PUT",
    `/api/account/profile/${item}`,
    { visibility } satisfies ProfileVisibilityRequest,
  );

// Friends

/*
 * A `friendId` here is an `id` from `loadFriends`, or a profile's `friendId`: made for this viewer
 * alone, for these paths only.
 * It isn't an account ID, so never compare it with the account on the device.
 */

export const loadFriends = (fetch: ApiFetch, accountId: string) =>
  request<FriendsResponse>(fetch, accountCaller(accountId), "GET", "/api/friends");

export const askToBeFriends = (fetch: ApiFetch, accountId: string, username: string) =>
  request<FriendRequestResponse>(fetch, accountCaller(accountId), "POST", "/api/friends/requests", {
    username,
  } satisfies FriendRequestRequest);

const friendRequestPath = (friendId: string) =>
  `/api/friends/requests/${encodeURIComponent(friendId)}`;

export const acceptFriendRequest = (fetch: ApiFetch, accountId: string, friendId: string) =>
  act(fetch, accountCaller(accountId), "PUT", friendRequestPath(friendId));

/** Declines the other player's friend request, or takes back one's own. */
export const dropFriendRequest = (fetch: ApiFetch, accountId: string, friendId: string) =>
  act(fetch, accountCaller(accountId), "DELETE", friendRequestPath(friendId));

export const removeFriend = (fetch: ApiFetch, accountId: string, friendId: string) =>
  act(fetch, accountCaller(accountId), "DELETE", `/api/friends/${encodeURIComponent(friendId)}`);

/** A new invite link, replacing any older. */
export const createInvite = (fetch: ApiFetch, accountId: string) =>
  request<FriendInvite>(fetch, accountCaller(accountId), "POST", "/api/friends/invite");

export const closeInvite = (fetch: ApiFetch, accountId: string) =>
  act(fetch, accountCaller(accountId), "DELETE", "/api/friends/invite");

/** Who an invite link is from; anyone may ask. */
export const loadInvite = (fetch: ApiFetch, token: string) =>
  request<InviteResponse>(fetch, undefined, "GET", `/api/invites/${encodeURIComponent(token)}`);

export const acceptInvite = (fetch: ApiFetch, accountId: string, token: string) =>
  request<InviteResponse>(
    fetch,
    accountCaller(accountId),
    "POST",
    `/api/invites/${encodeURIComponent(token)}/accept`,
  );
