import { AppLink } from "./AppLink";

/** Where the account is: the page at `/konto`. */
export const ACCOUNT_PATH = "/konto";

/** Shown instead of a pool or board once the server says this device is no longer signed in. */
export function SignedOutNote({ className }: { className: string }) {
  return (
    <p role="alert" className={className}>
      Du är utloggad. <AppLink href={ACCOUNT_PATH}>Logga in igen</AppLink>.
    </p>
  );
}
