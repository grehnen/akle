import { type ReactNode, useEffect, useRef, useState } from "react";
import { logInByPasskey } from "../../accounts/passkeys";
import type { AccountName } from "../../api/accountContract";
import type { ApiFetch } from "../../globalStats/apiClient";
import { passkeyLoginError } from "./messages";
import { PasskeyIcon } from "./PasskeyIcon";

/** Logs in with a passkey. For browsers that have them: see `passkeysSupported`. */
export function PasskeyLoginButton({
  fetch,
  confirmAccount,
  focusOnOpen,
  primary = false,
  onLoggedIn,
  children,
}: {
  fetch: ApiFetch;
  /** The account it must be for, when confirming who is there. */
  confirmAccount?: string;
  focusOnOpen?: boolean;
  /** The preferred way on, where there are several. */
  primary?: boolean;
  onLoggedIn: (account: AccountName) => void;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // The player may have closed the dialog, or gone on with a code, before the browser answers.
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);

  const logIn = async () => {
    if (busy) return;
    setError(undefined);
    setBusy(true);
    const attempt = await logInByPasskey(fetch, {
      confirmAccount,
      isWanted: () => isShown.current,
    });
    if (!isShown.current) return;
    setBusy(false);
    if (attempt.kind === "ok") onLoggedIn(attempt.value.account);
    else setError(passkeyLoginError(attempt));
  };

  return (
    <>
      <button
        type="button"
        className={`${primary ? "account-primary" : "account-secondary"} account-passkey-login`}
        autoFocus={focusOnOpen}
        aria-disabled={busy}
        onClick={() => void logIn()}
      >
        <PasskeyIcon />
        {children}
      </button>
      {error !== undefined && (
        <p role="alert" className="account-error">
          {error}
        </p>
      )}
    </>
  );
}
