/** PROTOTYPE (throwaway): a leaderboard row's name in each variant. */
import { Tooltip } from "../../Tooltip";
import type { VariantKey } from "./stubDevice";
import "./prototype.css";

const HAS_ACCOUNT = "Har konto";

function PersonIcon() {
  return (
    <span className="proto-mark" title={HAS_ACCOUNT}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          d="M12 11.5A4 4 0 1 0 12 3.5A4 4 0 1 0 12 11.5M4.5 20.5C4.5 16.8 7.6 14.8 12 14.8S19.5 16.8 19.5 20.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.75"
          strokeLinecap="round"
        />
      </svg>
      <span className="visually-hidden">{HAS_ACCOUNT}</span>
    </span>
  );
}

type NameProps = { name: string; account: boolean | undefined };

const PlainName = ({ name }: { name: string }) => (
  <span className="leaderboard-name-text" title={name}>
    {name}
  </span>
);

/** A: a slot of its own before the name, empty without an account, so names stay in line. */
const VariantA = ({ name, account }: NameProps) => (
  <>
    {account !== undefined && <span className="proto-mark-slot">{account && <PersonIcon />}</span>}
    <PlainName name={name} />
  </>
);

/** B: right after the name; rows without an account look as they do today. */
const VariantB = ({ name, account }: NameProps) => (
  <>
    <PlainName name={name} />
    {account && <PersonIcon />}
  </>
);

/** C: the name underlined as a link, with a short tooltip. */
const VariantC = ({ name, account }: NameProps) =>
  account ? (
    <span className="proto-link-name">
      <Tooltip text={HAS_ACCOUNT}>{name}</Tooltip>
    </span>
  ) : (
    <PlainName name={name} />
  );

const BY_KEY = { A: VariantA, B: VariantB, C: VariantC };

export function MarkedName({ variant, ...props }: NameProps & { variant: VariantKey }) {
  const Variant = BY_KEY[variant];
  return <Variant {...props} />;
}
