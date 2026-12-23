import { useState } from "react";

/**
 * How many times the player has signed in, in any tab, since the server said to this view that the
 * session was over (`noteOver`, with the sign-in the refused load was made in): a load that depends
 * on it goes again. `signIn` is as in the view's `GlobalStatsSession`.
 */
export function useSignInsSinceOver(
  signIn: string | null,
): [count: number, noteOver: (signIn: string | null) => void] {
  const [count, setCount] = useState(0);
  const [over, setOver] = useState<{ signIn: string | null }>();
  if (over && over.signIn !== signIn) {
    setOver(undefined);
    setCount(count + 1);
  }
  return [count, (refused) => setOver({ signIn: refused })];
}
