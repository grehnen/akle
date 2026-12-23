const HOUR = 60 * 60 * 1000;
const MOST_ENTRIES = 10_000;

/** How many of each kind of request one IP address may make in an hour. */
const HOURLY_LIMITS = { "login-code": 20, "login-check": 60, "passkey-options": 60 };

export type LimitedRequest = keyof typeof HOURLY_LIMITS;

/**
 * Requests so far, by kind and address, each for an hour from its first. Entries are in the order
 * they started, which is also the order they run out in. In memory only: IP addresses are never
 * stored, and each running copy of the Worker counts for itself, so this stops a simple loop and
 * no more. The caps in `login_codes` are the real bound.
 */
const windows = new Map<string, { startedAt: number; requests: number }>();

/**
 * Counts a request against its IP address. Undefined when it may go on; otherwise how many seconds
 * until the address may try again, for a 429's `Retry-After`. Without an address (the dev server)
 * everything may go on.
 */
export function secondsOverClientLimit(
  kind: LimitedRequest,
  request: Request,
  now: number,
): number | undefined {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return undefined;
  const key = `${kind} ${networkOf(ip)}`;
  const current = windows.get(key);
  if (current && now - current.startedAt < HOUR) {
    if (current.requests >= HOURLY_LIMITS[kind]) {
      return Math.ceil((current.startedAt + HOUR - now) / 1000);
    }
    current.requests++;
    return undefined;
  }
  windows.delete(key);
  makeRoom(now);
  windows.set(key, { startedAt: now, requests: 1 });
  return undefined;
}

/** Drops every window that has run out, and the oldest one if that isn't enough. */
function makeRoom(now: number) {
  for (const [key, { startedAt }] of windows) {
    if (windows.size < MOST_ENTRIES && now - startedAt < HOUR) return;
    windows.delete(key);
  }
}

/** An IPv4 address as it is; of an IPv6 address its /64, which is what one customer gets. */
function networkOf(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.split("::");
  const start = head === "" ? [] : head.split(":");
  const end = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - start.length - end.length);
  return [...start, ...Array<string>(zeros).fill("0"), ...end]
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(":");
}
