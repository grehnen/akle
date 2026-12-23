import { NICKNAME_MAX_CODE_UNITS } from "../../engine/nickname";
import { randomNickname } from "../../engine/randomNickname";
import { Field } from "./Field";
import type { FieldError } from "./messages";

/** The username as typed so far, with _Slumpa_ to suggest another. */
export function UsernameField({
  value,
  error,
  busy,
  onChange,
}: {
  value: string;
  error: FieldError | undefined;
  busy: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Field
      label="Användarnamn"
      hint="Ditt användarnamn syns på topplistorna."
      name="username"
      autoComplete="off"
      spellCheck={false}
      maxLength={NICKNAME_MAX_CODE_UNITS}
      value={value}
      readOnly={busy}
      error={error}
      onChange={(event) => onChange(event.target.value)}
      beside={
        <button
          type="button"
          className="account-secondary"
          aria-label="Slumpa"
          aria-disabled={busy}
          onClick={() => !busy && onChange(randomNickname())}
        >
          <span aria-hidden="true">🎲</span> Slumpa
        </button>
      }
    />
  );
}
