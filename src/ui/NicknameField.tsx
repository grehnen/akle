import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import {
  type CleanedNickname,
  cleanNickname,
  NICKNAME_MAX_CODE_UNITS,
  NICKNAME_MAX_GRAPHEMES,
  NICKNAME_MIN_GRAPHEMES,
} from "../engine/nickname";
import { randomNickname } from "../engine/randomNickname";
import type { ApiReply } from "../globalStats/apiClient";
import { AppLink } from "./AppLink";
import { boardName } from "./boardName";
import { ACCOUNT_PATH } from "./SignedOutNote";

/** What the line and its form do with a Smeknamn. */
type NicknameActions = {
  /** Saves a cleaned name, answering with the name as saved. */
  onSave: (nickname: string) => Promise<ApiReply<string>>;
  onClear: () => Promise<ApiReply<void>>;
  /** Runs once a save or clear is answered, so the board loads again with the new name. */
  onChanged: () => void;
  /** A fresh suggestion for the field; never stored, sent only once saved. */
  suggest?: () => string;
};

type NicknameFieldProps = NicknameActions & {
  /** The Smeknamn as the server holds it, from the board reply; null without one. */
  nickname: string | null;
};

/**
 * Below a Topplista: who the player shows as, _Anonym_ or their Smeknamn, and a button opening
 * the form to choose, change or clear it. Choosing one is its own consent, apart from joining.
 */
export function NicknameField({
  nickname,
  onSave,
  onClear,
  onChanged,
  suggest = randomNickname,
}: NicknameFieldProps) {
  const [editing, setEditing] = useState(false);
  const lineButton = useRef<HTMLButtonElement>(null);
  /** Set as the form closes, after Spara, Rensa or Avbryt, so the line's button takes focus. */
  const closed = useRef(false);
  useEffect(() => {
    if (!editing && closed.current) lineButton.current?.focus();
    closed.current = false;
  }, [editing]);
  const closeForm = () => {
    closed.current = true;
    setEditing(false);
  };

  if (editing) {
    return (
      <NicknameForm
        saved={nickname}
        suggest={suggest}
        onSave={onSave}
        onClear={onClear}
        onChanged={() => {
          closeForm();
          onChanged();
        }}
        onCancel={closeForm}
      />
    );
  }
  return (
    <p className="leaderboard-nickname">
      Du syns som <strong className="leaderboard-nickname-name">{boardName(nickname)}</strong>.{" "}
      <button
        ref={lineButton}
        type="button"
        className="leaderboard-nickname-open"
        onClick={() => setEditing(true)}
      >
        {nickname === null ? "Välj smeknamn" : "Ändra smeknamn"}
      </button>
      {nickname === null && " för att synas med namn."}
    </p>
  );
}

/** In place of `NicknameField` for an account, whose username is its name on every board. */
export function UsernameLine({ username }: { username: string | null }) {
  return (
    <p className="leaderboard-nickname">
      Du syns som <strong className="leaderboard-nickname-name">{boardName(username)}</strong>.{" "}
      <AppLink href={ACCOUNT_PATH}>Ändra på kontosidan</AppLink>
    </p>
  );
}

type NicknameFormProps = Required<NicknameActions> & {
  saved: string | null;
  onCancel: () => void;
};

/**
 * The form to choose a Smeknamn: pre-filled with the saved name, or a fresh suggestion without
 * one, which _Slumpa_ re-rolls. Nothing is sent until _Spara_ (or _Rensa_), and a name against
 * the rules is refused here, before it's sent.
 */
export function NicknameForm({
  saved,
  suggest,
  onSave,
  onClear,
  onChanged,
  onCancel,
}: NicknameFormProps) {
  const [draft, setDraft] = useState(() => saved ?? suggest());
  /** What went wrong, and whether it's the name itself, which marks the field invalid. */
  const [error, setError] = useState<{ message: string; nameRefused: boolean }>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => input.current?.focus(), []);
  // Back to the field once something went wrong, its message read out with it.
  useEffect(() => {
    if (error) input.current?.focus();
  }, [error]);

  const handleReply = (reply: ApiReply<unknown>, failure: NonNullable<typeof error>) => {
    if (reply.kind === "ok") {
      onChanged();
      return;
    }
    setBusy(false);
    setError(failure);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = cleanNickname(draft);
    if (cleaned.kind === "invalid") {
      setError({ message: ruleMessage(cleaned), nameRefused: true });
      return;
    }
    setBusy(true);
    setError(undefined);
    const reply = await onSave(cleaned.nickname);
    const nameFault = reply.kind === "refused" ? NAME_FAULTS[reply.status] : undefined;
    handleReply(
      reply,
      nameFault === undefined
        ? { message: "Smeknamnet kunde inte sparas just nu. Försök igen.", nameRefused: false }
        : { message: nameFault, nameRefused: true },
    );
  };

  const clear = async () => {
    setBusy(true);
    setError(undefined);
    handleReply(await onClear(), {
      message: "Smeknamnet kunde inte rensas just nu. Försök igen.",
      nameRefused: false,
    });
  };

  return (
    <form className="leaderboard-nickname-form" onSubmit={save} aria-busy={busy}>
      <label htmlFor={`${id}-input`}>Smeknamn</label>
      <div className="leaderboard-nickname-entry">
        <input
          ref={input}
          id={`${id}-input`}
          name="nickname"
          value={draft}
          maxLength={NICKNAME_MAX_CODE_UNITS}
          autoComplete="off"
          spellCheck={false}
          readOnly={busy}
          aria-invalid={error?.nameRefused || undefined}
          aria-describedby={`${id}-consent${error ? ` ${id}-error` : ""}`}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(undefined);
          }}
        />
        <button
          type="button"
          className="leaderboard-nickname-secondary"
          aria-label="Slumpa"
          disabled={busy}
          onClick={() => {
            setDraft(suggest());
            setError(undefined);
          }}
        >
          <span aria-hidden="true">🎲</span> Slumpa
        </button>
      </div>
      <p id={`${id}-consent`} className="leaderboard-note">
        Smeknamnet syns vid alla dina resultat på topplistorna, för alla som har gått med.
      </p>
      {error && (
        <p id={`${id}-error`} role="alert" className="leaderboard-nickname-error">
          {error.message}
        </p>
      )}
      <div className="leaderboard-nickname-actions">
        <button type="submit" disabled={busy}>
          Spara
        </button>
        <button
          type="button"
          className="leaderboard-nickname-secondary"
          disabled={busy}
          onClick={onCancel}
        >
          Avbryt
        </button>
        {saved !== null && (
          <button
            type="button"
            className="leaderboard-nickname-secondary"
            disabled={busy}
            onClick={clear}
          >
            Rensa
          </button>
        )}
      </div>
    </form>
  );
}

/** Why the server refused the name itself, by status. */
const NAME_FAULTS: Partial<Record<number, string>> = {
  409: "Namnet är upptaget. Välj ett annat.",
  422: "Det smeknamnet går inte att använda. Välj ett annat.",
};

function ruleMessage(cleaned: Extract<CleanedNickname, { kind: "invalid" }>): string {
  switch (cleaned.reason) {
    case "too-short":
      return `Smeknamnet behöver minst ${NICKNAME_MIN_GRAPHEMES} tecken.`;
    case "too-long":
      return `Smeknamnet får vara högst ${NICKNAME_MAX_GRAPHEMES} tecken.`;
    case "disallowed-character":
      return `Smeknamnet får inte innehålla ”${cleaned.character}”.`;
  }
}
