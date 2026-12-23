import type { KeyValueStorage } from "../progress/storage";
import { LOGIN_EMAIL_SENDER, type LoginEmailSender } from "./loginEmailSender";

/** Where a signed-in device keeps its account; written and read by `signedInAccount.ts`. */
export const SIGNED_IN_ACCOUNT_KEY = "akle:account";

/**
 * Whether the game leads to accounts: they are open in production, this is a dev server or a PR
 * preview, or the device is already signed in, so closing accounts strands nobody.
 */
export function accountsShown(
  storage: Pick<KeyValueStorage, "getItem">,
  sender: LoginEmailSender | null = LOGIN_EMAIL_SENDER,
): boolean {
  return (
    sender !== null ||
    import.meta.env.DEV === true ||
    import.meta.env.AKLE_PREVIEW_BUILD === true ||
    isSignedIn(storage)
  );
}

function isSignedIn(storage: Pick<KeyValueStorage, "getItem">): boolean {
  try {
    return storage.getItem(SIGNED_IN_ACCOUNT_KEY) !== null;
  } catch {
    return false;
  }
}
