import { useState } from "react";
import { endOtherSessions } from "../../accounts/accountClient";
import type { AccountDevice } from "../../accounts/signIn";

/** Where else the account is signed in, and signing out there. */
export function DevicesSection({
  device,
  accountId,
  otherSessions,
  onOthersSignedOut,
  onSessionOver,
}: {
  device: AccountDevice;
  accountId: string;
  otherSessions: number;
  onOthersSignedOut: () => void;
  onSessionOver: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const signOutOthers = async () => {
    if (busy) return;
    setFailed(false);
    setBusy(true);
    const reply = await endOtherSessions(device.fetch, accountId);
    setBusy(false);
    if (reply.kind === "ok") onOthersSignedOut();
    else if (reply.kind === "signed-out") onSessionOver();
    else setFailed(true);
  };

  return (
    <section className="account-section" aria-labelledby="account-devices">
      <h3 id="account-devices">Enheter</h3>
      <p>{whereSignedIn(otherSessions)}</p>
      {otherSessions > 0 && (
        <button
          type="button"
          className="account-secondary"
          aria-disabled={busy}
          onClick={() => void signOutOthers()}
        >
          Logga ut alla andra enheter
        </button>
      )}
      {failed && (
        <p role="alert" className="account-error">
          Det gick inte att logga ut de andra enheterna just nu. Försök igen.
        </p>
      )}
    </section>
  );
}

function whereSignedIn(otherSessions: number): string {
  if (otherSessions === 0) return "Du är inloggad bara på den här enheten.";
  return otherSessions === 1
    ? "Du är inloggad här och på en annan enhet."
    : `Du är inloggad här och på ${otherSessions} andra enheter.`;
}
