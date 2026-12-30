/*
 * PROTOTYPE, never to be merged. Three layouts of the signed-in account page, at
 * /konto?variant=A|B|C on the dev server, with a made-up account: no login, nothing is saved.
 * Friends work against a stub in memory; the other actions only say what they would do.
 * Question: how to put friends first, and make Logga ut and Radera kontot easy to tell apart?
 */
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import type { FriendsResponse } from "../../api/accountContract";
import type { ApiFetch } from "../../globalStats/apiClient";
import { globalStatsOver } from "../../globalStats/globalStats";
import { memoryStorage } from "../../progress/storage";
import { FriendsSection } from "./FriendsSection";
import { StepHeading } from "./StepHeading";
import { UsernameField } from "./UsernameField";
import "../FreePlayScreen.css";
import "./SignedIn.prototype.css";

type Parts = {
  username: string;
  onUsername: (username: string) => void;
  friends: ReactNode;
  requests: number;
  /** Says what a stubbed action would do. */
  say: (news: string) => void;
};

const VARIANTS = {
  A: { name: "Städad sida", Layout: VariantA },
  B: { name: "Vänner först", Layout: VariantB },
  C: { name: "Två flikar", Layout: VariantC },
};
type VariantKey = keyof typeof VARIANTS;
const KEYS = Object.keys(VARIANTS) as VariantKey[];

/** The same five sections as today, each shorter; the way out up by the name. */
function VariantA({ username, onUsername, friends, say }: Parts) {
  return (
    <>
      <section className="account-section">
        <h3>Användarnamn</h3>
        <Username username={username} onUsername={onUsername}>
          <SignOut say={say} />
        </Username>
      </section>
      {friends}
      <section className="account-section">
        <h3>Passkeys</h3>
        <Passkeys say={say} />
      </section>
      <section className="account-section">
        <h3>Enheter</h3>
        <Devices say={say} />
      </section>
      <section className="account-section">
        <h3>Din data</h3>
        <ExportData say={say} />
      </section>
      <DeleteAccount say={say} />
    </>
  );
}

/** Who you are, then friends in full; what is seldom touched is folded up. */
function VariantB({ username, onUsername, friends, say }: Parts) {
  return (
    <>
      <Identity username={username} say={say} />
      {friends}
      <section className="account-section">
        <h3>Inställningar</h3>
        <div className="account-proto-folds">
          <Fold title="Användarnamn" now={username}>
            <Username username={username} onUsername={onUsername} />
          </Fold>
          <Fold title="Passkeys" now="1">
            <Passkeys say={say} />
          </Fold>
          <Fold title="Enheter" now="2">
            <Devices say={say} />
          </Fold>
          <Fold title="Din data">
            <ExportData say={say} />
          </Fold>
        </div>
      </section>
      <DeleteAccount say={say} />
    </>
  );
}

/** Friends and settings each get the page to themselves. */
function VariantC({ username, onUsername, friends, requests, say }: Parts) {
  const [tab, setTab] = useState<"friends" | "settings">("friends");
  const tabButton = (id: typeof tab, label: string) => (
    <button type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
      {label}
    </button>
  );
  return (
    <>
      <Identity username={username} say={say} />
      <div role="tablist" aria-label="Konto" className="free-play-tabs">
        {tabButton("friends", requests > 0 ? `Vänner (${requests})` : "Vänner")}
        {tabButton("settings", "Inställningar")}
      </div>
      <div role="tabpanel" className="account-proto-panel" hidden={tab !== "friends"}>
        {friends}
      </div>
      <div role="tabpanel" className="account-proto-panel" hidden={tab !== "settings"}>
        <section className="account-section">
          <h3>Användarnamn</h3>
          <Username username={username} onUsername={onUsername} />
        </section>
        <section className="account-section">
          <h3>Passkeys</h3>
          <Passkeys say={say} />
        </section>
        <section className="account-section">
          <h3>Enheter</h3>
          <Devices say={say} />
        </section>
        <section className="account-section">
          <h3>Din data</h3>
          <ExportData say={say} />
        </section>
        <DeleteAccount say={say} />
      </div>
    </>
  );
}

type Say = Pick<Parts, "say">;

