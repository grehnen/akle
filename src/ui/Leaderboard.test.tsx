import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { TripLeaderboard, TripLeaderboardRow } from "../api/contract";
import { LeaderboardRows } from "./Leaderboard";
import { TripRowCells } from "./TripLeaderboardPanel";

const row = (overrides: Partial<TripLeaderboardRow>): TripLeaderboardRow => ({
  rank: 1,
  name: null,
  you: false,
  won: true,
  perfect: false,
  extra: 2,
  away: null,
  givenUp: false,
  hintsUsed: 0,
  timeouts: 0,
  score: 2,
  time: null,
  ...overrides,
});

const render = (board: TripLeaderboard, keepsTime = false) =>
  renderToStaticMarkup(
    <LeaderboardRows
      board={board}
      renderCells={(shown) => <TripRowCells row={shown} keepsTime={keepsTime} />}
    />,
  );

describe("a leaderboard row", () => {
  test("reads Anonym for a player without a Smeknamn", () => {
    const markup = render({ players: 1, rows: [row({})], own: null, nickname: null });

    expect(markup).toContain('<span class="leaderboard-name-text" title="Anonym">Anonym</span>');
  });

  test("keeps a long name on one line, cut with an ellipsis, the whole name in its title", async () => {
    const long = "EnMycketLångSmeknamnSomInteFår";
    const markup = render({ players: 1, rows: [row({ name: long })], own: null, nickname: null });

    expect(markup).toContain(`<span class="leaderboard-name-text" title="${long}">${long}</span>`);
    const css = Bun.file(new URL("./Leaderboard.css", import.meta.url));
    const rules = await css.text();
    expect(rules).toMatch(/\.leaderboard-row \{[^}]*white-space: nowrap;/);
    expect(rules).toMatch(/\.leaderboard-name-text \{[^}]*text-overflow: ellipsis;/);
  });

  test.each([
    [row({ perfect: true, extra: 0, score: -1 }), "Perfekt", "−1 poäng"],
    [row({ extra: 2, hintsUsed: 1, score: 3 }), "+2 💡med ledtrådar", "3 poäng"],
    [row({ won: false, extra: null, away: 1, score: 2 }), "1 ifrån", "2 poäng"],
  ])("shows its outcome, hint marker and score", (shown, outcome, score) => {
    const markup = render({ players: 1, rows: [shown], own: null, nickname: null });

    expect(markup.replace(/<[^>]+>/g, "")).toContain(`${outcome}${score}`);
  });

  test("shows a time only on a board whose mode keeps one, and none for a loss there", () => {
    const rows = [row({ time: 123 }), row({ rank: 2, won: false, extra: null, away: 1, score: 2 })];
    const markup = render({ players: 2, rows, own: null, nickname: null }, true);

    expect(markup.match(/class="leaderboard-time">([^<]*)</g)).toEqual([
      'class="leaderboard-time">0:12,3<',
      'class="leaderboard-time">–<',
    ]);
    expect(render({ players: 1, rows: [row({})], own: null, nickname: null })).not.toContain(
      "leaderboard-time",
    );
  });

  test("adds the player's own row below the top rows when it ranks lower", () => {
    const own = row({ rank: 22, you: true, score: 5 });
    const markup = render({ players: 22, rows: [row({})], own, nickname: null });

    expect(markup).toContain('class="leaderboard-gap"');
    expect(markup).toMatch(/aria-current="true"><span class="leaderboard-rank">22</);
  });
});
