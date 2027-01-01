import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import {
  askToBeFriends,
  loadFriends,
  loadProfile,
  removeFriend,
} from "../../accounts/accountClient";
import { readSignedInAccount, storedSignIn } from "../../accounts/signedInAccount";
import type { AccountDevice } from "../../accounts/signIn";
import type {
  AccountName,
  ProfileItem,
  ProfileResponse,
  ProfileTrip,
} from "../../api/accountContract";
import type { ApiReply } from "../../globalStats/apiClient";
import { AppLink } from "../AppLink";
import { useFocusNext } from "../konto/focus";
import { FriendQuestion, friendQuestionDone } from "../konto/FriendQuestion";
import {
  friendRequestError,
  friendshipError,
  requestsOffNote,
  TRY_AGAIN,
  visibilityNote,
} from "../konto/messages";
import { SettingGroup } from "../konto/Setting";
import { ACCOUNT_PATH, SETTINGS_PATH } from "../paths";
import { SignedOutNote } from "../SignedOutNote";
import { StatsFigures } from "../StatsPanel";
import { RowOutcome } from "../TripLeaderboardPanel";
import "../konto/AccountPage.css";
import "./ProfilePage.css";

type ProfilePageProps = {
  /** Whether accounts are open; closed, the page only says so. */
  open: boolean;
  /** Whose profile, as the address says it; empty when it doesn't. */
  username: string;
  device: AccountDevice;
};

/** The page at `/profil`: an account's username, and what of its profile the viewer may see. */
export function ProfilePage({ open, username, device }: ProfilePageProps) {
  return (
    <article className="account-page profile-page">
      {!open ? (
        <>
          <h2>Profil</h2>
          <p>Konton är inte öppna än. Spelet fungerar precis som vanligt utan.</p>
        </>
      ) : username.trim() === "" ? (
        <>
          <h2>Profil</h2>
          <NoSuchProfile />
        </>
      ) : (
        <OpenProfilePage username={username} device={device} />
      )}
    </article>
  );
}

/** Never says the name in the address, which can be any text someone put in a link. */
const NoSuchProfile = () => (
  <p className="account-lead">Profilen finns inte. Kontot kan ha bytt namn eller raderats.</p>
);

type Found =
  | { kind: "profile"; profile: ProfileResponse }
  | { kind: "missing" }
  | { kind: "unavailable" };

/** Whom the viewer is asked about removing, as their own friends list has them. */
type Removal = {
  viewingAs: string | null;
  accountId: string;
  friend: AccountName;
  linkIsOpen: boolean;
};

