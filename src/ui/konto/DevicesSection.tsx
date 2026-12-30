import { useState } from "react";
import { endOtherSessions } from "../../accounts/accountClient";
import type { AccountDevice } from "../../accounts/signIn";
import { Setting } from "./Setting";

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
    <Setting
      id="account-devices"
      name="Andra enheter"
      note={otherSessions === 0 ? "Inte inloggad på någon" : `Inloggad på ${otherSessions} till`}
      button={
        otherSessions > 0 && (
          <button
            type="button"
            className="account-secondary"
            aria-label="Logga ut alla andra enheter"
            aria-disabled={busy}
            onClick={() => void signOutOthers()}
          >
            Logga ut
          </button>
        )
      }
    >
      {failed && (
        <p role="alert" className="account-error">
          Det gick inte att logga ut de andra enheterna just nu. Försök igen.
        </p>
      )}
    </Setting>
  );
}
