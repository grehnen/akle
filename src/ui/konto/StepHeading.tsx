import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
} from "react";

/** Whether the page has moved on from what it opened on, by the player's doing. */
export const MovedOnContext = createContext(false);

/** The heading of one step of the page, which takes the focus when the page moves on to it. */
export function StepHeading({
  headingRef,
  children,
}: {
  /** For moving the focus here also when something on the step itself is gone. */
  headingRef?: RefObject<HTMLHeadingElement | null>;
  children: ReactNode;
}) {
  const ownRef = useRef<HTMLHeadingElement>(null);
  const heading = headingRef ?? ownRef;
  const movedOn = useContext(MovedOnContext);
  useEffect(() => {
    if (movedOn) heading.current?.focus();
  }, [movedOn, heading]);
  return (
    <h2 ref={heading} tabIndex={-1}>
      {children}
    </h2>
  );
}
