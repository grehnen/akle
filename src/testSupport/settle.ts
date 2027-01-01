import { act } from "react";
import { workChanges, workInProgress } from "./workInProgress";

/*
 * Waiting for what a test set going to come to its end, with no fixed sleep. It has when:
 *
 * - the in-process server has answered every request it got, and no passkey is being made or used.
 *   A request that a test's own `fetch` holds back never reaches the server, so isn't waited for;
 * - no timer of SHORT_MS or less is pending, and every such interval has ticked since the wait
 *   began. Longer ones, as for a toast, are the test's to wait for. So is jsdom's frame, 17 ms after
 *   each change to the page: it only reports resizes and media queries, which these tests have none
 *   of, and waiting for it would take most of the suite's time;
 * - nothing more has happened for some turns of the event loop, which promises, jsdom's history
 *   and modules already loaded get by on. A module not yet loaded may need longer: import what the
 *   app loads lazily before the tests.
 */

const SHORT_MS = 10;
const QUIET_TURNS = 5;
const GIVE_UP_MS = 4000;

type Timer = { ms: number; repeats: boolean; fired: number };
const shortTimers = new Map<number, Timer>();
let timersFired = 0;

/** Notes the short timers, which otherwise run as they always do. */
function watchTimers() {
  const { setTimeout, setInterval, clearTimeout, clearInterval } = globalThis;
  const watched =
    (start: typeof setTimeout | typeof setInterval, repeats: boolean) =>
    (run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) => {
      if (ms > SHORT_MS) return start(run, ms, ...args);
      const timer: Timer = { ms, repeats, fired: 0 };
      const handle = start(() => {
        timer.fired = ++timersFired;
        if (!repeats) shortTimers.delete(Number(handle));
        run(...args);
      }, ms);
      shortTimers.set(Number(handle), timer);
      return handle;
    };
  const forgetting =
    (clear: typeof clearTimeout) => (handle?: Parameters<typeof clearTimeout>[0]) => {
      shortTimers.delete(Number(handle));
      clear(handle);
    };
  Object.assign(globalThis, {
    setTimeout: watched(setTimeout, false),
    setInterval: watched(setInterval, true),
    clearTimeout: forgetting(clearTimeout),
    clearInterval: forgetting(clearInterval),
  });
}
watchTimers();

function newWait(giveUpMs: number) {
  const firedBefore = timersFired;
  const giveUpAt = performance.now() + giveUpMs;
  const waitingFor = () => [
    ...workInProgress(),
    ...[...shortTimers.values()]
      .filter(({ repeats, fired }) => !repeats || fired <= firedBefore)
      .map(({ ms, repeats }) => `${repeats ? "an interval" : "a timer"} of ${ms} ms`),
  ];
  const happenings = () => workChanges() + timersFired;

  const giveUpIfLate = () => {
    if (performance.now() < giveUpAt) return;
    const busy = waitingFor().join(", ") || "nothing known, but something keeps happening";
    throw new Error(`Not settled after ${giveUpMs} ms. Waiting for: ${busy}`);
  };
  const untilQuiet = async () => {
    let quietTurns = 0;
    let before = happenings();
    while (quietTurns < QUIET_TURNS) {
      giveUpIfLate();
      await new Promise<void>((resolve) => setImmediate(resolve));
      const now = happenings();
      quietTurns = now === before && waitingFor().length === 0 ? quietTurns + 1 : 0;
      before = now;
    }
  };
  return { untilQuiet, happenings, giveUpIfLate };
}

/** Waits for what a test without a page set going. */
export const settleWithoutPage = (giveUpMs = GIVE_UP_MS) => newWait(giveUpMs).untilQuiet();

/** Waits for what a test set going, and for the page to show what came of it. */
export async function settle() {
  const wait = newWait(GIVE_UP_MS);
  let pageChanged = false;
  const observer = new window.MutationObserver(() => {
    pageChanged = true;
  });
  observer.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  try {
    // React renders as `act` ends, which can set more going: done after a round that changes nothing.
    let before: number;
    do {
      wait.giveUpIfLate();
      pageChanged = false;
      before = wait.happenings();
      await act(wait.untilQuiet);
      pageChanged ||= observer.takeRecords().length > 0;
    } while (pageChanged || wait.happenings() !== before);
  } finally {
    observer.disconnect();
  }
}