const Identity = ({ username, say }: { username: string } & Say) => (
  <div className="account-proto-identity">
    <p>
      <strong>{username}</strong>
    </p>
    <SignOut say={say} />
  </div>
);

const SignOut = ({ say }: Say) => (
  <button
    type="button"
    className="account-secondary"
    onClick={() => say("Prototyp: här loggas du ut.")}
  >
    Logga ut
  </button>
);

function Username({
  username,
  onUsername,
  children,
}: Pick<Parts, "username" | "onUsername"> & { children?: ReactNode }) {
  const [draft, setDraft] = useState<string>();
  if (draft === undefined) {
    return (
      <>
        <p>
          Du syns som <strong>{username}</strong> på topplistorna.
        </p>
        <div className="account-actions">
          <button type="button" className="account-secondary" onClick={() => setDraft(username)}>
            Ändra användarnamn
          </button>
          {children}
        </div>
      </>
    );
  }
  return (
    <form
      className="account-form"
      onSubmit={(event) => {
        event.preventDefault();
        onUsername(draft);
        setDraft(undefined);
      }}
    >
      <UsernameField
        label="Nytt användarnamn"
        value={draft}
        error={undefined}
        busy={false}
        onChange={setDraft}
      />
      <div className="account-actions">
        <button type="submit">Spara</button>
        <button type="button" className="account-secondary" onClick={() => setDraft(undefined)}>
          Avbryt
        </button>
      </div>
    </form>
  );
}

const Passkeys = ({ say }: Say) => (
  <>
    <p>Logga in med fingeravtryck, ansikte eller skärmlås i stället för en kod.</p>
    <ul className="account-list" aria-label="Kontots passkeys">
      <li>
        <p>
          Tillagd 30 december 2026 kl. 16:07
          <span className="account-note">Inte använd än</span>
        </p>
        <button
          type="button"
          className="account-secondary"
          onClick={() => say("Prototyp: här tas passkeyn bort, efter en fråga.")}
        >
          Ta bort
        </button>
      </li>
    </ul>
    <button
      type="button"
      className="account-secondary"
      onClick={() => say("Prototyp: här läggs en passkey till.")}
    >
      Lägg till passkey
    </button>
  </>
);

const Devices = ({ say }: Say) => (
  <>
    <p>Du är inloggad här och på en annan enhet.</p>
    <button
      type="button"
      className="account-secondary"
      onClick={() => say("Prototyp: här loggas de andra enheterna ut.")}
    >
      Logga ut alla andra enheter
    </button>
  </>
);

const ExportData = ({ say }: Say) => (
  <>
    <p>Ladda ner det som Åkles server har sparat om ditt konto.</p>
    <button
      type="button"
      className="account-secondary"
      onClick={() => say("Prototyp: här laddas filen ner.")}
    >
      Exportera
    </button>
  </>
);

const DeleteAccount = ({ say }: Say) => (
  <section className="account-section">
    <button
      type="button"
      className="account-secondary account-proto-danger"
      onClick={() => say("Prototyp: här raderas kontot, efter en fråga.")}
    >
      Radera kontot
    </button>
  </section>
);

const Fold = ({
  title,
  now,
  children,
}: {
  title: string;
  /** What it is set to, readable without opening it. */
  now?: string;
  children: ReactNode;
}) => (
  <details>
    <summary>
      <span>{title}</span>
      {now !== undefined && <span className="account-note">{now}</span>}
    </summary>
    <div className="account-proto-fold-body">{children}</div>
  </details>
);

const inUrl = () => {
  const query = new URLSearchParams(location.search);
  const asked = query.get("variant")?.toUpperCase();
  return { variant: KEYS.find((key) => key === asked) ?? "A", empty: query.has("empty") };
};

