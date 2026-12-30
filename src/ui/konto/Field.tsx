import {
  type InputHTMLAttributes,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { FieldError } from "./messages";

/** A one-field form's error, which stands until the next try or change. */
export function useFieldError(initial?: FieldError) {
  const [error, setError] = useState(initial);
  return { error, setError, clearError: () => setError(undefined) };
}

/**
 * A labelled text field that takes the focus back whenever an `error` turns up, so its message is
 * read out with it. `beside` stands next to the field, such as a button that fills it in,
 * and `labelNote` at the end of the label's line.
 */
export function Field({
  label,
  labelNote,
  hint,
  error,
  beside,
  inputRef,
  ...input
}: {
  label: string;
  labelNote?: string;
  hint?: ReactNode;
  error: FieldError | undefined;
  beside?: ReactNode;
  /** For moving the focus to the field at other times. */
  inputRef?: RefObject<HTMLInputElement | null>;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "aria-describedby" | "aria-invalid">) {
  const ownRef = useRef<HTMLInputElement>(null);
  const field = inputRef ?? ownRef;
  const id = useId();
  useEffect(() => {
    if (error) field.current?.focus();
  }, [error, field]);
  const describedBy = [labelNote && `${id}-note`, hint && `${id}-hint`, error && `${id}-error`]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="account-field">
      <div className="account-field-label">
        <label htmlFor={id}>{label}</label>
        {labelNote && (
          <span id={`${id}-note`} className="account-note">
            {labelNote}
          </span>
        )}
      </div>
      <div className="account-field-entry">
        <input
          ref={field}
          id={id}
          aria-invalid={error?.valueRefused || undefined}
          aria-describedby={describedBy || undefined}
          {...input}
        />
        {beside}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="account-note">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="account-error">
          {error.message}
        </p>
      )}
    </div>
  );
}
