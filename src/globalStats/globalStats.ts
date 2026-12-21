import type { KeyValueStorage } from "../progress/storage";
import type { ApiFetch } from "./apiClient";
import { createResultSender, type ResultSender } from "./resultSender";
import { RESULT_SOURCES } from "./resultSources";

/**
 * What a view needs to show global stats: how the results API is reached, and the sender its
 * results go out by, shared with the app's sweeps. Views get none while the launch switch is off.
 */
export type GlobalStats = { fetch: ApiFetch; sender: ResultSender };

/** Global stats over `fetch`, with a sender of its own for the device's results in `storage`. */
export const globalStatsOver = (storage: KeyValueStorage, fetch: ApiFetch): GlobalStats => ({
  fetch,
  sender: createResultSender({ storage, fetch, sources: RESULT_SOURCES }),
});
