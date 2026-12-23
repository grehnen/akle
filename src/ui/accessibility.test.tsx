import type { ItineraryLeaderboard, TripLeaderboard, TripLeaderboardRow } from "../api/contract";
import { afterAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DAILY_OUTCOMES } from "../api/contract";
import { buildGraphVersion } from "../graph/graphVersion";
import { joinGlobalStats } from "../globalStats/playerId";
import { createResultSender } from "../globalStats/resultSender";
import { saveGame } from "../progress/savedGame";
import { memoryStorage } from "../progress/storage";
import { DailyTripView } from "./DailyTripView";
import { EndpointField } from "./EndpointField";
import { FreePlayLinkError } from "./FreePlayLinkError";
import { FreePlayScreen } from "./FreePlayScreen";
import { DailyPoolView, PoolTab } from "./GlobalStatsPanel";
import { LeaderboardTab } from "./Leaderboard";
import { NicknameField, NicknameForm } from "./NicknameField";
import { ItineraryRowCells } from "./ItineraryLeaderboardPanel";
import { TripRowCells } from "./TripLeaderboardPanel";
import { GuessInput } from "./GuessInput";
import { ItineraryBuilder } from "./ItineraryBuilder";
import { ItineraryScreen } from "./ItineraryScreen";
import { ItinerarySummaryView } from "./ItinerarySummary";
import { PrivacyNotice } from "./PrivacyNotice";
import { TripSetup } from "./TripSetup";
import { TripStepper } from "./TripStepper";

const graph = buildGraphVersion({
  id: "test",
  startsAtTrip: 1,
  kommuner: [
    { code: "0192", name: "Nynäshamn" },
    { code: "0181", name: "Södertälje" },
    { code: "0488", name: "Trosa" },
    { code: "0136", name: "Haninge" },
    { code: "0128", name: "Salem" },
    { code: "0980", name: "Gotland" },
    { code: "0880", name: "Kalmar" },
    { code: "0882", name: "Oskarshamn" },
  ],
  links: [
    { between: ["0192", "0181"], kind: "land" },
    { between: ["0181", "0488"], kind: "land" },
  ],
});

const trip = { number: 21, start: "0192", destination: "0488", n: 1 };

const dom = new JSDOM(
  '<!doctype html><html lang="sv"><head><title>Åkle</title></head><body></body></html>',
  { pretendToBeVisual: true },
);
// axe-core reads the page through the globals it finds when it loads.
Object.assign(globalThis, { window: dom.window, document: dom.window.document });
const { default: axe } = await import("axe-core");
afterAll(() => {
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "document");
});

