import { MAX_RESULTS_BODY_BYTES, MAX_RESULTS_PER_REQUEST, type ResultItem } from "../api/contract";
import { storedSignIn } from "../accounts/signedInAccount";
import { type KeyValueStorage, readJson, removeKey, writeJson } from "../progress/storage";
import { type ApiFetch, type ApiReply, sendResults } from "./apiClient";
import { type Caller, isAccountCaller, readCaller } from "./caller";
import { answered, failedOnce, type SendState } from "./sentMarker";

/**
 * A finished result that awaits sending, as a result source finds it on the device. It knows
 * how to keep its own send state, on the stored result itself.
 */
export type UnsentResult = {
  /** Tells results apart across sources, such as `daily:56`. */
  key: string;
  item: ResultItem;
  /**
   * Replaces the result's send state (`sent`, `failedSends`) with `change` of the state stored
   * now, leaving the result's other fields as they are.
   */
  record(storage: KeyValueStorage, change: (state: SendState) => SendState): void;
};

/** Finds the unsent results of one kind on the device, in the order they're to be sent. */
export type ResultSource = (storage: KeyValueStorage) => UnsentResult[];

/** What starts a sweep; only `online` may cut short a wait after a network error. */
export type SweepTrigger = "load" | "online" | "join" | "after-send";

/**
 * `navigator.locks`, or a stand-in: lets one tab at a time sweep. A sweep asks `ifAvailable`
 * (and gets `null` while another tab holds it); erasure waits its turn.
 */
export type SweepLocks = {
  request<T>(
    name: string,
    options: { ifAvailable?: boolean },
    callback: (lock: unknown) => Promise<T>,
  ): Promise<T>;
};

export type ResultSender = {
  /**
   * Sends every unsent result found as it starts, one request at a time, unless another tab is
   * sweeping or the wait after a failure hasn't run out. Stops at the first failure. Once the
   * server says the device is signed out, results stay unsent and nothing goes out until the page
   * loads again or the player signs in.
   */
  sweep(trigger: SweepTrigger): Promise<void>;
  /**
   * Sends these results at once (a live finish, _Försök igen_): no lock, and no wait except an
   * unexpired `Retry-After`. A failure counts as an attempt and lengthens the wait all the same.
   */
  sendNow(results: UnsentResult[]): Promise<void>;
  /**
   * Sends every unsent result once, before the player leaves who they are sent as: waits its turn
   * after a sweep, and for nothing else but an unexpired `Retry-After`. A failure isn't counted as an
   * attempt, so trying again and again gives no result up and holds back no later sweep.
   */
  sendBeforeLeaving(): Promise<void>;
  /** The unsent results on the device, in send order. */
  unsent(): UnsentResult[];
  /**
   * Called whenever this tab records an answer or a failure, and whenever another tab changes
   * the device's storage (its answers, joining, withdrawing), so open views read it afresh.
   */
  subscribe(listener: () => void): () => void;
  /**
   * Runs `task` while no tab sweeps and this tab sends nothing: waits for this tab's request in
   * flight and for the sweep lock, and starts no new request until `task` settles. Withdrawing from global
   * statistik erases under it, so no swept result arrives after the erasure, and signing in and
   * out change under it who results are sent as. Sending may go on afterwards, even where the
   * server had said that the device was signed out.
   */
  whileStopped<T>(task: () => Promise<T>): Promise<T>;
};

/** Where the wait after a failed send is kept, so a reload doesn't cut it short. */
export const SEND_WAIT_KEY = "akle:send-wait";

/** The wait after a failed send: the next sweep not before `notBefore`. */
type SendWait = {
  notBefore: number;
  /** Failures in a row, which double the wait. */
  failures: number;
  /** What the last failure was: the server's `Retry-After` binds even a live send. */
  cause: "network-error" | "server" | "retry-after";
};

const FIRST_WAIT_MS = 60_000;
const LONGEST_WAIT_MS = 60 * 60_000;
const SWEEP_LOCK = "akle:sweep";

