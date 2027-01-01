import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { acceptInvite, loadInvite } from "../../accounts/accountClient";
import type { AccountName } from "../../api/accountContract";
import type { ApiFetch } from "../../globalStats/apiClient";
import { useFocusNext } from "./focus";
import { friendshipError } from "./messages";

type Invite =
  | { kind: "loading" }
  | { kind: "unavailable" }
  /** Closed, run out, or never a link at all. */
  | { kind: "gone" }
  | { kind: "own" }
  | { kind: "open"; username: string };

/**
 * An invite link someone else made, for the player to answer. Opening it never makes anyone
 * friends: only _Bli vänner_ does, and only a signed-in player has that.
 */
export function InviteView({
  fetch,
  token,
  account,
  onAccepted,
  onPutAway,
  onSessionOver,
}: {
  fetch: ApiFetch;
  token: string;
  /** Who would accept; none while signed out, when it only says who asks. */
  account: AccountName | undefined;
  onAccepted: (username: string) => void;
  /** The player doesn't want to see it any more: `answerable` if it could still be accepted. */
  onPutAway: (answerable: boolean) => void;
  onSessionOver: () => void;
}) {
  const [invite, setInvite] = useState<Invite>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const section = useRef<HTMLElement>(null);
  /** For when the button just pressed gives way to something else. */
  const focusSection = useFocusNext(section);
  const ownName = account?.username;

  const load = useCallback(async (): Promise<Invite> => {
    const reply = await loadInvite(fetch, token);
    if (reply.kind === "ok") {
      const { username } = reply.value;
      return username === ownName ? { kind: "own" } : { kind: "open", username };
    }
    return { kind: reply.kind === "refused" ? "gone" : "unavailable" };
  }, [fetch, token, ownName]);

  useEffect(() => {
    let left = false;
    void load().then((found) => !left && setInvite(found));
    return () => {
      left = true;
    };
  }, [load]);

  const tryAgain = async () => {
    if (busy) return;
    setBusy(true);
    const found = await load();
    setBusy(false);
    if (found.kind !== "unavailable") focusSection();
    setInvite(found);
  };

  const accept = async () => {
    if (busy || !account) return;
    setError(undefined);
    setBusy(true);
    const reply = await acceptInvite(fetch, account.id, token);
    setBusy(false);
    if (reply.kind === "ok") onAccepted(reply.value.username);
    else if (reply.kind === "signed-out") onSessionOver();
    else if (reply.kind === "refused" && (reply.status === 404 || reply.status === 400)) {
      setInvite({ kind: reply.status === 404 ? "gone" : "own" });
      focusSection();
    } else setError(friendshipError(reply));
  };

  const button = (label: string, onClick: () => void, className = "account-secondary") => (
    <button
      type="button"
      className={className}
      aria-disabled={busy}
      onClick={() => !busy && onClick()}
    >
      {label}
    </button>
  );
  const putAway = (label: string, answerable: boolean) =>
    button(label, () => onPutAway(answerable));

  function content(): ReactNode {
    switch (invite.kind) {
      case "loading":
        return <p role="status">Hämtar vänlänken…</p>;
      case "unavailable":
        return (
          <>
            <p role="alert">Vänlänken kan inte visas just nu.</p>
            <div className="account-actions">
              {button("Försök igen", () => void tryAgain())}
              {account && putAway("Inte nu", true)}
            </div>
          </>
        );
      case "gone":
        return (
          <>
            <p role="alert">Vänlänken gäller inte längre. Be om en ny.</p>
            {putAway("Stäng", false)}
          </>
        );
      case "own":
        return (
          <>
            <p>Det här är din egen vänlänk. Skicka den till någon du vill bli vän med.</p>
            {putAway("Stäng", false)}
          </>
        );
      case "open":
        return (
          <>
            <p>
              <strong>{invite.username}</strong>{" "}
              {account
                ? "vill bli vän med dig. Som vänner syns ni under Vänner på varandras topplistor, och ser det ni visar för vänner på varandras profiler."
                : "vill bli vän med dig på Åkle. Logga in eller skapa ett konto här nedanför, så kan du svara."}
            </p>
            {account && (
              <div className="account-actions">
                {button("Bli vänner", () => void accept(), "account-primary")}
                {putAway("Inte nu", true)}
              </div>
            )}
          </>
        );
    }
  }

  return (
    <section ref={section} className="account-invite" aria-label="Vänlänk" tabIndex={-1}>
      {content()}
      {error !== undefined && (
        <p role="alert" className="account-error">
          {error}
        </p>
      )}
    </section>
  );
}