function OpenProfilePage({ username, device }: Omit<ProfilePageProps, "open">) {
  const { storage, fetch, accountSync } = device;
  /** The sign-in that the server said to this page was over. */
  const [overSignIn, setOverSignIn] = useState<string | null>(null);
  // Read on every render, as signing in and out here or in another tab renders the app again.
  const signIn = storedSignIn(storage);
  const sessionOver = signIn !== null && (signIn === overSignIn || accountSync.signedOut());
  /** The sign-in the profile is asked for with; null for how anyone sees it. */
  const viewingAs = sessionOver ? null : signIn;

  /** How many times the profile has been asked for again, after the first. */
  const [reloads, setReloads] = useState(0);
  const [answer, setAnswer] = useState<{
    viewingAs: string | null;
    reloads: number;
    found: Found;
  }>();
  // What one viewer may see isn't shown to the next, not even while theirs loads.
  const found = answer?.viewingAs === viewingAs ? answer.found : undefined;
  const [asking, setAsking] = useState(false);
  const busy = asking || answer?.reloads !== reloads;
  /**
   * What came of the viewer's last press, and whose it was: the notice is read out and shown above
   * the profile, and the error by the button.
   */
  const [said, setSaid] = useState<{
    viewingAs: string | null;
    notice?: string;
    error?: string;
  }>();
  const { notice = "", error } = said?.viewingAs === viewingAs ? said : {};
  const [removal, setRemoval] = useState<Removal>();
  const question = removal?.viewingAs === viewingAs ? removal : undefined;
  /** Whether the question is on the page, and whether an answer to it may have been lost. */
  const removing = useRef({ open: false, unsure: false });
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useFocusNext(heading);
  /** Whether the focus is on a button that the next answer may take away. */
  const losesFocus = useRef(false);

  const load = useEffectEvent((as: string | null, attempt: number, isLatest: () => boolean) => {
    const accountId = as === null ? undefined : readSignedInAccount(storage)?.id;
    const before = found;
    void loadProfile(fetch, accountId, username).then((reply) => {
      if (!isLatest()) return;
      if (reply.kind === "signed-out" && as !== null) {
        setOverSignIn(as);
        return;
      }
      const next = foundIn(reply);
      setAnswer({ viewingAs: as, reloads: attempt, found: next });
      if (losesFocus.current && !buttonStays(before, next)) focusHeading();
      losesFocus.current = false;
    });
  });
  useEffect(() => {
    let latest = true;
    load(viewingAs, reloads, () => latest);
    return () => {
      latest = false;
    };
  }, [viewingAs, reloads]);

  const loadAgain = () => {
    losesFocus.current = true;
    setReloads((count) => count + 1);
  };

  const sessionEnded = () => {
    losesFocus.current = true;
    setOverSignIn(signIn);
  };

  /** Asks the holder to be friends, or accepts if they have asked, which the server tells apart. */
  const befriend = async ({ username: holder, viewer }: ProfileResponse) => {
    const account = readSignedInAccount(storage);
    if (busy || !account) return;
    setSaid(undefined);
    setAsking(true);
    const reply = await askToBeFriends(fetch, account.id, holder);
    setAsking(false);
    if (reply.kind === "signed-out") {
      sessionEnded();
      return;
    }
    if (reply.kind === "ok") {
      const friends = reply.value.status === "friends";
      setSaid({
        viewingAs,
        notice: friends ? `Du och ${holder} är vänner.` : `Förfrågan till ${holder} är skickad.`,
      });
      // The dot on the header's icon counts what waited at the last sync.
      if (friends) void accountSync.sync("load");
      loadAgain();
    } else if (reply.kind === "refused" && [400, 403, 404].includes(reply.status)) {
      // The name is the viewer's own or nobody's any more, or its holder takes no requests: the page
      // as it is now says so. Only the last leaves the heading, which gets the focus, as it was.
      if (reply.status === 403) setSaid({ viewingAs, notice: requestsOffNote(holder) });
      loadAgain();
    } else {
      setSaid({
        viewingAs,
        error:
          viewer === "asked" ? friendshipError(reply) : friendRequestError(reply, holder).message,
      });
    }
  };

  /**
   * Asks before the friendship is ended. The viewer's own friends list says whether it still stands,
   * what the friend is called now, and whether an invite link closes with it. The friend is found by
   * ID, as another may have taken the name since the page loaded.
   */
  const askToRemove = async ({ username: holder, friendId }: ProfileResponse) => {
    const account = readSignedInAccount(storage);
    if (busy || !account) return;
    setSaid(undefined);
    setAsking(true);
    const reply = await loadFriends(fetch, account.id);
    setAsking(false);
    if (reply.kind === "signed-out") {
      sessionEnded();
      return;
    }
    if (reply.kind !== "ok") {
      setSaid({ viewingAs, error: TRY_AGAIN });
      return;
    }
    const { friends, invite } = reply.value;
    const friend = friends.find(({ id, username: name }) =>
      // A Worker older than this page sends no ID.
      friendId === undefined ? name === holder : id === friendId,
    );
    if (!friend) {
      setSaid({ viewingAs, notice: friendQuestionDone("remove", holder) });
      loadAgain();
      return;
    }
    removing.current = { open: true, unsure: false };
    setRemoval({ viewingAs, accountId: account.id, friend, linkIsOpen: invite !== null });
  };

  const remove = async ({ accountId, friend }: Removal) => {
    const reply = await removeFriend(fetch, accountId, friend.id);
    if (reply.kind === "signed-out") {
      setRemoval(undefined);
      sessionEnded();
      return undefined;
    }
    if (reply.kind !== "ok") {
      removing.current.unsure = true;
      if (!removing.current.open) loadAgain();
      return TRY_AGAIN;
    }
    setRemoval(undefined);
    setSaid({ viewingAs, notice: friendQuestionDone("remove", friend.username) });
    loadAgain();
    return undefined;
  };

  const closeQuestion = () => {
    setRemoval(undefined);
    removing.current.open = false;
    // The friendship may have ended although the answer never came.
    if (removing.current.unsure) loadAgain();
  };

  function content(): ReactNode {
    switch (found?.kind) {
      case undefined:
        return <p role="status">Laddar…</p>;
      case "missing":
        return <NoSuchProfile />;
      case "unavailable":
        return (
          <>
            {/* A new one for each failure, or only the first would be read out. */}
            <p key={answer?.reloads} role="alert" className="account-lead">
              Profilen kan inte visas just nu.
            </p>
            <button
              type="button"
              className="account-secondary profile-retry"
              aria-disabled={busy}
              onClick={() => !busy && loadAgain()}
            >
              Försök igen
            </button>
          </>
        );
      case "profile": {
        const { profile } = found;
        // A refusal has just said it in the notice, and once the session is over the viewer may be a
        // friend.
        const tellRequestsOff =
          profile.requestsOff === true &&
          !sessionOver &&
          notice !== requestsOffNote(profile.username);
        return (
          <>
            {/* With the session over, who the viewer is to the holder isn't known. */}
            {!sessionOver && (
              <>
                <Relation
                  profile={profile}
                  tellRequestsOff={tellRequestsOff && !isPrivate(profile)}
                  busy={busy}
                  onBefriend={() => void befriend(profile)}
                  onRemove={() => void askToRemove(profile)}
                />
                {error !== undefined && (
                  <p role="alert" className="account-error">
                    {error}
                  </p>
                )}
              </>
            )}
            <ProfileItems profile={profile} tellRequestsOff={tellRequestsOff} />
          </>
        );
      }
    }
  }

  // The username is for everyone to see, so it stays while the profile loads for another viewer.
  const shownName = answer?.found.kind === "profile" ? answer.found.profile.username : undefined;
  useEffect(() => {
    if (shownName === undefined) return;
    const pageTitle = document.title;
    document.title = `Åkle – ${shownName}`;
    return () => {
      document.title = pageTitle;
    };
  }, [shownName]);
  return (
    <>
      {sessionOver && <SignedOutNote className="account-notice" />}
      <p role="status" className="account-notice">
        {notice}
      </p>
      <div className="account-step">
        <h2 ref={heading} tabIndex={-1}>
          {shownName ?? "Profil"}
        </h2>
        {content()}
      </div>
      {question && (
        <FriendQuestion
          kind="remove"
          username={question.friend.username}
          linkIsOpen={question.linkIsOpen}
          onConfirm={() => remove(question)}
          onClose={closeQuestion}
        />
      )}
    </>
  );
}

