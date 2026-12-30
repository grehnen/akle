import { useState } from "react";
import { makePasskey } from "../../accounts/passkeys";
import type { AccountName } from "../../api/accountContract";
import type { ApiFetch } from "../../globalStats/apiClient";
import { passkeyAddError } from "./messages";

/** Offers a passkey right after a login by email, to an account that has none. */
export function OfferPasskey({
  fetch,
  account,
  onAdded,
  onSkipped,
  onTooLate,
  onSessionOver,
}: {
  fetch: ApiFetch;
  account: AccountName;
  onAdded: () => void;
  onSkipped: () => void;
  /** The login is no longer recent enough to add one without confirming who is there. */
  onTooLate: () => void;
  onSessionOver: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const add = async () => {
    if (busy) return;
    setError(undefined);
    setBusy(true);
    const attempt = await makePasskey(fetch, account.id);
    setBusy(false);
    if (attempt.kind === "ok") onAdded();
    else if (attempt.kind === "signed-out") onSessionOver();
    else if (attempt.kind === "refused" && attempt.status === 403) onTooLate();
    else setError(passkeyAddError(attempt));
  };

  return (
    <>
      <p className="account-lead">
        Med en passkey använder du fingeravtryck, ansikte eller skärmlås i stället för en mejlad
        kod.
      </p>
      <div className="account-ways-on">
        <button
          type="button"
          className="account-primary"
          aria-disabled={busy}
          onClick={() => void add()}
        >
          Lägg till passkey
        </button>
        {error !== undefined && (
          <p role="alert" className="account-error">
            {error}
          </p>
        )}
        <button
          type="button"
          className="account-secondary"
          aria-disabled={busy}
          onClick={() => !busy && onSkipped()}
        >
          Inte nu
        </button>
      </div>
    </>
  );
}
