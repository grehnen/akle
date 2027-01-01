import { describe, expect, test } from "bun:test";
import { settleWithoutPage } from "./settle";
import { asWorkInProgress } from "./workInProgress";

describe("settling", () => {
  test("waits for work in progress, however long it takes, and what it leads to", async () => {
    const done: string[] = [];
    const work = asWorkInProgress("an answer", () => Bun.sleep(40));
    void work.then(() => setTimeout(() => done.push("timer after it"), 5));

    await settleWithoutPage();

    expect(done).toEqual(["timer after it"]);
  });

  test("waits for work that fails", async () => {
    let failed = false;
    asWorkInProgress("an answer", async () => {
      await Bun.sleep(15);
      throw new Error("No");
    }).catch(() => (failed = true));

    await settleWithoutPage();

    expect(failed).toBe(true);
  });

  test("waits for a timer of up to 20 ms", async () => {
    const fired: number[] = [];
    for (const ms of [15, 20]) setTimeout(() => fired.push(ms), ms);

    await settleWithoutPage();

    expect(fired).toEqual([15, 20]);
  });

  test("waits for a clock to tick once more, but not for it to stop", async () => {
    let ticks = 0;
    const clock = setInterval(() => (ticks += 1), 5);
    await settleWithoutPage();
    const before = ticks;
    await settleWithoutPage();
    clearInterval(clock);

    expect(before).toBeGreaterThan(0);
    expect(ticks).toBeGreaterThan(before);
  });

  test("doesn't wait for a cleared timer or a long one", async () => {
    let fired = false;
    clearTimeout(setTimeout(() => (fired = true), 5));
    const toast = setTimeout(() => (fired = true), 60_000);

    await settleWithoutPage();
    clearTimeout(toast);

    expect(fired).toBe(false);
  });

  test("gives up on what never ends, naming it", async () => {
    let end = () => {};
    const work = asWorkInProgress("GET /forever", () => new Promise<void>((r) => (end = r)));

    await expect(settleWithoutPage(30)).rejects.toThrow("Waiting for: GET /forever");

    end();
    await work;
  });
});
