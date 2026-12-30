import { type ReactNode, useId } from "react";

/** A way on in a box of its own, with what it means below its button. */
export function Choice({
  name,
  primary = false,
  busy,
  onChoose,
  children,
}: {
  name: string;
  primary?: boolean;
  busy: boolean;
  onChoose: () => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="account-choice">
      <button
        type="button"
        className={primary ? "account-primary" : "account-secondary"}
        aria-describedby={id}
        aria-disabled={busy}
        onClick={onChoose}
      >
        {name}
      </button>
      <p id={id} className="account-note">
        {children}
      </p>
    </div>
  );
}
