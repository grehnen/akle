import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { History } from "../progress/history";
import { deriveStats } from "../progress/stats";
import { StatsFigures, StatsPanel } from "./StatsPanel";

const win = { won: true, extra: 2, perfect: false, hintsUsed: 0, emojiLine: "" };
const perfect = { won: true, extra: 0, perfect: true, hintsUsed: 0, emojiLine: "✅✅" };
// Trip 2 is 4 long and the loss found 2 of it: 2 ifrån.
const loss = {
  won: false,
  extra: null,
  perfect: false,
  hintsUsed: 1,
  emojiLine: "✅🟧🟩🟥🟥🟥🟥🟥🟥",
};
const history: History = { 1: perfect, 2: loss, 3: win, 4: win };
const markup = renderToStaticMarkup(<StatsPanel stats={deriveStats(history, 4, { 2: 4 })} />);

function figure(label: string): string | undefined {
  return markup.match(new RegExp(`<dt>${label}</dt><dd>([^<]*)</dd>`))?.[1];
}

/** The labels of a figure list, in order. */
function figureLabels(list: string): string[] {
  return [...list.matchAll(/<dt>([^<]*)<\/dt>/g)].map(([, label]) => label);
}

describe("the stats panel", () => {
  test("shows Spelade, Vinst %, Nuvarande svit and Längsta svit", () => {
    expect(figure("Spelade")).toBe("4");
    expect(figure("Vinst %")).toBe("75");
    expect(figure("Nuvarande svit")).toBe("2");
    expect(figure("Längsta svit")).toBe("2");
  });

  test("shows Perfekt %, Utan ledtråd %, Ledtrådar and Senaste 10", () => {
    expect(figure("Perfekt %")).toBe("25");
    expect(figure("Utan ledtråd %")).toBe("75");
    expect(figure("Ledtrådar")).toBe("1");
    expect(figure("Senaste 10")).toBe("75");
  });

  test("puts the four main figures above the chart and the four new ones in a smaller row below it", () => {
    const [above, below] = markup.split(/<ol[^>]*>.*<\/ol>/);
    const lists = (part: string) =>
      [...part.matchAll(/<dl class="([^"]*)">(.*?)<\/dl>/g)].map(([, className, list]) => ({
        className,
        labels: figureLabels(list),
      }));
    expect(lists(above)).toEqual([
      {
        className: "stats-figures",
        labels: ["Spelade", "Vinst %", "Nuvarande svit", "Längsta svit"],
      },
    ]);
    expect(lists(below)).toEqual([
      {
        className: "stats-figures stats-figures-minor",
        labels: ["Perfekt %", "Utan ledtråd %", "Ledtrådar", "Senaste 10"],
      },
    ]);
  });

  test("lists every distribution row with its count, losses split by how far away they ended", () => {
    const rows = [...markup.matchAll(/<li[^>]*>.*?<\/li>/g)].map((row) =>
      row[0]
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    );
    expect(rows).toEqual([
      "Perfekt 1",
      "+0 0",
      "+1 0",
      "+2 2",
      "+3 0",
      "+4 0",
      "+5 0",
      "+6 0",
      "+7 0",
      "+8 0",
      "1 ifrån 0",
      "2 ifrån 1 , varav 1 med ledtrådar",
      "3+ ifrån 0",
    ]);
  });

  test("highlights today's row", () => {
    const highlighted = markup
      .split("</li>")
      .filter((row) => row.includes('aria-current="true"'))
      .map(
        (row) =>
          row
            .replace(/<[^>]+>/g, " ")
            .trim()
            .split(/\s+/)[0],
      );
    expect(highlighted).toEqual(["+2"]);
  });

  test("splits a row into games without and with hints, with a key", () => {
    const hinted = { ...win, hintsUsed: 2 };
    const split = renderToStaticMarkup(
      <StatsPanel stats={deriveStats({ 1: win, 2: hinted, 3: hinted }, 3, {})} />,
    );
    const row = split
      .match(/<li[^>]*>.*?<\/li>/g)
      ?.map((li) =>
        li
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim(),
      )
      .find((text) => text.startsWith("+2"));
    expect(row).toBe("+2 3 , varav 2 med ledtrådar");
    expect(split).toContain("Med ledtrådar");
    const unhinted = renderToStaticMarkup(<StatsPanel stats={deriveStats({ 1: win }, 1, {})} />);
    expect(unhinted).not.toContain("Med ledtrådar");
  });
});

describe("the figures of a profile", () => {
  test("are the same without the current streak, and highlight no row", () => {
    const { currentStreak: _, distribution, ...rest } = deriveStats(history, 4, { 2: 4 });
    const profile = renderToStaticMarkup(
      <StatsFigures
        stats={{ ...rest, distribution: distribution.map(({ today: _today, ...row }) => row) }}
      />,
    );

    expect(figureLabels(profile)).toEqual(
      figureLabels(markup).filter((label) => label !== "Nuvarande svit"),
    );
    expect(profile).not.toContain("aria-current");
  });
});
