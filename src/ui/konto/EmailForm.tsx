import { type FormEvent, type ReactNode, useState } from "react";
import { askForLoginCode } from "../../accounts/accountClient";
import type { ApiFetch } from "../../globalStats/apiClient";
import { Field, useFieldError } from "./Field";
import { codeRequestError, type FieldError, NO_ADDRESS } from "./messages";

/** A code that was sent: what the server knows the login by, and the address it went to. */
export type SentCode = { loginId: string; email: string };

/** Asks for the address to send a login code to, and has it sent. */
export function EmailForm({
  fetch,
  onSent,
  initialError,
  focusOnOpen,
  children,
}: {
  fetch: ApiFetch;
  onSent: (sent: SentCode) => void;
  initialError?: FieldError;
  /** Within a dialog, where there is no heading of its own to take the focus. */
  focusOnOpen?: boolean;
  /** What to know before asking for a code, below the button. */
  children?: ReactNode;
}) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const { error, setError, clearError } = useFieldError(initialError);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (busy) return;
    clearError();
    if (address === "") {
      setError({ ...NO_ADDRESS });
      return;
    }
    setBusy(true);
    const reply = await askForLoginCode(fetch, address);
    setBusy(false);
    if (reply.kind === "ok") onSent({ loginId: reply.value.loginId, email: address });
    else setError({ ...codeRequestError(reply) });
  };

  return (
    // The page has its own messages, in Swedish whatever the browser's language.
    <form className="account-form" noValidate aria-busy={busy} onSubmit={submit}>
      <Field
        label="Mejladress"
        type="email"
        name="email"
        autoComplete="email"
        autoFocus={focusOnOpen}
        value={email}
        readOnly={busy}
        error={error}
        onChange={(event) => {
          setEmail(event.target.value);
          clearError();
        }}
      />
      <button type="submit" className="account-primary" aria-disabled={busy}>
        Skicka kod
      </button>
      {import.meta.env.AKLE_PREVIEW_BUILD === true && (
        <p className="account-note">Förhandsversion: inga mejl skickas.</p>
      )}
      {children}
    </form>
  );
}
