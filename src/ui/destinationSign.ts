/** How wide each letter of the destination sign's typeface, Tratex NegVersal, is, in em. */
const LETTER_WIDTHS: Readonly<Record<string, number>> = {
  " ": 0.729,
  "-": 0.678,
  A: 0.998,
  B: 0.908,
  C: 0.88,
  D: 0.946,
  E: 0.786,
  F: 0.762,
  G: 0.988,
  H: 0.955,
  I: 0.513,
  J: 0.574,
  K: 0.932,
  L: 0.682,
  M: 1.068,
  N: 0.993,
  O: 1.007,
  P: 0.861,
  R: 0.894,
  S: 0.894,
  T: 0.791,
  U: 0.955,
  V: 0.998,
  X: 0.932,
  Y: 0.88,
  Å: 0.998,
  Ä: 0.998,
  Ö: 1.007,
};

/** Taken for a letter no kommun's name has, so its sign is never too wide. */
const WIDEST_LETTER = Math.max(...Object.values(LETTER_WIDTHS));

/** As `.sign--destination` in `styles.css` sets them, in em. */
const LETTER_SPACING = 0.14;
const PADDING = 2 * 0.75 - LETTER_SPACING;

/** How wide a destination's sign is, in em of its own text, which sizes a long name to fit. */
export function destinationSignWidth(name: string): number {
  const letters = [...name.toUpperCase()];
  const width = letters.reduce(
    (sum, letter) => sum + (LETTER_WIDTHS[letter] ?? WIDEST_LETTER) + LETTER_SPACING,
    PADDING,
  );
  return Number(width.toFixed(2));
}
