import { describe, expect, test } from "bun:test";
import type { DailyLeaderboard } from "../api/contract";
import { setUpAxe } from "../testSupport/axe";
import { BoardScopeSwitch, type NoFriendsShown } from "./BoardScope";
import { LeaderboardTab } from "./Leaderboard";
import { UsernameLine } from "./NicknameField";
import { RowOutcome } from "./TripLeaderboardPanel";

const { dom, seriousViolations } = await setUpAxe();

const OWN = {
  rank: 1,
  name: "Ada",
  you: true,
  account: true,
  won: true,
  perfect: true,
  extra: 0,
  away: null,
  hintsUsed: 0,
};
const BOARD: DailyLeaderboard = { players: 1, rows: [OWN], own: OWN, nickname: "Ada" };

describe("Vänner's accessibility", () => {
  test.each([undefined, "no-friends", "none-played"] as (NoFriendsShown | undefined)[])(
    "a board among friends, %p",
    async (noFriendsShown) => {
      expect(
        await seriousViolations(
          <section aria-label="Topplista">
            <BoardScopeSwitch scope="friends" onChoose={() => {}} noFriendsShown={noFriendsShown} />
            <LeaderboardTab
              state={{ kind: "loaded", loaded: { board: BOARD, all: false, noFriendsShown } }}
              onJoin={() => {}}
              onRetry={() => {}}
              onShowAll={() => {}}
              renderCells={(row) => <RowOutcome row={row} />}
              renderNickname={(username) => <UsernameLine username={username} />}
            />
          </section>,
        ),
      ).toEqual([]);
      const group = dom.window.document.querySelector('[role="group"]');
      expect(group?.getAttribute("aria-label")).toBe("Visa topplista för");
      expect(
        [...group!.querySelectorAll("button")].map((button) => [
          button.textContent,
          button.getAttribute("aria-pressed"),
        ]),
      ).toEqual([
        ["Alla", "false"],
        ["Vänner", "true"],
      ]);
    },
  );

  test("a board for everyone, its accounts underlined with a tooltip", async () => {
    expect(
      await seriousViolations(
        <LeaderboardTab
          state={{ kind: "loaded", loaded: { board: BOARD, all: false } }}
          onJoin={() => {}}
          onRetry={() => {}}
          onShowAll={() => {}}
          renderCells={(row) => <RowOutcome row={row} />}
        />,
      ),
    ).toEqual([]);
    expect(dom.window.document.querySelector(".leaderboard-account button")?.textContent).toBe(
      "Ada",
    );
  });
});
