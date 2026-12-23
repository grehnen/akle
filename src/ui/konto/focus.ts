import { type RefObject, useEffect, useRef, useState } from "react";

/**
 * Gives the focus back to what had it when this dialog opened, once it is gone, as the browser does
 * only for a dialog closed by its ✕ or Escape. Focus moved by `useFocusNext` meanwhile wins.
 */
export function useReturnFocus(): void {
  const [opener] = useState(() => globalThis.document?.activeElement);
  useEffect(
    () => () => {
      if (opener?.isConnected) (opener as HTMLElement).focus();
    },
    [opener],
  );
}

/**
 * Moves the focus to `target` once what the player's action changed is on the page, and any dialog
 * it was done in is gone: `focusNext()` together with the change of state.
 */
export function useFocusNext(target: RefObject<HTMLElement | null>): () => void {
  const wanted = useRef(false);
  useEffect(() => {
    if (!wanted.current) return;
    wanted.current = false;
    target.current?.focus();
  });
  return () => {
    wanted.current = true;
  };
}
