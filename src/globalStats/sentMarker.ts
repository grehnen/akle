/**
 * Bump to send every rejected and given-up result again at the next sweep: their marks carry the
 * version they were made under, and an older one no longer counts as answered.
 */
export const RETRY_VERSION = 1;

/** After this many failed attempts a result is given up, so it stops holding the others back. */
export const MAX_FAILED_SENDS = 5;

/**
 * How the server answered for a result, kept on the result itself (a daily history entry, a
 * saved game). A result without one is unsent: there is no separate queue.
 */
export type SentMarker = (
  | { answer: "accepted" | "duplicate" }
  | { answer: "rejected" | "given-up"; version: number }
) & {
  /**
   * Set once the device has left the account the result was finished as: it is never sent again,
   * as anyone, whatever would otherwise make it unsent.
   */
  settled?: true;
  /** Set while the result is set aside with the device's own statistics: how many deep. */
  setAside?: number;
};

/** What a stored result carries about its sending, beside its own fields. */
export type SendState = {
  sent?: SentMarker;
  /** Failed attempts so far; dropped once answered or given up. */
  failedSends?: number;
};

/** Where a result stands with the server, as its tab shows it. */
export type SendStatus = "unsent" | "counted" | "not-counted";

export function sendStatus(state: SendState): SendStatus {
  const { sent } = state;
  if (!isMarker(sent)) return "unsent";
  if (!("version" in sent)) return "counted";
  return sent.version < RETRY_VERSION && !sent.settled ? "unsent" : "not-counted";
}

/** Whether a sweep should send the result: never answered, or marked under an older version. */
export const awaitsSending = (state: SendState): boolean => sendStatus(state) === "unsent";

/** Keeps a result from ever being sent again: see `settled`. Unsent, it is then given up. */
export function settled(state: SendState): SendState {
  const { sent } = sendStatus(state) === "unsent" ? answered("given-up") : state;
  return { sent: { ...sent!, settled: true } };
}

export function answered(answer: SentMarker["answer"]): SendState {
  return answer === "accepted" || answer === "duplicate"
    ? { sent: { answer } }
    : { sent: { answer, version: RETRY_VERSION } };
}

/** One more failed attempt; the fifth gives the result up. */
export function failedOnce(state: SendState): SendState {
  const failedSends = (typeof state.failedSends === "number" ? state.failedSends : 0) + 1;
  return failedSends >= MAX_FAILED_SENDS ? answered("given-up") : { failedSends };
}

function isMarker(value: unknown): value is SentMarker {
  if (typeof value !== "object" || value === null) return false;
  const { answer, version } = value as { answer?: unknown; version?: unknown };
  if (answer === "accepted" || answer === "duplicate") return true;
  return (answer === "rejected" || answer === "given-up") && typeof version === "number";
}

/** A stored result as it was before the server refused it, for sending once more; else as it is. */
export function forgetRejected<Stored extends SendState>(stored: Stored): Stored {
  if (!isMarker(stored.sent) || stored.sent.answer !== "rejected" || stored.sent.settled) {
    return stored;
  }
  const { sent: _sent, failedSends: _failed, ...rest } = stored;
  return rest as Stored;
}

/** The send state stored among a result's fields, as read back; a malformed count is dropped. */
export const readSendState = ({ sent, failedSends }: Record<string, unknown>): SendState => ({
  ...(sent !== undefined && { sent: sent as SendState["sent"] }),
  ...(typeof failedSends === "number" && { failedSends }),
});

/** Just the send state of a stored result that carries one among its other fields. */
export const sendStateOf = ({ sent, failedSends }: SendState): SendState => ({
  ...(sent !== undefined && { sent }),
  ...(failedSends !== undefined && { failedSends }),
});

/**
 * A stored result as it was before the server counted it, for sending again under a new player
 * ID; one it hasn't counted (unsent, rejected, given up), or a settled one, is kept as it is.
 */
export function forgetCounted<Stored extends SendState>(stored: Stored): Stored {
  if (sendStatus(stored) !== "counted" || stored.sent?.settled) return stored;
  const { sent: _sent, failedSends: _failed, ...rest } = stored;
  return rest as Stored;
}