/** Serious and critical axe violations on a page made of `body`, as App lays it out. */
async function seriousViolations(body: ReactElement): Promise<string[]> {
  dom.window.document.body.innerHTML = renderToStaticMarkup(
    <main>
      <header className="site-header">
        <h1>Åkle</h1>
      </header>
      {body}
    </main>,
  );
  const results = await axe.run(dom.window.document.documentElement, {
    // jsdom can't lay out or paint, so contrast is checked by eye.
    rules: { "color-contrast": { enabled: false } },
  });
  return results.violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.html).join(" ")}`);
}

function playScreen(guesses: string[], hintsTaken = 0, sessionStorage = memoryStorage()) {
  const storage = memoryStorage();
  const hints = hintsTaken > 0 ? { taken: hintsTaken, nextKommun: "0181" } : undefined;
  saveGame(storage, { trip, guesses, hints });
  return (
    <DailyTripView
      daily={{ kind: "trip", trip, graph }}
      storage={storage}
      sessionStorage={sessionStorage}
      now={new Date(2026, 9, 21, 13, 5, 9)}
    />
  );
}

/** A session in which the player last picked `tab`, or collapsed today's result. */
function sessionWith(key: "akle:result-tab" | "akle:result-closed", value: unknown) {
  const sessionStorage = memoryStorage();
  sessionStorage.setItem(key, JSON.stringify(value));
  return sessionStorage;
}

describe("automated accessibility check", () => {
  test("the play screen with a guess and a hint has no serious violations", async () => {
    expect(await seriousViolations(playScreen(["0136"], 1))).toEqual([]);
  });

  test("the guess input with its suggestions open has no serious violations", async () => {
    const input = (
      <GuessInput
        text="s"
        suggestions={[
          { code: "0181", name: "Södertälje" },
          { code: "0192", name: "Nynäshamn", disabled: "start" },
        ]}
        highlighted="0181"
        counter="Gissa"
        onEvent={() => {}}
      />
    );
    expect(await seriousViolations(input)).toEqual([]);
  });

  test.each([
    ["won", ["0181"]],
    ["lost", ["0136", "0128", "0980", "0880", "0882"]],
  ])("the result view of a %s game has no serious violations", async (_, guesses) => {
    expect(await seriousViolations(playScreen(guesses))).toEqual([]);
  });

  test.each(["shortest", "stats"])(
    "the result view on the %s tab has no serious violations",
    async (tab) => {
      const session = sessionWith("akle:result-tab", tab);
      expect(await seriousViolations(playScreen(["0181"], 0, session))).toEqual([]);
    },
  );

  test("the collapsed result over the board has no serious violations", async () => {
    const session = sessionWith("akle:result-closed", trip.number);
    expect(await seriousViolations(playScreen(["0181"], 0, session))).toEqual([]);
  });

  test("the Fri resa setup screen has no serious violations", async () => {
    const setup = (
      <FreePlayScreen
        graph={graph}
        ordinal={0}
        storage={memoryStorage()}
        sessionStorage={memoryStorage()}
      />
    );
    expect(await seriousViolations(setup)).toEqual([]);
  });

  const tieBreakerTrip = {
    start: "0192",
    destination: "0488",
    mode: { kind: "tie-breaker" },
  } as const;

  test("a tie-breaker trip behind its Starta gate has no serious violations", async () => {
    const gate = (
      <FreePlayScreen
        graph={graph}
        ordinal={0}
        linkedTrip={tieBreakerTrip}
        storage={memoryStorage()}
        sessionStorage={memoryStorage()}
      />
    );
    expect(await seriousViolations(gate)).toEqual([]);
  });

  test("a started tie-breaker trip with its clock has no serious violations", async () => {
    const rules = { guessLimit: "distance", giveUp: true, keepsTime: true } as const;
    const game = { trip: tieBreakerTrip, rules, guesses: [], startedAt: 0 };
    const board = (
      <FreePlayScreen
        graph={graph}
        ordinal={0}
        linkedTrip={tieBreakerTrip}
        resumed={{ game, drawn: false }}
        storage={memoryStorage()}
        sessionStorage={memoryStorage()}
        clock={() => 83_000}
      />
    );
    expect(await seriousViolations(board)).toEqual([]);
  });

  test("a timed trip in its warning third, after timeouts, has no serious violations", async () => {
    const timedTrip = {
      start: "0192",
      destination: "0488",
      mode: { kind: "timed", thinkingTime: 10 },
    } as const;
    const rules = {
      guessLimit: "distance",
      giveUp: true,
      keepsTime: false,
      thinkingTime: 10,
    } as const;
    const game = { trip: timedTrip, rules, guesses: [], startedAt: 0 } as const;
    const board = (
      <FreePlayScreen
        graph={graph}
        ordinal={0}
        linkedTrip={timedTrip}
        resumed={{ game, drawn: false }}
        storage={memoryStorage()}
        sessionStorage={memoryStorage()}
        clock={() => 27_500}
      />
    );
    expect(await seriousViolations(board)).toEqual([]);
  });

  const timedSetup = (shortDescriptions = false) => (
    <TripSetup
      graph={graph}
      largest={2}
      choice={{ mode: "timed", thinkingTime: 10, range: { min: 1, max: 2 } }}
      onChange={() => {}}
      tab="draw"
      onTabChange={() => {}}
      shortDescriptions={shortDescriptions}
      pickLabel="Res"
      onPick={() => {}}
    />
  );

  test("a setup on Tidspress, with its betänketid row, has no serious violations", async () => {
    expect(await seriousViolations(timedSetup())).toEqual([]);
  });

  test("two setups on one page share no id or radio group", async () => {
    const twoSetups = (
      <>
        <section aria-label="Sidan">{timedSetup()}</section>
        <section aria-label="Dialogen">{timedSetup(true)}</section>
      </>
    );
    expect(await seriousViolations(twoSetups)).toEqual([]);

    const sections = [...dom.window.document.querySelectorAll("section")];
    const ids = sections.map((section) =>
      [...section.querySelectorAll("[id]")].map((element) => element.id),
    );
    const radioGroups = sections.map(
      (section) =>
        new Set(
          [...section.querySelectorAll("input[name]")].map((input) => input.getAttribute("name")),
        ),
    );
    expect(ids[0].length).toBeGreaterThan(0);
    expect(ids[0].filter((id) => ids[1].includes(id))).toEqual([]);
    expect([...radioGroups[0]].filter((name) => radioGroups[1].has(name))).toEqual([]);
  });

  test("a setup's short texts tell each mode in a few words", async () => {
    await seriousViolations(timedSetup(true));
    const descriptions = [
      ...dom.window.document.querySelectorAll(".free-play-mode-description"),
    ].map((description) => description.textContent);
    expect(descriptions).toEqual([
      "Som dagens resa.",
      "Gissa hur många gånger du vill.",
      "Gissa inom betänketiden.",
      "Snabbast vinner vid lika poäng.",
    ]);
  });

  test.each([
    ["naming its trip", { start: "Nynäshamn", destination: "Haninge" }],
    ["naming no trip", undefined],
  ])("the free-play error screen %s has no serious violations", async (_, named) => {
    expect(await seriousViolations(<FreePlayLinkError trip={named} />)).toEqual([]);
  });

  test("the itinerary builder has no serious violations", async () => {
    const builder = <ItineraryBuilder graph={graph} ordinal={0} onPlay={() => {}} />;
    expect(await seriousViolations(builder)).toEqual([]);
  });

  test("the itinerary builder with its resume banner has no serious violations", async () => {
    const banner = (
      <a className="resume-link itinerary-resume" href="/resplan?namn=Fredag&r=x">
        <strong className="resume-what">Oavslutad resplan</strong>{" "}
        <span className="resume-progress">Fredag · resa 3 av 8</span>{" "}
        <span className="resume-go">Fortsätt</span>
      </a>
    );
    const builder = (
      <ItineraryBuilder graph={graph} ordinal={0} onPlay={() => {}} banner={banner} />
    );
    expect(await seriousViolations(builder)).toEqual([]);
  });

  test("an itinerary's intro has no serious violations", async () => {
    const intro = (
      <ItineraryScreen
        graph={graph}
        title="Fredagsresan"
        trips={[
          { start: "0192", destination: "0488", mode: { kind: "standard" } },
          { start: "0488", destination: "0192", mode: { kind: "timed", thinkingTime: 10 } },
        ]}
        link="/resplan?namn=Fredagsresan&r=EIYFoKAAoAUMXhQwBgdq"
        sessionStorage={memoryStorage()}
      />
    );
    expect(await seriousViolations(intro)).toEqual([]);
  });

  test("an itinerary's summary has no serious violations", async () => {
    const row = {
      start: "Nynäshamn",
      destination: "Trosa",
      hintsUsed: 1,
      timeouts: 2,
      score: 4,
    };
    const summary = (
      <ItinerarySummaryView
        title="Fredagsresan"
        summary={{
          rows: [
            {
              ...row,
              mode: { kind: "timed", thinkingTime: 10 },
              outcome: { kind: "won", extra: 1, hintsUsed: 1, timeouts: 2 },
            },
            {
              ...row,
              mode: { kind: "tie-breaker" },
              outcome: { kind: "perfect", extra: 0 },
              timeouts: 0,
              score: -1,
              time: 834,
            },
            {
              ...row,
              mode: { kind: "tie-breaker" },
              outcome: { kind: "lost", away: 1, hintsUsed: 0, givenUp: true },
              timeouts: 0,
              score: 3,
            },
          ],
          standing: { tripsWon: 2, score: 6, tieBreakerTime: 834 + 3000 },
        }}
        link="/resplan?namn=Fredagsresan&r=EIYFoKAAoAUMXhQwBgdq"
      />
    );
    expect(await seriousViolations(summary)).toEqual([]);
  });

  test("a Start field with its suggestions open has no serious violations", async () => {
    const field = (
      <EndpointField
        id="free-play-start"
        label="Start"
        end="start"
        text="s"
        suggestions={[
          { code: "0181", name: "Södertälje" },
          { code: "0192", name: "Nynäshamn", disabled: "granne" },
        ]}
        onTextChange={() => {}}
      />
    );
    expect(await seriousViolations(field)).toEqual([]);
  });

  test("the privacy notice has no serious violations", async () => {
    expect(await seriousViolations(<PrivacyNotice />)).toEqual([]);
  });

  test("Dina data for a joined player has no serious violations", async () => {
    const storage = memoryStorage();
    joinGlobalStats(storage);
    const fetch = () => Promise.reject(new TypeError("offline"));
    const sender = createResultSender({ storage, fetch, sources: [] });
    const notice = <PrivacyNotice device={{ storage, fetch, sender, saveFile: () => {} }} />;
    expect(await seriousViolations(notice)).toEqual([]);
  });

  test("the Gå med card has no serious violations", async () => {
    const card = (
      <PoolTab state={{ kind: "not-joined" }} you="+1" onJoin={() => {}} onRetry={() => {}} />
    );
    expect(await seriousViolations(card)).toEqual([]);
  });

  test("Global statistik that can't be shown, with Försök igen, has no serious violations", async () => {
    const unavailable = (
      <PoolTab state={{ kind: "unavailable" }} you="+1" onJoin={() => {}} onRetry={() => {}} />
    );
    expect(await seriousViolations(unavailable)).toEqual([]);
  });

  test("a daily pool with Du and topp X % has no serious violations", async () => {
    const rows = DAILY_OUTCOMES.map((outcome, index) => ({
      outcome,
      results: 13 - index,
      withHints: index % 3,
    }));
    const pool = { players: 91, wins: 75, rows };
    expect(await seriousViolations(<DailyPoolView tripNumber={56} pool={pool} you="+1" />)).toEqual(
      [],
    );
  });

  test("a free-play trip's Topplista", async () => {
    const board: TripLeaderboard = {
      players: 22,
      rows: [
        { ...TOPPLISTA_ROW, rank: 1, perfect: true, extra: 0, score: -1, time: 95 },
        { ...TOPPLISTA_ROW, rank: 2, name: "EnMycketLångSmeknamnSomInteFår", hintsUsed: 1 },
      ],
      own: { ...TOPPLISTA_ROW, rank: 22, you: true, won: false, extra: null, away: 2, score: 4 },
      nickname: null,
    };
    expect(
      await seriousViolations(
        <LeaderboardTab
          state={{ kind: "loaded", loaded: { board, all: false } }}
          onJoin={() => {}}
          onRetry={() => {}}
          onShowAll={() => {}}
          renderCells={(row) => <TripRowCells row={row} keepsTime />}
        />,
      ),
    ).toEqual([]);
  });

  test("a Topplista's Smeknamn line and its form have no serious violations", async () => {
    const save = async (name: string) => ({ kind: "ok" as const, value: name });
    const clear = async () => ({ kind: "ok" as const, value: undefined });
    for (const nickname of [null, "Snabb Älg"]) {
      const line = (
        <NicknameField nickname={nickname} onSave={save} onClear={clear} onChanged={() => {}} />
      );
      expect(await seriousViolations(line)).toEqual([]);
      const form = (
        <NicknameForm
          saved={nickname}
          suggest={() => "NyfikenFjällräv42"}
          onSave={save}
          onClear={clear}
          onChanged={() => {}}
          onCancel={() => {}}
        />
      );
      expect(await seriousViolations(form)).toEqual([]);
      const markup = renderToStaticMarkup(form);
      expect(markup).toMatch(/<label for="([^"]+)">Smeknamn<\/label>.*id="\1"/);
      expect(markup).toContain('aria-label="Slumpa"><span aria-hidden="true">🎲</span>');
    }
  });

  test("an itinerary's summary with its Global statistik / Sammanfattning tab pair", async () => {
    const board: ItineraryLeaderboard = {
      players: 3,
      rows: [
        { rank: 1, name: null, you: false, tripsWon: 2, trips: 2, score: -2, tieBreakerTime: 95 },
        { rank: 2, name: null, you: true, tripsWon: 1, trips: 2, score: 4, tieBreakerTime: 3095 },
      ],
      own: {
        rank: 2,
        name: null,
        you: true,
        tripsWon: 1,
        trips: 2,
        score: 4,
        tieBreakerTime: 3095,
      },
      nickname: null,
    };
    const summary = (
      <ItinerarySummaryView
        title="Fredagsresan"
        summary={{
          rows: [
            {
              mode: { kind: "tie-breaker" },
              start: "Nynäshamn",
              destination: "Trosa",
              outcome: { kind: "perfect", extra: 0 },
              hintsUsed: 0,
              timeouts: 0,
              score: -1,
              time: 95,
            },
          ],
          standing: { tripsWon: 1, score: -1, tieBreakerTime: 95 },
        }}
        link="/resplan?namn=Fredagsresan&r=EIYFoKAAoAUMXhQwBgdq"
        globalStats={
          <LeaderboardTab
            state={{ kind: "loaded", loaded: { board, all: false } }}
            onJoin={() => {}}
            onRetry={() => {}}
            onShowAll={() => {}}
            renderCells={(row) => <ItineraryRowCells row={row} />}
          />
        }
      />
    );
    expect(await seriousViolations(summary)).toEqual([]);
    expect(
      await seriousViolations(
        <LeaderboardTab
          state={{ kind: "loaded", loaded: { board, all: false } }}
          ownResult="not-counted"
          onJoin={() => {}}
          onRetry={() => {}}
          onShowAll={() => {}}
          renderCells={(row) => <ItineraryRowCells row={row} />}
        />,
      ),
    ).toEqual([]);
  });

  test("the ‹ Resa #n › stepper names its arrows and has no serious violations", async () => {
    const stepper = <TripStepper tripNumber={55} today={56} onStep={() => {}} />;
    expect(await seriousViolations(stepper)).toEqual([]);
    const markup = renderToStaticMarkup(stepper);
    expect(markup).toContain('aria-label="Föregående resa"');
    expect(markup).toContain('aria-label="Nästa resa"');
  });

  test("the stepper on today's trip has no serious violations", async () => {
    const stepper = <TripStepper tripNumber={56} today={56} onStep={() => {}} />;
    expect(await seriousViolations(stepper)).toEqual([]);
  });
});

const TOPPLISTA_ROW: TripLeaderboardRow = {
  rank: 1,
  name: null,
  you: false,
  won: true,
  perfect: false,
  extra: 1,
  away: null,
  givenUp: false,
  hintsUsed: 0,
  timeouts: 0,
  score: 1,
  time: 120,
};
