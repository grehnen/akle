import { type ReactNode, useState } from "react";
import { Modal } from "../Modal";
import { useReturnFocus } from "./focus";

/** Asks once more before something is removed. */
export function ConfirmDialog({
  heading,
  confirmLabel,
  onConfirm,
  onClose,
  children,
}: {
  heading: string;
  confirmLabel: string;
  /** Does it, and then closes the dialog or gives what to say went wrong. */
  onConfirm: () => Promise<string | undefined>;
  onClose: () => void;
  /** What it means. */
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useReturnFocus();

  const confirm = async () => {
    if (busy) return;
    setError(undefined);
    setBusy(true);
    const failure = await onConfirm();
    setBusy(false);
    setError(failure);
  };

  return (
    <Modal
      label={heading}
      className="account-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" aria-disabled={busy} onClick={() => !busy && onClose()}>
            Avbryt
          </button>
          <button
            type="button"
            className="account-secondary"
            aria-disabled={busy}
            onClick={() => void confirm()}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <h2>{heading}</h2>
      {children}
      {error !== undefined && (
        <p role="alert" className="account-error">
          {error}
        </p>
      )}
    </Modal>
  );
}
