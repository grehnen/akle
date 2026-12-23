const LONGEST_ADDRESS = 254;

/**
 * What may stand before the @: letters, digits and the marks an address can hold unquoted. That
 * leaves out everything a mail header gives a meaning, so one request can't name two recipients
 * or add a display name.
 */
const LOCAL_PART =
  /^[\p{L}\p{M}\p{N}!#$%&'*+/=?^_`{|}~-]+(?:\.[\p{L}\p{M}\p{N}!#$%&'*+/=?^_`{|}~-]+)*$/u;
/** A domain as typed, without anything `URL` would read as a port, a path or an escape. */
const TYPED_DOMAIN = /^[\p{L}\p{M}\p{N}.-]+$/u;
const ASCII_DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

/**
 * The one form of a typed address that is hashed, and that mail is sent to, so that a code always
 * goes to the very address it logs in: trimmed, lower case, NFC and with an ASCII domain. Undefined
 * for anything that isn't a plain address. Dots and plus tags stay, as they can be different people.
 */
export function normalizeEmailAddress(typed: string): string | undefined {
  const parts = typed.trim().normalize("NFC").toLowerCase().normalize("NFC").split("@");
  const [local, typedDomain] = parts;
  if (parts.length !== 2 || !LOCAL_PART.test(local!)) return undefined;
  const domain = asciiDomain(typedDomain!);
  if (domain === undefined) return undefined;
  const address = `${local}@${domain}`;
  return address.length <= LONGEST_ADDRESS ? address : undefined;
}

function asciiDomain(typed: string): string | undefined {
  if (!TYPED_DOMAIN.test(typed)) return undefined;
  try {
    const { hostname } = new URL(`http://${typed}`);
    return ASCII_DOMAIN.test(hostname) ? hostname : undefined;
  } catch {
    return undefined;
  }
}
