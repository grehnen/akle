import { type FormEvent, type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import {
  acceptFriendRequest,
  askToBeFriends,
  closeInvite,
  createInvite,
  dropFriendRequest,
  loadFriends,
  removeFriend,
} from "../../accounts/accountClient";
import { INVITE_PARAMETER } from "../../accounts/pendingInvite";
import type { AccountDevice } from "../../accounts/signIn";
import {
  type AccountName,
  type FriendRequestResponse,
  type FriendsResponse,
  INVITE_DAYS,
} from "../../api/accountContract";
import { NICKNAME_MAX_CODE_UNITS } from "../../engine/nickname";
import type { ApiReply } from "../../globalStats/apiClient";
import { CopyLinkButton } from "../CopyLinkButton";
import { AppLink } from "../AppLink";
import { ACCOUNT_PATH, profilePath } from "../paths";
import { ConfirmDialog } from "./ConfirmDialog";
import { Field, useFieldError } from "./Field";
import { dateAndTime } from "./dateAndTime";
import { useFocusNext } from "./focus";
import { checkUsername, friendRequestError, friendshipError } from "./messages";
import { SettingGroup } from "./Setting";

/** The link to send, to this deployment: another one knows nothing of the invite. */
const inviteUrl = (token: string): string =>
  `${window.location.origin}${ACCOUNT_PATH}?${INVITE_PARAMETER}=${token}`;

const TRY_AGAIN = "Det gick inte just nu. Försök igen.";

/** What is asked once more before it is done, and to whom. */
type Question = { kind: "remove" | "decline" | "take-back"; player: AccountName };

/** Where in the section something was just said: beside what the player did. */
type News = { at: "top" | "form" | "link"; text: string };

/**
 * _Vänner_: requests to answer, the friends, asking someone by username, and the own invite link.
 * A request the other player declined comes from the server as waiting, and is shown as that.
 */
export function FriendsSection({
  device,
  accountId,
  onSessionOver,
}: {
  device: AccountDevice;
  accountId: string;
  onSessionOver: () => void;
}) {
  const { fetch, accountSync } = device;
  const [lists, setLists] = useState<FriendsResponse>();
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [news, setNews] = useState<News>();
  const [error, setError] = useState<News>();
  const [question, setQuestion] = useState<Question>();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useFocusNext(heading);
  const linkHeading = useRef<HTMLHeadingElement>(null);
  const focusLinkHeading = useFocusNext(linkHeading);
  /** Below the link's buttons, where the link to copy by hand has room. */
  const [copyFallback, setCopyFallback] = useState<HTMLElement | null>(null);
  /** Counts the loads, as only the latest one's answer is right. */
  const loads = useRef(0);

  const load = () => {
    const thisLoad = ++loads.current;
    return loadFriends(fetch, accountId).then((reply) => {
      if (thisLoad === loads.current) show(reply);
    });
  };

  const show = (reply: ApiReply<FriendsResponse>) => {
    if (reply.kind === "signed-out") {
      onSessionOver();
      return;
    }
    setUnavailable(reply.kind !== "ok");
    if (reply.kind !== "ok") return;
    const { friends, incoming, outgoing, invite } = reply.value;
    setLists({
      friends: byName(friends),
      incoming: byName(incoming),
      outgoing: byName(outgoing),
      invite,
    });
    // The dot on the header's icon counts what waited at the last sync.
    if (incoming.length !== accountSync.friendRequests()) void accountSync.sync("load");
  };

  const loadFirst = useEffectEvent(() => void load());
  useEffect(() => {
    loadFirst();
    return () => {
      loads.current += 1;
    };
  }, []);

  /** Runs one action at a time, and shows the lists as they are after it. */
  const act = async <T,>(action: () => Promise<ApiReply<T>>): Promise<ApiReply<T> | undefined> => {
    if (busy) return undefined;
    setNews(undefined);
    setError(undefined);
    setBusy(true);
    const reply = await action();
    if (reply.kind === "signed-out") onSessionOver();
    else if (reply.kind === "ok" || reply.kind === "refused") await load();
    setBusy(false);
    return reply;
  };

  const accept = async ({ id, username }: AccountName) => {
    const reply = await act(() => acceptFriendRequest(fetch, accountId, id));
    if (!reply || reply.kind === "signed-out") return;
    if (reply.kind === "ok") setNews({ at: "top", text: `Du och ${username} är vänner.` });
    else if (reply.kind === "refused" && reply.status === 404) {
      setError({ at: "top", text: `Förfrågan från ${username} finns inte längre.` });
    } else {
      setError({ at: "top", text: friendshipError(reply) });
      return;
    }
    focusHeading();
  };

  const carryOut = async ({ kind, player: { id, username } }: Question) => {
    const reply = await act(() =>
      kind === "remove"
        ? removeFriend(fetch, accountId, id)
        : dropFriendRequest(fetch, accountId, id),
    );
    if (!reply || reply.kind === "signed-out") return undefined;
    if (reply.kind !== "ok") return TRY_AGAIN;
    setQuestion(undefined);
    setNews({ at: "top", text: DONE[kind](username) });
    focusHeading();
    return undefined;
  };

  const changeLink = async (change: () => Promise<ApiReply<unknown>>, done: string) => {
    const reply = await act(change);
    if (!reply || reply.kind === "signed-out") return;
    if (reply.kind !== "ok") {
      setError({ at: "link", text: TRY_AGAIN });
      return;
    }
    setNews({ at: "link", text: done });
    // The button just pressed has given way to others.
    focusLinkHeading();
  };

  const said = (at: News["at"]) => (
    <>
      <p role="status" className="account-notice">
        {news?.at === at && news.text}
      </p>
      {error?.at === at && (
        <p role="alert" className="account-error">
          {error.text}
        </p>
      )}
    </>
  );

  const ask = (kind: Question["kind"], player: AccountName, label: string, ariaLabel: string) => (
    <button
      type="button"
      className="account-secondary"
      aria-label={ariaLabel}
      aria-disabled={busy}
      onClick={() => !busy && setQuestion({ kind, player })}
    >
      {label}
    </button>
  );

  function content({ friends, incoming, outgoing, invite }: FriendsResponse) {
    return (
      <>
        {incoming.length > 0 && (
          <PlayerList heading="Vänförfrågningar" players={incoming}>
            {(player) => (
              <>
                <button
                  type="button"
                  className="account-primary"
                  aria-label={`Bli vänner med ${player.username}`}
                  aria-disabled={busy}
                  onClick={() => void accept(player)}
                >
                  Bli vänner
                </button>
                {ask("decline", player, "Neka", `Neka förfrågan från ${player.username}`)}
              </>
            )}
          </PlayerList>
        )}
        {friends.length > 0 ? (
          <PlayerList heading="Dina vänner" players={friends} linked>
            {(player) => ask("remove", player, "Ta bort", `Ta bort ${player.username}`)}
          </PlayerList>
        ) : (
          <SettingGroup heading="Dina vänner" headingLevel="h4">
            <div className="account-setting">
              <p>Du har inga vänner här än.</p>
            </div>
          </SettingGroup>
        )}
        <SettingGroup heading="Lägg till en vän" headingLevel="h4">
          <div className="account-setting">
            <RequestForm
              busy={busy}
              onAsk={(username) => act(() => askToBeFriends(fetch, accountId, username))}
              onAsked={(text) => setNews({ at: "form", text })}
            />
            {said("form")}
          </div>
        </SettingGroup>
        {outgoing.length > 0 && (
          <PlayerList heading="Skickade vänförfrågningar" players={outgoing}>
            {(player) =>
              ask("take-back", player, "Ta bort", `Ta bort förfrågan till ${player.username}`)
            }
          </PlayerList>
        )}
        <SettingGroup heading="Vänlänk" headingLevel="h4" headingRef={linkHeading}>
          <div className="account-setting">
            {said("link")}
            {invite ? (
              <>
                <p>
                  Skicka länken till dem du vill bli vän med. Den gäller till{" "}
                  {dateAndTime.format(invite.expiresAt)}. Alla som har den kan bli din vän.
                </p>
                <div className="account-actions">
                  <CopyLinkButton url={inviteUrl(invite.token)} fallbackTarget={copyFallback} />
                  <button
                    type="button"
                    className="account-secondary"
                    aria-disabled={busy}
                    onClick={() =>
                      void changeLink(() => closeInvite(fetch, accountId), "Länken är stängd.")
                    }
                  >
                    Stäng länken
                  </button>
                </div>
                <div ref={setCopyFallback} className="account-copy-fallback" />
              </>
            ) : (
              <>
                <p>
                  Den som öppnar länken och tackar ja blir din vän direkt. Den gäller i{" "}
                  {INVITE_DAYS} dagar.
                </p>
                <button
                  type="button"
                  className="account-secondary"
                  aria-disabled={busy}
                  onClick={() =>
                    void changeLink(
                      () => createInvite(fetch, accountId),
                      "Länken är klar att skicka.",
                    )
                  }
                >
                  Skapa vänlänk
                </button>
              </>
            )}
          </div>
        </SettingGroup>
      </>
    );
  }

  return (
    <section className="account-section" aria-labelledby="account-friends">
      {/* The tab shows it; it is still where the focus goes. */}
      <h3 id="account-friends" className="visually-hidden" ref={heading} tabIndex={-1}>
        Vänner
      </h3>
      {said("top")}
      {unavailable ? (
        <>
          <p>Vännerna kan inte visas just nu.</p>
          <button
            type="button"
            className="account-secondary"
            aria-disabled={busy}
            onClick={async () => {
              if (busy) return;
              setBusy(true);
              await load();
              setBusy(false);
              focusHeading();
            }}
          >
            Försök igen
          </button>
        </>
      ) : lists ? (
        content(lists)
      ) : (
        <p role="status">Laddar…</p>
      )}
      {question && (
        <ConfirmDialog
          heading={QUESTIONS[question.kind](question.player.username)}
          confirmLabel={CONFIRM[question.kind]}
          onConfirm={() => carryOut(question)}
          onClose={() => setQuestion(undefined)}
        >
          <Consequences question={question} linkIsOpen={lists?.invite != null} />
        </ConfirmDialog>
      )}
    </section>
  );
}

const QUESTIONS: Record<Question["kind"], (username: string) => string> = {
  remove: (username) => `Ta bort ${username} som vän?`,
  decline: (username) => `Neka förfrågan från ${username}?`,
  "take-back": (username) => `Ta bort förfrågan till ${username}?`,
};
const CONFIRM: Record<Question["kind"], string> = {
  remove: "Ta bort vän",
  decline: "Neka",
  "take-back": "Ta bort",
};
const DONE: Record<Question["kind"], (username: string) => string> = {
  remove: (username) => `${username} är inte längre din vän.`,
  decline: (username) => `Förfrågan från ${username} är nekad.`,
  "take-back": (username) => `Förfrågan till ${username} är borttagen.`,
};

function Consequences({ question, linkIsOpen }: { question: Question; linkIsOpen: boolean }) {
  const { username } = question.player;
  if (question.kind === "take-back") {
    return <p>Du kan skicka en ny förfrågan senare.</p>;
  }
  return (
    <>
      <p>
        {question.kind === "remove"
          ? `Ni syns inte längre under Vänner på varandras topplistor, och ser inte det som bara är för vänner på varandras profiler. ${username} får inget meddelande.`
          : `${username} får inte veta att du har sagt nej, och kan inte fråga dig igen. Du kan själv skicka en förfrågan senare.`}
      </p>
      {linkIsOpen && (
        <p>Din vänlänk stängs, så att den inte kan användas för att bli din vän ändå.</p>
      )}
    </>
  );
}

function PlayerList<T extends AccountName>({
  heading,
  players,
  linked = false,
  children,
}: {
  heading: string;
  players: T[];
  /** Whether each name leads to the player's profile. */
  linked?: boolean;
  /** What can be done with each. */
  children: (player: T) => ReactNode;
}) {
  return (
    <SettingGroup heading={heading} headingLevel="h4">
      <ul className="account-list" aria-label={heading}>
        {players.map((player) => (
          <li key={player.id}>
            <p>
              {linked ? (
                <AppLink className="account-link" href={profilePath(player.username)}>
                  {player.username}
                </AppLink>
              ) : (
                player.username
              )}
            </p>
            <div className="account-actions">{children(player)}</div>
          </li>
        ))}
      </ul>
    </SettingGroup>
  );
}

/** Asks someone by their exact username. */
function RequestForm({
  busy,
  onAsk,
  onAsked,
}: {
  busy: boolean;
  onAsk: (username: string) => Promise<ApiReply<FriendRequestResponse> | undefined>;
  onAsked: (news: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const { error, setError, clearError } = useFieldError();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    clearError();
    const checked = checkUsername(draft);
    if ("error" in checked) {
      setError(checked.error);
      return;
    }
    const { username } = checked;
    const reply = await onAsk(username);
    if (!reply || reply.kind === "signed-out") return;
    if (reply.kind !== "ok") {
      setError(friendRequestError(reply));
      return;
    }
    setDraft("");
    onAsked(
      reply.value.status === "friends"
        ? `Du och ${username} är vänner.`
        : `Förfrågan till ${username} är skickad.`,
    );
  };

  return (
    <form className="account-form" noValidate aria-busy={busy} onSubmit={submit}>
      <Field
        label="Användarnamn"
        name="friend"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={NICKNAME_MAX_CODE_UNITS}
        value={draft}
        readOnly={busy}
        error={error}
        onChange={(event) => {
          setDraft(event.target.value);
          clearError();
        }}
        beside={
          <button type="submit" className="account-secondary" aria-disabled={busy}>
            Skicka förfrågan
          </button>
        }
      />
    </form>
  );
}

const byName = <T extends AccountName>(players: T[]): T[] =>
  [...players].sort((a, b) => a.username.localeCompare(b.username, "sv"));
