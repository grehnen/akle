import { useState } from "react";
import { loadAccount, setProfileVisibility } from "../../accounts/accountClient";
import type { AccountDevice } from "../../accounts/signIn";
import {
  PROFILE_ITEMS,
  type ProfileItem,
  type ProfileVisibility,
  type Visibility,
} from "../../api/accountContract";
import { AppLink } from "../AppLink";
import { profilePath } from "../paths";
import { ViewSwitch } from "../ViewSwitch";
import { NOT_SAVED, visibilityNote } from "./messages";
import { Setting } from "./Setting";

const ITEMS: Record<ProfileItem, { name: string; question: string }> = {
  streak: { name: "Svit", question: "Vem ser din svit?" },
  statistics: { name: "Statistik", question: "Vem ser din statistik?" },
  recentTrips: {
    name: "Senaste dagliga resor",
    question: "Vem ser dina senaste dagliga resor?",
  },
};

/** From fewest to most, so that a step to the right always shows it to more. */
const LEVELS = [
  { view: "nobody", name: "Ingen" },
  { view: "friends", name: "Vänner" },
  { view: "anyone", name: "Alla" },
] as const;

/**
 * Who may see each item on the profile. A press saves at once, but shows as chosen only when the
 * server has it, as until then others may still see what it hides.
 */
export function ProfileSection({
  device: { fetch },
  accountId,
  username,
  profile,
  onChanged,
  onSessionOver,
}: {
  device: AccountDevice;
  accountId: string;
  username: string;
  profile: ProfileVisibility;
  /** What the server now has; null when the account turns out not to have been asked. */
  onChanged: (profile: ProfileVisibility | null) => void;
  onSessionOver: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<ProfileItem>();

  // Also the level shown as chosen is sent: another device, or a save whose reply was lost, may have
  // changed it on the server.
  const choose = async (item: ProfileItem, visibility: Visibility) => {
    if (busy) return;
    setFailed(undefined);
    setBusy(true);
    const reply = await setProfileVisibility(fetch, accountId, item, visibility);
    // Without a yes, only the account itself tells what the server has now.
    const reloaded =
      reply.kind === "ok" || reply.kind === "signed-out"
        ? undefined
        : await loadAccount(fetch, accountId);
    setBusy(false);
    if (reply.kind === "ok") onChanged(reply.value);
    else if (reply.kind === "signed-out" || reloaded?.kind === "signed-out") onSessionOver();
    else {
      const saved = reloaded?.kind === "ok" ? reloaded.value.profile : undefined;
      if (saved !== undefined) onChanged(saved);
      if (saved !== null && saved?.[item] !== visibility) setFailed(item);
    }
  };

  return (
    <>
      {PROFILE_ITEMS.map((item) => (
        <Setting
          key={item}
          id={`account-profile-${item}`}
          name={ITEMS[item].name}
          note={visibilityNote(profile[item])}
        >
          <ViewSwitch
            label={ITEMS[item].question}
            views={LEVELS}
            chosen={profile[item]}
            busy={busy}
            onChoose={(visibility) => void choose(item, visibility)}
          />
          {failed === item && (
            <p role="alert" className="account-error">
              {NOT_SAVED}
            </p>
          )}
        </Setting>
      ))}
      <div className="account-setting">
        <p className="account-note">
          Ditt användarnamn och dina resultat på topplistorna syns för alla, vad du än väljer här.
          Den som ser dina senaste dagliga resor kan ofta räkna ut din svit, även om du döljer den.
        </p>
        <AppLink className="account-link" href={profilePath(username)}>
          Visa din profil
        </AppLink>
      </div>
    </>
  );
}
