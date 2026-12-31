import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { TripLeaderboard, TripLeaderboardRow } from "../api/contract";
import { LeaderboardRows, LeaderboardTab } from "./Leaderboard";
import { NicknameField } from "./NicknameField";
import { TripRowCells } from "./TripLeaderboardPanel";

const row = (overrides: Partial<TripLeaderboardRow>): TripLeaderboardRow => ({
  rank: 1,
  name: null,
  you: false,
  account: false,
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

  test("links an account's name to its profile, and no Smeknamn that is the same", () => {
    const rows = [row({ name: "Ada", account: true }), row({ rank: 2, name: "Ada" })];
    const [account, player] = render({ players: 2, rows, own: null, nickname: null })
      .split("<li")
      .slice(1);

    expect(account).toContain(
      '<span class="leaderboard-account"><a href="/profil?namn=Ada" title="Ada">Ada</a></span>',
    );
    expect(player).not.toContain("<a");
    expect(player).toContain('<span class="leaderboard-name-text" title="Ada">Ada</span>');
  });

  test("encodes a username in its profile's address", () => {
    const rows = [row({ name: "Åsa & Bo+1 #2", account: true })];

    expect(render({ players: 1, rows, own: null, nickname: null })).toContain(
      'href="/profil?namn=%C3%85sa%20%26%20Bo%2B1%20%232"',
    );
  });

  test("cuts a long username with an ellipsis, the whole name in its title", async () => {
    const long = "EttMycketLångtAnvändarnamnSomInteFår";
    const rows = [row({ name: long, account: true })];

    expect(render({ players: 1, rows, own: null, nickname: null })).toContain(
      ` title="${long}">${long}</a>`,
    );
    const css = await Bun.file(new URL("./Leaderboard.css", import.meta.url)).text();
    expect(css).toMatch(/\.leaderboard-account a \{[^}]*text-overflow: ellipsis;/);
  });

  test("links the player's own name below the top rows too", () => {
    const own = row({ rank: 22, you: true, name: "Ada", account: true });

    expect(render({ players: 22, rows: [row({})], own, nickname: "Ada" })).toContain(
      'href="/profil?namn=Ada"',
    );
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

describe("a Topplista tab's Smeknamn line", () => {
  const renderTab = (state: Parameters<typeof LeaderboardTab<TripLeaderboardRow>>[0]["state"]) =>
    renderToStaticMarkup(
      <LeaderboardTab
        state={state}
        onJoin={() => {}}
        onRetry={() => {}}
        onShowAll={() => {}}
        renderCells={(shown) => <TripRowCells row={shown} keepsTime={false} />}
        renderNickname={(nickname) => (
          <NicknameField
            nickname={nickname}
            onSave={async (name) => ({ kind: "ok", value: name })}
            onClear={async () => ({ kind: "ok", value: undefined })}
            onChanged={() => {}}
          />
        )}
      />,
    ).replace(/<[^>]+>/g, "");

  test("shows below a loaded board, with the saved name from its reply", () => {
    const board = { players: 1, rows: [row({ name: "Snabb Älg", you: true })], own: null };

    expect(
      renderTab({ kind: "loaded", loaded: { board: { ...board, nickname: null }, all: true } }),
    ).toEndWith("Du syns som Anonym. Välj smeknamn för att synas med namn.");
    expect(
      renderTab({
        kind: "loaded",
        loaded: { board: { ...board, nickname: "Snabb Älg" }, all: true },
      }),
    ).toEndWith("Du syns som Snabb Älg. Ändra smeknamn");
  });

  test("isn't there while the board loads or can't be shown", () => {
    expect(renderTab({ kind: "loading" })).not.toContain("Du syns som");
    expect(renderTab({ kind: "unavailable" })).not.toContain("Du syns som");
  });
});
