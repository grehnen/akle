/** A point in time in full, such as _23 december 2026 kl. 13:05_. */
export const dateAndTime = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "long",
  timeStyle: "short",
});
