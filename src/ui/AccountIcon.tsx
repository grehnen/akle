import "./AccountIcon.css";

/**
 * A person, for the account page's button in the header; with a dot when something waits there for
 * an answer: friend requests, or the question about the profile.
 */
export function AccountIcon({ dot }: { dot: boolean }) {
  return (
    <>
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
        <path
          d="M12 11.5A4 4 0 1 0 12 3.5A4 4 0 1 0 12 11.5M4.5 20.5C4.5 16.8 7.6 14.8 12 14.8S19.5 16.8 19.5 20.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.25"
          strokeLinecap="round"
        />
      </svg>
      {dot && <span className="account-dot" />}
    </>
  );
}