export function createResultSender({
  storage,
  fetch,
  sources,
  clock = Date.now,
  locks = globalThis.navigator?.locks as SweepLocks | undefined,
  beforeSweep,
  otherTabs = globalThis.window,
}: {
  storage: KeyValueStorage;
  fetch: ApiFetch;
  sources: ResultSource[];
  clock?: () => number;
  locks?: SweepLocks;
  /**
   * Readies stored results before a sweep looks for unsent ones, such as flagging old saves
   * finished; a failure here doesn't stop the sweep.
   */
  beforeSweep?: () => Promise<void>;
  /** Where the browser tells of other tabs' storage changes: the window's `storage` events. */
  otherTabs?: Pick<Window, "addEventListener" | "removeEventListener">;
}): ResultSender {
  const listeners = new Set<() => void>();
  let sweepingHere = false;
  let stops = 0;
  let inFlight: Promise<unknown> = Promise.resolve();
  /** The caller the server no longer knows as signed in: nothing more is sent as them. */
  let signedOut: { caller: Caller; signIn: string | null } | undefined;
  const isSignedOut = (caller: Caller) =>
    // Since another sign-in, here or in another tab, the account is signed in to again.
    caller === signedOut?.caller && storedSignIn(storage) === signedOut.signIn;
  const unsent = () => sources.flatMap((source) => source(storage));

  /**
   * Sends one request and records its outcome. `moved-on` means another tab signed in or out
   * meanwhile: nothing is recorded, and what is unsent now must be found afresh.
   */
  async function send(
    results: UnsentResult[],
    { countFailures = true } = {},
  ): Promise<"answered" | "failed" | "moved-on"> {
    // Read afresh for every request, so sending stops as soon as the player withdraws in any tab.
    const caller = readCaller(storage);
    if (!caller || stops > 0 || results.length === 0 || isSignedOut(caller)) {
      return "failed";
    }
    const signIn = storedSignIn(storage);
    const sending = sendResults(
      fetch,
      caller,
      results.map((result) => result.item),
    );
    inFlight = sending;
    const reply = await sending;
    const callerNow = readCaller(storage);
    if (callerNow !== caller && (isAccountCaller(callerNow) || isAccountCaller(caller))) {
      return "moved-on";
    }
    if (reply.kind === "signed-out") signedOut = { caller, signIn };
    else record(results, reply, countFailures);
    for (const listener of listeners) listener();
    return reply.kind === "ok" ? "answered" : "failed";
  }

  function record(
    results: UnsentResult[],
    reply: Exclude<ApiReply<string[]>, { kind: "signed-out" }>,
    countFailures: boolean,
  ) {
    if (reply.kind === "ok") {
      removeKey(storage, SEND_WAIT_KEY);
      results.forEach((result, index) => {
        const answer = reply.value[index];
        result.record(storage, () => answered(isAnswer(answer) ? answer : "rejected"));
      });
    } else if (reply.kind === "refused") {
      // Any 4xx but 429 says the request can never succeed as it is.
      for (const result of results) result.record(storage, () => answered("rejected"));
    } else {
      if (countFailures) for (const result of results) result.record(storage, failedOnce);
      const hasRetryAfter = reply.kind === "retry-later" && reply.retryAfterSeconds !== undefined;
      if (countFailures || hasRetryAfter) lengthenWait(reply);
    }
  }

  function lengthenWait(
    reply: Exclude<ApiReply<unknown>, { kind: "ok" | "refused" | "signed-out" }>,
  ) {
    const previous = readWait();
    const failures = (previous?.failures ?? 0) + 1;
    const retryAfterSeconds = reply.kind === "retry-later" ? reply.retryAfterSeconds : undefined;
    const wait: SendWait =
      retryAfterSeconds !== undefined
        ? { notBefore: clock() + retryAfterSeconds * 1000, failures, cause: "retry-after" }
        : {
            notBefore: clock() + Math.min(FIRST_WAIT_MS * 2 ** (failures - 1), LONGEST_WAIT_MS),
            failures,
            cause: reply.kind === "network-error" ? "network-error" : "server",
          };
    writeJson(storage, SEND_WAIT_KEY, wait);
  }

  function readWait(): SendWait | undefined {
    const stored = readJson(storage, SEND_WAIT_KEY) as Partial<SendWait> | undefined;
    if (typeof stored?.notBefore !== "number" || typeof stored.failures !== "number") {
      return undefined;
    }
    return stored as SendWait;
  }

  /** Whether a `Retry-After` hasn't run out, which binds even a live send. */
  function toldToWait(): boolean {
    const wait = readWait();
    return wait?.cause === "retry-after" && clock() < wait.notBefore;
  }

  async function sweepUnlocked(): Promise<boolean> {
    let sentAny = false;
    for (const request of packed(unsent())) {
      const outcome = await send(request);
      if (outcome === "failed") return sentAny;
      sentAny = true;
      if (outcome === "moved-on") return sentAny;
    }
    return sentAny;
  }

  const sender: ResultSender = {
    async sweep(trigger) {
      if (!readCaller(storage) || sweepingHere) return;
      const wait = readWait();
      const waiting = wait !== undefined && clock() < wait.notBefore;
      if (waiting && !(trigger === "online" && wait.cause === "network-error")) return;
      sweepingHere = true;
      let sentAny = false;
      try {
        await beforeSweep?.().catch(() => {});
        sentAny = locks
          ? await locks.request(SWEEP_LOCK, { ifAvailable: true }, (lock) =>
              lock ? sweepUnlocked() : Promise.resolve(false),
            )
          : await sweepUnlocked();
      } finally {
        sweepingHere = false;
      }
      if (sentAny) await sender.sweep("after-send");
    },
    async sendNow(results) {
      if (toldToWait()) return;
      if ((await send(results)) !== "failed") await sender.sweep("after-send");
    },
    async sendBeforeLeaving() {
      if (toldToWait()) return;
      await beforeSweep?.().catch(() => {});
      const sendAll = async () => {
        for (const request of packed(unsent())) {
          if ((await send(request, { countFailures: false })) !== "answered") return;
        }
      };
      await (locks ? locks.request(SWEEP_LOCK, {}, sendAll) : sendAll());
    },
    unsent,
    subscribe(listener) {
      listeners.add(listener);
      const onStorage = () => listener();
      otherTabs?.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        otherTabs?.removeEventListener("storage", onStorage);
      };
    },
    async whileStopped(task) {
      stops++;
      try {
        await inFlight;
        // Another tab's live send (_Försök igen_, a finish) runs without the lock and can still
        // land after `task`; its next request reads the caller afresh and finds it gone.
        return await (locks ? locks.request(SWEEP_LOCK, {}, task) : task());
      } finally {
        signedOut = undefined;
        stops--;
      }
    },
  };
  return sender;
}

