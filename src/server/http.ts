/** A JSON answer. API answers are never cached: pools change with every result. */
export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/**
 * An answer with no body. The app reads only the status and `Retry-After`: any 4xx but 429 means
 * never retry, 429 and 5xx mean later.
 */
export function emptyAnswer(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { "Cache-Control": "no-store", ...headers } });
}
