import { createContext, type ReactNode, useContext, useEffect, useRef } from "react";

/** Whether the page has moved on from what it opened on, by the player's doing. */
export const MovedOnContext = createContext(false);

/** The heading of one step of the page, which takes the focus when the page moves on to it. */
export function StepHeading({ children }: { children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const movedOn = useContext(MovedOnContext);
  useEffect(() => {
    if (movedOn) heading.current?.focus();
  }, [movedOn]);
  return (
    <h2 ref={heading} tabIndex={-1}>
      {children}
    </h2>
  );
}
