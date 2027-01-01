import { type FormEvent, useRef, useState } from "react";
import { askForLoginCode } from "../../accounts/accountClient";
import { LOGIN_CODE_DIGITS, LOGIN_CODE_MINUTES } from "../../api/accountContract";
import type { Clock } from "../../engine/clock";
import type { ApiFetch, ApiReply } from "../../globalStats/apiClient";
import { useNow } from "../useNow";
import { Field, useFieldError } from "./Field";
import { CODE_GONE, codeCheckError, codeRequestError, type Failure, NOT_A_CODE } from "./messages";

/** How long to wait for a code before another can be sent. */
const RESEND_AFTER_MS = 30_000;

/** The code under way: `email` is missing once the page has been reloaded. */
export type AwaitedCode = { loginId: string; since: number; email?: string };

/** Takes the emailed code, and has a new one sent when it doesn't come or no longer works. */
export function CodeForm<Answer>({
  fetch,
  clock,
  code: { loginId, since, email },
  checkCode,
  purpose = "logga in",
  submitLabel,
  changeAddressLabel = "Byt adress",
  focusOnOpen,
  onVerified,
  onRefused,
  onResent,
  onChangeAddress,
}: {
  fetch: ApiFetch;
  clock: Clock;
  code: AwaitedCode;
  /** Gives the server the code's digits, for whatever it was asked for. */
  checkCode: (login: { loginId: string; code: string }) => Promise<ApiReply<Answer>>;
  /** What the code is for, as in _Det går inte att … just nu_. */
  purpose?: string;
  submitLabel: string;
  changeAddressLabel?: string;
  /** Within a dialog, where there is no heading of its own to take the focus. */
  focusOnOpen?: boolean;
  onVerified: (answer: Answer) => void;
  /** Takes care of a failure that isn't about the code, and says whether it did. */
  onRefused?: (failure: Failure) => boolean;
  onResent: (code: AwaitedCode) => void;
  /** Back to the address, which also gets a new code when the page no longer knows it. */
  onChangeAddress: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);
  const { error, setError, clearError } = useFieldError();
  const [gone, setGone] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const now = useNow(clock, !gone);
  // The running clock can be a moment behind a code just sent.
  const waitMs = Math.min(since + RESEND_AFTER_MS - now, RESEND_AFTER_MS);
  const canResend = gone || waitMs <= 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    clearError();
    const code = typed.replace(/\D/g, "");
    if (code.length !== LOGIN_CODE_DIGITS) {
      setError({ ...NOT_A_CODE });
      return;
    }
    setBusy(true);
    const reply = await checkCode({ loginId, code });
    setBusy(false);
    if (reply.kind === "ok") {
      onVerified(reply.value);
    } else if (!onRefused?.(reply)) {
      const failure = codeCheckError(reply, resent, purpose);
      if (failure === CODE_GONE) setGone(true);
      setError({ ...failure });
    }
  };

  const resend = async () => {
    if (email === undefined) {
      onChangeAddress();
      return;
    }
    if (busy) return;
    clearError();
    setResent(false);
    setBusy(true);
    const reply = await askForLoginCode(fetch, email);
    setBusy(false);
    if (reply.kind !== "ok") {
      setError({ ...codeRequestError(reply), valueRefused: false });
      return;
    }
    setTyped("");
    setGone(false);
    setResent(true);
    // The button just pressed gives way to the wait for the next one.
    field.current?.focus();
    onResent({ loginId: reply.value.loginId, since: clock(), email });
  };

  return (
    <form className="account-form" noValidate aria-busy={busy} onSubmit={submit}>
      <p>
        Om {email === undefined ? "adressen" : <strong>{email}</strong>} stämmer kommer koden inom
        någon minut. Titta i skräpposten också. Koden gäller i {LOGIN_CODE_MINUTES} minuter.
      </p>
      {/* Seen in the countdown, which would be read out every second. */}
      <p role="status" className="visually-hidden">
        {resent && "En ny kod är på väg. Använd den, inte den gamla."}
      </p>
      <Field
        inputRef={field}
        label="Kod"
        name="code"
        className="account-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus={focusOnOpen}
        value={typed}
        readOnly={busy}
        error={error}
        onChange={(event) => {
          setTyped(event.target.value);
          clearError();
        }}
      />
      <button type="submit" className="account-primary" aria-disabled={busy}>
        {submitLabel}
      </button>
      <div className="account-actions">
        {canResend ? (
          <button
            type="button"
            className="account-secondary"
            aria-disabled={busy}
            onClick={() => void resend()}
          >
            Skicka en ny kod
          </button>
        ) : (
          <p className="account-note account-resend-wait">
            {resent ? "Ny kod skickad. Du kan skicka en till" : "Ingen kod? Du kan skicka en ny"} om{" "}
            {Math.ceil(waitMs / 1000)}&nbsp;s.
          </p>
        )}
        <button
          type="button"
          className="account-secondary"
          aria-disabled={busy}
          onClick={() => !busy && onChangeAddress()}
        >
          {changeAddressLabel}
        </button>
      </div>
    </form>
  );
}
