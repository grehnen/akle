import { type ReactNode, useState } from "react";
import { ViewSwitch } from "./ViewSwitch";
import "./StatsViews.css";

/** The two ways Global statistik shows a pool: how its results spread, or ranked one by one. */
export type StatsView = "distribution" | "leaderboard";

const VIEWS = [
  { view: "distribution", name: "Fördelning" },
  { view: "leaderboard", name: "Topplista" },
] as const;

/**
 * A pool's Fördelning and Topplista with a switch between them, always opening on `defaultView`:
 * the choice isn't kept. Until the player joins there's nothing to switch between, only the
 * default view's _Gå med_ card.
 */
export function StatsViews({
  joined,
  defaultView,
  children,
}: {
  joined: boolean;
  defaultView: StatsView;
  children: (view: StatsView) => ReactNode;
}) {
  const [chosen, setChosen] = useState<StatsView>(defaultView);
  return (
    <>
      {joined && <ViewSwitch label="Visa" views={VIEWS} chosen={chosen} onChoose={setChosen} />}
      {children(joined ? chosen : defaultView)}
    </>
  );
}
