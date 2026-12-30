import { type ReactNode, type RefObject, useId } from "react";

/** What belongs together on the account page, in a box under a heading. */
export function SettingGroup({
  heading,
  headingLevel: Heading = "h3",
  headingRef,
  children,
}: {
  heading: string;
  headingLevel?: "h3" | "h4";
  /** For moving the focus to the heading when what had it is gone. */
  headingRef?: RefObject<HTMLHeadingElement | null>;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="account-group" aria-labelledby={id}>
      <Heading id={id} ref={headingRef} tabIndex={headingRef && -1}>
        {heading}
      </Heading>
      <div className="account-group-box">{children}</div>
    </section>
  );
}

/**
 * One setting: what it is and how it stands on the left, the button for it on the right, and
 * below them whatever more it has to show.
 */
export function Setting({
  id,
  name,
  note,
  button,
  nameRef,
  children,
}: {
  id: string;
  name: string;
  note: string;
  button?: ReactNode;
  /** For moving the focus to the name when what had it is gone. */
  nameRef?: RefObject<HTMLHeadingElement | null>;
  children?: ReactNode;
}) {
  return (
    <div className="account-setting" role="group" aria-labelledby={id}>
      <div className="account-setting-row">
        <div>
          <h4 id={id} ref={nameRef} tabIndex={nameRef && -1}>
            {name}
          </h4>
          <p className="account-note">{note}</p>
        </div>
        {button}
      </div>
      {children}
    </div>
  );
}
