import { useState } from "react";
import { endOtherSessions } from "../../accounts/accountClient";
import { type AccountDevice, hasRefusedTrips, signOut } from "../../accounts/signIn";

const NOT_SIGNED_OUT =
  "Det gick inte att logga ut just nu, så du är fortfarande inloggad. Försök igen.";

/** Where the account is signed in, and the ways out. */
export function DevicesSection({
  device,
  accountId,
  otherSessions,
  setAside,
  onOthersSignedOut,
  onSignedOut,
  onSessionOver,
}: {
  device: AccountDevice;
  accountId: string;
  otherSessions: number;
  /** Whether statistics of the device's own are set aside, and come back at sign-out. */
  setAside: boolean;
  onOthersSignedOut: () => void;
  onSignedOut: () => void;
  onSessionOver: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** Whether the last try left something unsent, which leaving would lose. */
  const [losing, setLosing] = useState(false);

  const signOutHere = async (options?: { losing: boolean }) => {
    if (busy) return;
    setError(undefined);
    setLosing(false);
    setBusy(true);
    const outcome = await signOut(device, options);
    setBusy(false);
    if (outcome === "signed-out") onSignedOut();
    else if (outcome === "session-over") onSessionOver();
    else if (outcome === "unsent") setLosing(true);
    else setError(NOT_SIGNED_OUT);
  };

  const signOutOthers = async () => {
    if (busy) return;
    setError(undefined);
    setLosing(false);
    setBusy(true);
    const reply = await endOtherSessions(device.fetch, accountId);
    setBusy(false);
    if (reply.kind === "ok") onOthersSignedOut();
    else if (reply.kind === "signed-out") onSessionOver();
    else setError("Det gick inte att logga ut de andra enheterna just nu. Försök igen.");
  };

  return (
    <section className="account-section" aria-labelledby="account-devices">
      <h3 id="account-devices" tabIndex={-1}>
        Enheter
      </h3>
      <p>
        {whereSignedIn(otherSessions)}{" "}
        {setAside
          ? "När du loggar ut visar enheten sin egen statistik igen, och en daglig resa som du har börjat på försvinner."
          : "Statistiken på enheten finns kvar när du loggar ut, och en daglig resa som du har börjat på också."}
      </p>
      {setAside && hasRefusedTrips(device.storage) && (
        <p>
          Någon av dina dagliga resor har inte kunnat sparas i kontot. Den finns bara här och
          försvinner också.
        </p>
      )}
      <div className="account-actions">
        <button
          type="button"
          className="account-secondary"
          aria-disabled={busy}
          onClick={() => void signOutHere()}
        >
          Logga ut
        </button>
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
      </div>
      {losing && (
        <>
          <p role="alert" className="account-error">
            {setAside
              ? "Alla resultat har inte synkats än, så du är fortfarande inloggad. Vänta en stund och välj Logga ut igen, så försöker vi synka dem först. Väljer du Logga ut ändå går de förlorade."
              : "Alla resultat har inte skickats än, så du är fortfarande inloggad. Vänta en stund och välj Logga ut igen, så försöker vi skicka dem först. Väljer du Logga ut ändå kommer de aldrig med på topplistorna."}
          </p>
          <button
            type="button"
            className="account-secondary"
            onClick={() => void signOutHere({ losing: true })}
          >
            Logga ut ändå
          </button>
        </>
      )}
      {error !== undefined && (
        <p role="alert" className="account-error">
          {error}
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
