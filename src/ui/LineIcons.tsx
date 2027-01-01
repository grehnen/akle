import type { ReactNode } from "react";
import "./LineIcons.css";

/**
 * A line icon: 20 px for a button in the page, 24 in its header. A `className` can size it by
 * the text it stands in instead.
 */
function LineIcon({
  size = 20,
  className,
  children,
}: {
  size?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {children}
      </g>
    </svg>
  );
}

/** A winding route between two stops, for the itinerary page's button in the header. */
export function ItineraryIcon() {
  return (
    <LineIcon size={24}>
      <circle cx="5.5" cy="19" r="2.5" />
      <circle cx="18.5" cy="5" r="2.5" />
      <path d="M8 19H16A3.5 3.5 0 0 0 16 12H8A3.5 3.5 0 0 1 8 5H16" />
    </LineIcon>
  );
}

/** A compass, for free play's button in the header. */
export function FreePlayIcon() {
  return (
    <LineIcon size={24}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M16 8L13.7 13.7L8 16L10.3 10.3Z" />
    </LineIcon>
  );
}

/** A die showing five, before the words of a button that draws something at random. */
export function DieIcon() {
  return (
    <LineIcon className="die-icon">
      <rect x="3.5" y="3.5" width="17" height="17" rx="3.5" />
      <g fill="currentColor" stroke="none">
        <circle cx="8.3" cy="8.3" r="1.5" />
        <circle cx="15.7" cy="8.3" r="1.5" />
        <circle cx="12" cy="12" r="1.5" />
        <circle cx="8.3" cy="15.7" r="1.5" />
        <circle cx="15.7" cy="15.7" r="1.5" />
      </g>
    </LineIcon>
  );
}

/** An eye, for showing what is hidden; struck through, for hiding it again. */
export function EyeIcon({ struck }: { struck: boolean }) {
  return (
    <LineIcon>
      <path d="M2 12C4.5 7.5 8 5.5 12 5.5S19.5 7.5 22 12C19.5 16.5 16 18.5 12 18.5S4.5 16.5 2 12Z" />
      <circle cx="12" cy="12" r="2.75" />
      {struck && <path d="M4 20L20 4" />}
    </LineIcon>
  );
}

/** A pencil. */
export function EditIcon() {
  return (
    <LineIcon>
      <path d="M4 20L5 15.5L16 4.5A2.3 2.3 0 0 1 19.5 8L8.5 19ZM13.5 7L17 10.5" />
    </LineIcon>
  );
}

/** Two sheets, one behind the other. */
export function DuplicateIcon() {
  return (
    <LineIcon>
      <rect x="9" y="9" width="11.5" height="11.5" rx="2" />
      <path d="M5.5 15A2 2 0 0 1 3.5 13V5.5A2 2 0 0 1 5.5 3.5H13A2 2 0 0 1 15 5.5" />
    </LineIcon>
  );
}

/** Round dots at `centers`, a little heavier than the lines so they read as well. */
function Dots({ centers }: { centers: readonly (readonly [x: number, y: number])[] }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <g fill="currentColor">
        {centers.map(([x, y]) => (
          <circle key={`${x},${y}`} cx={x} cy={y} r="1.9" />
        ))}
      </g>
    </svg>
  );
}

/** Two columns of dots, for a handle to drag by. */
export function DragHandleIcon() {
  return (
    <Dots
      centers={[
        [8.5, 5],
        [15.5, 5],
        [8.5, 12],
        [15.5, 12],
        [8.5, 19],
        [15.5, 19],
      ]}
    />
  );
}

/** Three dots in a row, for a menu of more choices. */
export function MoreIcon() {
  return (
    <Dots
      centers={[
        [5, 12],
        [12, 12],
        [19, 12],
      ]}
    />
  );
}
