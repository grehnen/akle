import { useState } from "react";

/**
 * How many times the player has signed in, in any tab, since the server said to this view that the
 * session was over (`noteOver`): a load that depends on it goes again. `signIn` is as in the
 * view's `GlobalStatsSession`.
 */
export function useSignInsSinceOver(signIn: string | null): [count: number, noteOver: () => void] {
  const [count, setCount] = useState(0);
  const [over, setOver] = useState<{ signIn: string | null }>();
  if (over && over.signIn !== signIn) {
    setOver(undefined);
    setCount(count + 1);
  }
  return [count, () => setOver({ signIn })];
}
