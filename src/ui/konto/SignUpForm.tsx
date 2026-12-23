import { type FormEvent, useState } from "react";
import { signUp } from "../../accounts/accountClient";
import type { AccountName } from "../../api/accountContract";
import { randomNickname } from "../../engine/randomNickname";
import type { ApiFetch } from "../../globalStats/apiClient";
import { AppLink } from "../AppLink";
import { PRIVACY_PATH } from "../paths";
import { LAST_CHANGED } from "../privacyNoticeDate";
import { useFieldError } from "./Field";
import { LoginCookieNote } from "./LoginCookieNote";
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
    const reply = await signUp(fetch, { loginId, username, noticeDate: LAST_CHANGED.date });
    setBusy(false);
    if (reply.kind === "ok") onCreated(reply.value);
    else if (reply.kind === "refused" && reply.status === 410) onTooLate();
    else setError(usernameError(reply));
  };

  return (
    <form className="account-form" noValidate aria-busy={busy} onSubmit={submit}>
      <p>Det finns inget konto med adressen än. Välj ett användarnamn för att skapa ett.</p>
      <UsernameField
        value={draft}
        error={error}
        busy={busy}
        onChange={(value) => {
          setDraft(value);
          clearError();
        }}
      />
      <p>
        När du skapar kontot går du också med i Åkles globala statistik och topplistor. Dina
        resultat, även de du redan har spelat klart på den här enheten, skickas till Åkles server,
        och ditt användarnamn syns på topplistorna för alla som spelar. Du kan radera kontot när du
        vill. <AppLink href={PRIVACY_PATH}>Så hanteras din data</AppLink>
      </p>
      <LoginCookieNote />
      <p>Du behöver vara minst 13 år.</p>
      <div className="account-actions">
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
      </div>
    </form>
  );
}
