import { type ReactNode, useEffect, useRef, useState } from "react";
import { logInByPasskey } from "../../accounts/passkeys";
import type { AccountName } from "../../api/accountContract";
import type { ApiFetch } from "../../globalStats/apiClient";
import { passkeyLoginError } from "./messages";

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

/** A person with a key, as passkeys are marked elsewhere. */
const PasskeyIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
    <circle cx="9" cy="7" r="4" />
    <path d="M1.5 20c0-4.1 3.2-7 7.5-7 1.7 0 3.2.4 4.4 1.2a5 5 0 0 0 1.6 3.5V20z" />
    <path
      fillRule="evenodd"
      d="M18.5 9a4 4 0 0 0-1.5 7.7V22l1.5 1.5 2.3-2.3-1.4-1.5 1.4-1.4-.9-1.5A4 4 0 0 0 18.5 9zm0 2.2a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4z"
    />
  </svg>
);