function foundIn(reply: ApiReply<ProfileResponse>): Found {
  if (reply.kind === "ok") return { kind: "profile", profile: reply.value };
  return { kind: reply.kind === "refused" ? "missing" : "unavailable" };
}

/** Whether the button that was pressed is still there once the profile has loaded again. */
function buttonStays(before: Found | undefined, after: Found): boolean {
  if (before?.kind === "unavailable") return after.kind === "unavailable";
  const isFriends = (found: Found | undefined) =>
    found?.kind === "profile" && found.profile.viewer === "friend";
  return isFriends(before) && isFriends(after);
}

/** Who the viewer is to the holder, and what they can do about it. */
function Relation({
  profile,
  tellRequestsOff,
  busy,
  onBefriend,
  onRemove,
}: {
  profile: ProfileResponse;
  /** Whether to say here that the holder takes no requests. */
  tellRequestsOff: boolean;
  busy: boolean;
  onBefriend: () => void;
  onRemove: () => void;
}) {
  const befriendButton = (label: string, className: string) => (
    <button type="button" className={className} aria-disabled={busy} onClick={onBefriend}>
      {label}
    </button>
  );
  const requestsOffLead = tellRequestsOff && (
    <p className="account-lead">{requestsOffNote(profile.username)}</p>
  );
  switch (profile.viewer) {
    case "holder":
      return profile.visibility === null ? (
        <div className="account-invite">
          <p>Än så länge ser andra bara ditt användarnamn.</p>
          <AppLink href={ACCOUNT_PATH} className="account-link">
            Svara på frågan om din profil
          </AppLink>
        </div>
      ) : (
        <AppLink href={SETTINGS_PATH} className="account-link">
          Ändra vem som ser vad
        </AppLink>
      );
    case "friend":
      return (
        <button
          type="button"
          className="account-secondary profile-relation"
          aria-label={`Vänner med ${profile.username}, ta bort`}
          aria-disabled={busy}
          onClick={onRemove}
        >
          <span aria-hidden="true">✓</span>
          Vänner
        </button>
      );
    case "stranger":
      return profile.requestsOff
        ? requestsOffLead
        : befriendButton("Skicka vänförfrågan", "account-secondary profile-relation");
    case "requested":
      return <p className="account-lead">Din vänförfrågan väntar på svar.</p>;
    case "asked":
      return (
        <div className="account-invite">
          <p>
            <strong>{profile.username}</strong> vill bli vän med dig.
          </p>
          {befriendButton("Bli vänner", "account-primary")}
        </div>
      );
    case "signed-out":
      return profile.requestsOff ? (
        requestsOffLead
      ) : (
        <p className="account-lead">
          <AppLink href={ACCOUNT_PATH}>Logga in</AppLink> för att skicka en vänförfrågan.
        </p>
      );
  }
}

