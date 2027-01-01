import { loadAccount } from "../../accounts/accountClient";
import type { AccountResponse } from "../../api/accountContract";
import type { ApiFetch, ApiReply } from "../../globalStats/apiClient";

/** What the server has for a setting after a try to save it, saved or not. */
type Saved<T> = { kind: "known"; value: T } | { kind: "unknown" } | { kind: "signed-out" };

/**
 * Saves a setting of the account. Without a yes only the account itself tells what the server has:
 * the save may have arrived although its answer didn't, and another device may have made another.
 */
export async function saveSetting<T>(
  fetch: ApiFetch,
  accountId: string,
  save: () => Promise<ApiReply<T>>,
  /** The setting as the account has it; undefined from a Worker older than the setting. */
  settingOf: (account: AccountResponse) => T | undefined,
): Promise<Saved<T>> {
  const reply = await save();
  if (reply.kind === "ok") return { kind: "known", value: reply.value };
  if (reply.kind === "signed-out") return reply;
  const account = await loadAccount(fetch, accountId);
  if (account.kind === "signed-out") return account;
  const value = account.kind === "ok" ? settingOf(account.value) : undefined;
  return value === undefined ? { kind: "unknown" } : { kind: "known", value };
}
