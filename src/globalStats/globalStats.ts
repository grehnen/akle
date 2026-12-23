import { type AccountSync, createAccountSync } from "../accounts/accountSync";
import type { KeyValueStorage } from "../progress/storage";
import type { ApiFetch } from "./apiClient";
import { createResultSender, type ResultSender } from "./resultSender";
import { RESULT_SOURCES } from "./resultSources";

/**
 * What a view needs to show global stats: how the results API is reached, and the sender its
 * results go out by, shared with the app's sweeps. Views get none while the launch switch is off.
 */
export type GlobalStats = {
  fetch: ApiFetch;
  sender: ResultSender;
  /** Keeps a signed-in device's history the same as its account's. */
  accountSync: AccountSync;
};

/** Global stats over `fetch`, with a sender of its own for the device's results in `storage`. */
export function globalStatsOver(storage: KeyValueStorage, fetch: ApiFetch): GlobalStats {
  const sender = createResultSender({ storage, fetch, sources: RESULT_SOURCES });
  return { fetch, sender, accountSync: createAccountSync({ storage, fetch, sender }) };
}
