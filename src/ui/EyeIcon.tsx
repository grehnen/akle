/** An eye, for showing what is hidden; struck through, for hiding it again. */
export function EyeIcon({ struck = false }: { struck?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M2 12C4.5 7.5 8 5.5 12 5.5S19.5 7.5 22 12C19.5 16.5 16 18.5 12 18.5S4.5 16.5 2 12Z" />
        <circle cx="12" cy="12" r="3" />
        {struck && <path d="M4 20L20 4" />}
      </g>
    </svg>
  );
}
