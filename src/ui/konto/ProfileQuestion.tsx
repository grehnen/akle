import { useId, useState } from "react";
import { answerProfileQuestion } from "../../accounts/accountClient";
import type { AccountDevice } from "../../accounts/signIn";
import { PROFILE_ITEMS, type ProfileVisibility } from "../../api/accountContract";
import { AppLink } from "../AppLink";
import { PRIVACY_PATH } from "../paths";
import { NOT_SAVED } from "./messages";

/**
 * Asks an account from before profiles, once, whether its friends may see what one shows. Until it
 * is answered others see only the username, so there is no hurry and no way to put it off.
 */
export function ProfileQuestion({
  device: { fetch, accountSync },
  accountId,
  onAnswered,
  onSessionOver,
}: {
  device: AccountDevice;
  accountId: string;
  onAnswered: (profile: ProfileVisibility, notice: string) => void;
  onSessionOver: () => void;
}) {
  const heading = useId();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const answer = async (show: boolean) => {
    if (busy) return;
    setFailed(false);
    setBusy(true);
    const reply = await answerProfileQuestion(fetch, accountId, show);
    setBusy(false);
    if (reply.kind === "ok") {
      onAnswered(reply.value, noticeAfter(show, reply.value));
      // The header's icon has a dot for the question since the last sync.
      void accountSync.sync("load");
    } else if (reply.kind === "signed-out") onSessionOver();
    else setFailed(true);
  };

  return (
    <section className="account-invite" aria-labelledby={heading}>
      <h3 id={heading}>Vill du visa en profil för dina vänner?</h3>
      <p>
        Den visar din svit, din statistik och hur det gick på dina senaste dagliga resor, men aldrig
        vilka kommuner du gissade på. Bara dina vänner ser det, om du inte väljer något annat.
      </p>
      <p className="account-note">
        Tills du har svarat visas bara ditt användarnamn, och du kan ändra dig när du vill under
        Inställningar. <AppLink href={PRIVACY_PATH}>Så hanteras din data</AppLink>
      </p>
      <div className="account-actions">
        <button
          type="button"
          className="account-primary"
          aria-disabled={busy}
          onClick={() => void answer(true)}
        >
          Visa för mina vänner
        </button>
        <button
          type="button"
          className="account-secondary"
          aria-disabled={busy}
          onClick={() => void answer(false)}
        >
          Visa inget
        </button>
      </div>
      {failed && (
        <p role="alert" className="account-error">
          {NOT_SAVED}
        </p>
      )}
    </section>
  );
}

/** What now applies: an answer given earlier on another device stays, and may be another. */
function noticeAfter(show: boolean, profile: ProfileVisibility): string {
  const chosen = show ? "friends" : "nobody";
  if (PROFILE_ITEMS.some((item) => profile[item] !== chosen)) {
    return "Du har redan svarat på en annan enhet. Under Inställningar ser du vem som ser vad.";
  }
  return show
    ? "Dina vänner kan nu se din profil."
    : "Bara ditt användarnamn visas på din profil. Du kan ändra dig under Inställningar.";
}
