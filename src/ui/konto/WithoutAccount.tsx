import { useId, useState } from "react";
import { type AccountDevice, continueWithoutAccount } from "../../accounts/signIn";

/** _Fortsätt utan konto_, for a device whose session is over, or with statistics set aside. */
export function WithoutAccount({
  device,
  setAside,
  losing,
  onContinued,
  onNowLosing,
}: {
  device: AccountDevice;
  /** Whether statistics of the device's own are set aside, and come back with it. */
  setAside: boolean;
  /** Whether results are lost by it that logging in again would save. */
  losing: boolean;
  onContinued: () => void;
  /** Since this was shown, there are results to lose by it: show it again. */
  onNowLosing: () => void;
}) {
  const warning = useId();
  const [busy, setBusy] = useState(false);
  const [noRoom, setNoRoom] = useState(false);
  const leave = async () => {
    if (busy) return;
    setNoRoom(false);
    setBusy(true);
    const outcome = await continueWithoutAccount(device, { losing });
    setBusy(false);
    if (outcome === "left") onContinued();
    else if (outcome === "losing") onNowLosing();
    else setNoRoom(true);
  };
  return (
    <section className="account-section">
      <p>
        {setAside
          ? "Enhetens egen statistik är undansparad. Den kommer tillbaka om du fortsätter utan konto, och en daglig resa som du har börjat på med kontot försvinner då."
          : "Statistiken på enheten finns kvar om du fortsätter utan konto, och en daglig resa som du har börjat på också."}
      </p>
      {losing && (
        <p id={warning}>
          {setAside ? (
            <>
              <strong>Det finns resultat som inte har synkats än.</strong> De går förlorade om du
              fortsätter utan konto. Logga in igen om du vill ha kvar dem.
            </>
          ) : (
            <>
              <strong>Det finns resultat som inte har skickats än.</strong> De kommer aldrig med på
              topplistorna om du fortsätter utan konto. Logga in igen om du vill ha med dem.
            </>
          )}
        </p>
      )}
      <button
        type="button"
        className="account-secondary"
        aria-describedby={losing ? warning : undefined}
        aria-disabled={busy}
        onClick={() => void leave()}
      >
        Fortsätt utan konto
      </button>
      {noRoom && (
        <p role="alert" className="account-error">
          Webbläsaren har inte plats för att ta tillbaka statistiken. Frigör utrymme och försök
          igen.
        </p>
      )}
    </section>
  );
}
