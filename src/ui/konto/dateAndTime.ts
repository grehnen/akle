/** A date in full, such as _23 december 2026_. */
export const date = new Intl.DateTimeFormat("sv-SE", { dateStyle: "long" });
const time = new Intl.DateTimeFormat("sv-SE", { timeStyle: "short" });

/**
 * A point in time in full, such as _23 december 2026 kl. 13:05_. The two are put together here, as
 * engines differ on the _kl._ between them.
 */
export const dateAndTime = {
  format: (at: number): string => `${date.format(at)} kl. ${time.format(at)}`,
};

/** The day something happened, as said on the day of `now`: _i dag_, _i går_ or the date. */
export function dayAsOf(at: number, now: number): string {
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.format(at) === date.format(now)) return "i dag";
  return date.format(at) === date.format(yesterday) ? "i går" : date.format(at);
}