/** Whether the viewer may see none of the items, whatever the reason. */
const isPrivate = ({ statistics, recentTrips }: ProfileResponse): boolean =>
  statistics === undefined && recentTrips === undefined;

/**
 * What the reply has, which is all the viewer may know of: nothing says that there is more, and a
 * private profile doesn't say why it is.
 */
function ProfileItems({
  profile,
  tellRequestsOff,
}: {
  profile: ProfileResponse;
  /** Whether a private profile is to say that the holder takes no requests. */
  tellRequestsOff: boolean;
}) {
  if (isPrivate(profile)) {
    return (
      <p className="account-lead">
        {tellRequestsOff
          ? "Den här profilen är privat och tar inte emot vänförfrågningar."
          : "Den här profilen är privat."}
      </p>
    );
  }
  const { statistics, recentTrips } = profile;
  /** To the holder: whom the item is shown to. */
  const shownTo = (item: ProfileItem) =>
    profile.visibility && (
      <p className="account-note profile-visibility">{visibilityNote(profile.visibility[item])}</p>
    );
  return (
    <>
      {statistics !== undefined && (
        <SettingGroup heading="Statistik">
          {shownTo("statistics")}
          <div className="account-setting">
            <div className="stats">
              <StatsFigures stats={statistics} />
            </div>
          </div>
        </SettingGroup>
      )}
      {recentTrips !== undefined && (
        <SettingGroup heading="Senaste dagliga resor">
          {shownTo("recentTrips")}
          {recentTrips.length > 0 ? (
            <RecentTrips trips={recentTrips} />
          ) : (
            <div className="account-setting">
              <p>Inga resor än.</p>
            </div>
          )}
        </SettingGroup>
      )}
    </>
  );
}

const RecentTrips = ({ trips }: { trips: ProfileTrip[] }) => (
  <ol className="account-list profile-trips" aria-label="Senaste dagliga resor">
    {trips.map((trip) => (
      <li key={trip.trip}>
        <p>Resa #{trip.trip}</p>
        <RowOutcome row={trip} />
      </li>
    ))}
  </ol>
);
