import { type FormEvent, useState } from "react";
import { signUp } from "../../accounts/accountClient";
import type { AccountName } from "../../api/accountContract";
import { randomNickname } from "../../engine/randomNickname";
import type { ApiFetch } from "../../globalStats/apiClient";
import { AppLink } from "../AppLink";
import { PRIVACY_PATH } from "../paths";
import { LAST_CHANGED } from "../privacyNoticeDate";
import { useFieldError } from "./Field";
import { checkUsername, usernameError } from "./messages";
import { UsernameField } from "./UsernameField";

/** The last step for an address without an account: a username, and what creating one means. */
export function SignUpForm({
  fetch,
  loginId,
  suggestedUsername,
  onCreated,
  onTooLate,
  onCancel,
}: {
  fetch: ApiFetch;
  loginId: string;
  suggestedUsername: string | null;
  onCreated: (account: AccountName) => void;
  /** The code was given too long ago, or has already made an account: a new one is needed. */
  onTooLate: () => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(() => suggestedUsername ?? randomNickname());
  const [busy, setBusy] = useState(false);
  const { error, setError, clearError } = useFieldError();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    clearError();
    const checked = checkUsername(draft);
    if ("error" in checked) {
      setError(checked.error);
      return;
    }
    setBusy(true);
    const { username } = checked;
    const reply = await signUp(fetch, {
      loginId,
      username,
      noticeDate: LAST_CHANGED.date,
      // By the text above the button.
      toldAboutProfile: true,
    });
    setBusy(false);
    if (reply.kind === "ok") onCreated(reply.value);
    else if (reply.kind === "refused" && reply.status === 410) onTooLate();
    else setError(usernameError(reply));
  };

  return (
    <>
      <p className="account-lead">Det finns inget konto med adressen än.</p>
      <div className="account-ways-on">
        <form className="account-form" noValidate aria-busy={busy} onSubmit={submit}>
          <UsernameField
            labelNote="Kan ändras senare"
            value={draft}
            error={error}
            busy={busy}
            onChange={(value) => {
              setDraft(value);
              clearError();
            }}
          />
          {/* What the button consents to, so it stands before it and in full. */}
          <p className="account-note">
            Du går med i global statistik och topplistor, där alla ser ditt användarnamn. Dina
            resultat skickas till Åkles server, även de som redan finns på enheten.
          </p>
          <p className="account-note">
            På din profil ser dina vänner din statistik och hur det gick på dina senaste dagliga
            resor. Du kan ändra det under Inställningar, och radera kontot när du vill. Du behöver
            vara minst 13 år. <AppLink href={PRIVACY_PATH}>Så hanteras din data</AppLink>
          </p>
          <button type="submit" className="account-primary" aria-disabled={busy}>
            Skapa konto och gå med
          </button>
          <button
            type="button"
            className="account-secondary"
            aria-disabled={busy}
            onClick={() => !busy && onCancel()}
          >
            Avbryt
          </button>
        </form>
      </div>
    </>
  );
}
