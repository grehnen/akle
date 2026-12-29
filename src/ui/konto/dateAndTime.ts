const date = new Intl.DateTimeFormat("sv-SE", { dateStyle: "long" });
const time = new Intl.DateTimeFormat("sv-SE", { timeStyle: "short" });

/**
 * A point in time in full, such as _23 december 2026 kl. 13:05_. The two are put together here, as
 * engines differ on the _kl._ between them.
 */
export const dateAndTime = {
  format: (at: number): string => `${date.format(at)} kl. ${time.format(at)}`,
};