const utf8Bytes = (text: string) => new TextEncoder().encode(text).byteLength;
/** A request body's bytes besides its items, as `sendResults` writes it, and between two items. */
const EMPTY_BODY_BYTES = utf8Bytes(JSON.stringify({ items: [] }));
const SEPARATOR_BYTES = 1;

/**
 * Splits results into requests, keeping send order: at most 50 results each, and each body no
 * larger than the server reads. A result too large by itself goes alone.
 */
function packed(results: UnsentResult[]): UnsentResult[][] {
  const requests: UnsentResult[][] = [];
  let request: UnsentResult[] = [];
  let bytes = EMPTY_BODY_BYTES;
  for (const result of results) {
    const itemBytes = utf8Bytes(JSON.stringify(result.item));
    const full =
      request.length === MAX_RESULTS_PER_REQUEST ||
      bytes + SEPARATOR_BYTES + itemBytes > MAX_RESULTS_BODY_BYTES;
    if (request.length > 0 && full) {
      requests.push(request);
      request = [];
      bytes = EMPTY_BODY_BYTES;
    }
    bytes += (request.length > 0 ? SEPARATOR_BYTES : 0) + itemBytes;
    request.push(result);
  }
  if (request.length > 0) requests.push(request);
  return requests;
}

const isAnswer = (value: unknown): value is "accepted" | "duplicate" | "rejected" =>
  value === "accepted" || value === "duplicate" || value === "rejected";
