import { useState } from "react";
import { type AccountDevice, hasRefusedTrips, signOut } from "../../accounts/signIn";

const NOT_SIGNED_OUT =
  "Det gick inte att logga ut just nu, så du är fortfarande inloggad. Försök igen.";

/** Who is signed in, and _Logga ut_, with what that would lose. */
export function Identity({
  device,
  username,
  setAside,
  onSignedOut,
  onSessionOver,
}: {
  device: AccountDevice;
  username: string;
  /** Whether statistics of the device's own are set aside, and come back at sign-out. */
  setAside: boolean;
  onSignedOut: () => void;
  onSessionOver: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  /** Whether the last try left something unsent, which leaving would lose. */
  const [losing, setLosing] = useState(false);

  const leave = async (options?: { losing: boolean }) => {
    if (busy) return;
    setFailed(false);
    setLosing(false);
    setBusy(true);
    const outcome = await signOut(device, options);
    setBusy(false);
    if (outcome === "signed-out") onSignedOut();
    else if (outcome === "session-over") onSessionOver();
    else if (outcome === "unsent") setLosing(true);
    else setFailed(true);
  };

  return (
    <div className="account-identity">
      <div className="account-identity-row">
        <p>
          <span className="visually-hidden">Inloggad som </span>
          <strong>{username}</strong>
        </p>
        <button
          type="button"
          className="account-secondary"
          aria-disabled={busy}
          onClick={() => void leave()}
        >
          Logga ut
        </button>
      </div>
      {setAside && (
        <p>
          Enhetens egen statistik är undansparad och kommer tillbaka när du loggar ut. En daglig
          resa som du har börjat på försvinner då.
        </p>
      )}
      {setAside && hasRefusedTrips(device.storage) && (
        <p>
          Någon av dina dagliga resor har inte kunnat sparas i kontot. Den finns bara här och
          försvinner också.
        </p>
      )}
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
            onClick={() => void leave({ losing: true })}
          >
            Logga ut ändå
          </button>
        </>
      )}
      {failed && (
        <p role="alert" className="account-error">
          {NOT_SIGNED_OUT}
        </p>
      )}
    </div>
  );
}
