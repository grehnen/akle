import { type FormEvent, useEffect, useRef, useState } from "react";
import { changeUsername } from "../../accounts/accountClient";
import { keepSignedInAccount, readSignedInAccount } from "../../accounts/signedInAccount";
import type { AccountDevice } from "../../accounts/signIn";
import { useFieldError } from "./Field";
import { checkUsername, usernameError } from "./messages";
import { Setting } from "./Setting";
import { UsernameField } from "./UsernameField";

/** Changing the username, which stands at the top of the page. */
export function UsernameSection({
  device: { fetch, storage },
  accountId,
  username,
  onChanged,
  onSessionOver,
}: {
  device: AccountDevice;
  accountId: string;
  username: string;
  onChanged: (username: string) => void;
  onSessionOver: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(username);
  const [busy, setBusy] = useState(false);
  const { error, setError, clearError } = useFieldError();
  const form = useRef<HTMLFormElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  /** Whether the form has just opened or closed, which moves the focus with it. */
  const toggled = useRef(false);
  useEffect(() => {
    if (!toggled.current) return;
    toggled.current = false;
    (editing ? form.current?.querySelector("input") : openButton.current)?.focus();
  }, [editing]);

  const toggle = (open: boolean) => {
    toggled.current = true;
    setDraft(username);
    clearError();
    setEditing(open);
  };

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
    const reply = await changeUsername(fetch, accountId, checked.username);
    setBusy(false);
    if (reply.kind === "signed-out") {
      onSessionOver();
    } else if (reply.kind !== "ok") {
      setError(usernameError(reply));
    } else {
      // The device shows the name too, and would otherwise learn it only at its next sync.
      const onDevice = readSignedInAccount(storage);
      if (onDevice?.id === accountId) {
        keepSignedInAccount(storage, { ...onDevice, username: reply.value.username });
      }
      toggle(false);
      onChanged(reply.value.username);
    }
  };

  return (
    <Setting
      id="account-username"
      name="Användarnamn"
      note="Syns för alla, på topplistorna och på din profil"
      button={
        !editing && (
          <button
            ref={openButton}
            type="button"
            className="account-secondary"
            aria-label="Ändra användarnamn"
            onClick={() => toggle(true)}
          >
            Ändra
          </button>
        )
      }
    >
      {editing && (
        <form
          ref={form}
          className="account-form"
          noValidate
          aria-busy={busy}
          onSubmit={(event) => void submit(event)}
        >
          <UsernameField
            label="Nytt användarnamn"
            value={draft}
            error={error}
            busy={busy}
            onChange={(value) => {
              setDraft(value);
              clearError();
            }}
          />
          <p className="account-note">
            Gamla länkar till din profil slutar fungera när du byter namn.
          </p>
          <div className="account-actions">
            <button type="submit" className="account-primary" aria-disabled={busy}>
              Spara
            </button>
            <button
              type="button"
              className="account-secondary"
              aria-disabled={busy}
              onClick={() => !busy && toggle(false)}
            >
              Avbryt
            </button>
          </div>
        </form>
      )}
    </Setting>
  );
}
