import type { ReactNode } from "react";

/** A line icon in the style of the page header's, for a trip row's action. */
function LineIcon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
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