export function AccountPrototype() {
  const [{ variant, empty }, setShown] = useState(inUrl);
  const [username, setUsername] = useState("SvalGås32");
  const [notice, setNotice] = useState("");
  const [requests, setRequests] = useState(0);
  const [device, setDevice] = useState(() => stubDevice(empty, setRequests));
  const show = (next: VariantKey, nextEmpty: boolean) => {
    const url = new URL(location.href);
    url.searchParams.set("variant", next);
    if (nextEmpty) url.searchParams.set("empty", "");
    else url.searchParams.delete("empty");
    history.replaceState(history.state, "", url);
    if (nextEmpty !== empty) setDevice(stubDevice(nextEmpty, setRequests));
    setNotice("");
    setShown({ variant: next, empty: nextEmpty });
  };
  const { Layout } = VARIANTS[variant];
  return (
    <>
      <p role="status" className="account-notice">
        {notice}
      </p>
      <div className="account-step" key={`${variant}${empty}`}>
        <StepHeading>Konto</StepHeading>
        <Layout
          username={username}
          onUsername={setUsername}
          requests={requests}
          say={setNotice}
          friends={<FriendsSection device={device} accountId="me" short onSessionOver={() => {}} />}
        />
      </div>
      <Switcher
        current={variant}
        empty={empty}
        onShow={(next) => show(next, empty)}
        onToggleEmpty={() => show(variant, !empty)}
      />
    </>
  );
}

const DAY = 24 * 60 * 60 * 1000;

/** The friends API in memory, enough for every button in the section to do something. */
function stubDevice(empty: boolean, onRequests: (count: number) => void) {
  const now = Date.now();
  const people = (...names: string[]) =>
    names.map((username) => ({ id: username, username, since: now, sentAt: now }));
  const lists: FriendsResponse = empty
    ? { friends: [], incoming: [], outgoing: [], invite: null }
    : {
        friends: people("Bo Rallare", "KvickÄlg24", "Maja"),
        incoming: people("LugnLax7"),
        outgoing: people("SnabbSäl12"),
        invite: null,
      };
  const without = <T extends { id: string }>(from: T[], id: string) =>
    from.filter((each) => each.id !== id);
  const fetch: ApiFetch = async (path, init) => {
    const method = init?.method ?? "GET";
    const [, , area, what, person] = path.split("/").map(decodeURIComponent);
    if (area !== "friends") return new Response(null, { status: 500 });
    if (what === undefined) {
      onRequests(lists.incoming.length);
      return Response.json(lists);
    }
    if (what === "invite") {
      lists.invite = method === "POST" ? { token: "prototyp", expiresAt: now + 7 * DAY } : null;
      return lists.invite
        ? Response.json(lists.invite, { status: 201 })
        : new Response(null, { status: 204 });
    }
    if (what !== "requests") {
      lists.friends = without(lists.friends, what);
    } else if (person === undefined) {
      const { username } = JSON.parse(String(init?.body)) as { username: string };
      lists.outgoing.push(...people(username));
      return Response.json({ status: "sent" });
    } else {
      if (method !== "DELETE") lists.friends.push(...people(person));
      lists.incoming = without(lists.incoming, person);
      lists.outgoing = without(lists.outgoing, person);
    }
    return new Response(null, { status: 204 });
  };
  const storage = memoryStorage();
  return { storage, ...globalStatsOver(storage, fetch) };
}

function Switcher({
  current,
  empty,
  onShow,
  onToggleEmpty,
}: {
  current: VariantKey;
  empty: boolean;
  onShow: (next: VariantKey) => void;
  onToggleEmpty: () => void;
}) {
  const step = (by: number) =>
    onShow(KEYS[(KEYS.indexOf(current) + by + KEYS.length) % KEYS.length]!);
  const pressed = useEffectEvent((event: KeyboardEvent) => {
    if ((event.target as Element).closest?.("input, textarea, [contenteditable]")) return;
    if (event.key === "ArrowLeft") step(-1);
    if (event.key === "ArrowRight") step(1);
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => pressed(event);
    addEventListener("keydown", listener);
    return () => removeEventListener("keydown", listener);
  }, []);
  return (
    <div className="account-proto-switcher">
      <button type="button" aria-label="Föregående variant" onClick={() => step(-1)}>
        ←
      </button>
      <span>
        {current} ({VARIANTS[current].name})
      </span>
      <button type="button" aria-label="Nästa variant" onClick={() => step(1)}>
        →
      </button>
      <button type="button" onClick={onToggleEmpty}>
        {empty ? "Visa vänner" : "Utan vänner"}
      </button>
    </div>
  );
}
