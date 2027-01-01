import { ConfirmDialog } from "./ConfirmDialog";

/** What is asked once more before it is done: ending a friendship, or answering or taking back. */
export type FriendQuestionKind = "remove" | "decline" | "take-back";

const QUESTIONS: Record<FriendQuestionKind, (username: string) => string> = {
  remove: (username) => `Ta bort ${username} som vän?`,
  decline: (username) => `Neka förfrågan från ${username}?`,
  "take-back": (username) => `Ta bort förfrågan till ${username}?`,
};
const CONFIRM: Record<FriendQuestionKind, string> = {
  remove: "Ta bort vän",
  decline: "Neka",
  "take-back": "Ta bort",
};
const DONE: Record<FriendQuestionKind, (username: string) => string> = {
  remove: (username) => `${username} är inte längre din vän.`,
  decline: (username) => `Förfrågan från ${username} är nekad.`,
  "take-back": (username) => `Förfrågan till ${username} är borttagen.`,
};

/** What to say once it is done. */
export const friendQuestionDone = (kind: FriendQuestionKind, username: string): string =>
  DONE[kind](username);

/** Asks once more, and says what it means. */
export function FriendQuestion({
  kind,
  username,
  linkIsOpen,
  onConfirm,
  onClose,
}: {
  kind: FriendQuestionKind;
  username: string;
  /** Whether the player has an open invite link, which ending and declining close. */
  linkIsOpen: boolean;
  /** As `ConfirmDialog` has it. */
  onConfirm: () => Promise<string | undefined>;
  onClose: () => void;
}) {
  return (
    <ConfirmDialog
      heading={QUESTIONS[kind](username)}
      confirmLabel={CONFIRM[kind]}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      {kind === "take-back" ? (
        <p>Du kan skicka en ny förfrågan senare.</p>
      ) : (
        <>
          <p>
            {kind === "remove"
              ? `Ni syns inte längre under Vänner på varandras topplistor, och ser inte det som bara är för vänner på varandras profiler. ${username} får inget meddelande.`
              : `${username} får inte veta att du har sagt nej, och kan inte fråga dig igen. Du kan själv skicka en förfrågan senare.`}
          </p>
          {linkIsOpen && (
            <p>Din vänlänk stängs, så att den inte kan användas för att bli din vän ändå.</p>
          )}
        </>
      )}
    </ConfirmDialog>
  );
}
