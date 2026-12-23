import type { PasskeyLoginResponse, PasskeyOptions } from "../api/accountContract";
import type { ApiFetch, ApiReply } from "../globalStats/apiClient";
import {
  addPasskey,
  logInWithPasskey,
  newPasskeyOptions,
  passkeyLoginOptions,
} from "./accountClient";

/*
 * Making and using passkeys in this browser. Every try asks the server for new options, as each
 * answer, right or wrong, uses its challenge up.
 */

/** What came of a try: the server's answer, or how it ended in the browser. */
export type PasskeyAttempt<T> =
  | ApiReply<T>
  /** The player closed the browser's dialog, or let it time out: nothing to explain. */
  | { kind: "cancelled" }
  /** Adding only: this device has a passkey for the account already. */
  | { kind: "already-here" }
  | { kind: "browser-failed" };

/** Whether to offer passkeys at all. Known without loading the library. */
export const passkeysSupported = (): boolean =>
  typeof (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential === "function";

/** Loaded only when a passkey is made or used, so neither the game nor /konto grows by it. */
const loadLibrary = () => import("@simplewebauthn/browser");
type Library = Awaited<ReturnType<typeof loadLibrary>>;

/**
 * Logs the browser in with a passkey the player picks. `confirmAccount` is the account it must be
 * for. `isWanted` is asked before each further step, so a try the page has left goes no further.
 */
export const logInByPasskey = (
  fetch: ApiFetch,
  { confirmAccount, isWanted }: { confirmAccount?: string; isWanted: () => boolean },
): Promise<PasskeyAttempt<PasskeyLoginResponse>> =>
  attempt(
    () => passkeyLoginOptions(fetch),
    ({ startAuthentication }, options) =>
      startAuthentication({
        optionsJSON: options as Parameters<typeof startAuthentication>[0]["optionsJSON"],
      }),
    (response) => logInWithPasskey(fetch, { response, confirmAccount }),
    isWanted,
  );

/** Makes a passkey on this device and adds it to the account. A 403 needs a new login first. */
export const makePasskey = (fetch: ApiFetch, accountId: string): Promise<PasskeyAttempt<void>> =>
  attempt(
    () => newPasskeyOptions(fetch, accountId),
    ({ startRegistration }, options) =>
      startRegistration({
        optionsJSON: options as Parameters<typeof startRegistration>[0]["optionsJSON"],
      }),
    (response) => addPasskey(fetch, accountId, response),
  );

async function attempt<T>(
  askForOptions: () => Promise<ApiReply<PasskeyOptions>>,
  openDialog: (library: Library, options: PasskeyOptions) => Promise<object>,
  answer: (response: object) => Promise<ApiReply<T>>,
  isWanted: () => boolean = () => true,
): Promise<PasskeyAttempt<T>> {
  // Both at once: some browsers open the dialog only soon after the player's press.
  const [library, options] = await Promise.all([
    loadLibrary().catch(() => undefined),
    askForOptions(),
  ]);
  if (options.kind !== "ok") return options;
  if (!library) return { kind: "network-error" };
  if (!isWanted()) return { kind: "cancelled" };
  let response: object;
  try {
    response = await openDialog(library, options.value);
  } catch (error) {
    return browserFailure(error);
  }
  return isWanted() ? answer(response) : { kind: "cancelled" };
}

/** Browsers tell these apart only by name, and say the same for a closed dialog and a timeout. */
function browserFailure(error: unknown): PasskeyAttempt<never> {
  const name = error instanceof Error ? error.name : undefined;
  if (name === "NotAllowedError" || name === "AbortError") return { kind: "cancelled" };
  if (name === "InvalidStateError") return { kind: "already-here" };
  console.error(error);
  return { kind: "browser-failed" };
}
