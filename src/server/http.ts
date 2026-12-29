/** A JSON answer. API answers are never cached: pools change with every result. */
export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });
}

/**
 * An answer with no body. The app reads only the status and `Retry-After`: any 4xx but 429 means
 * never retry, 429 and 5xx mean later.
 */
export function emptyAnswer(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** Asked too often: try again in so many seconds. */
export const tooMany = (retryAfterSeconds: number): Response =>
  emptyAnswer(429, { "Retry-After": String(retryAfterSeconds) });

/** The body as text, or undefined when it's over `limit` bytes, which is never read in full. */
export async function readBody(request: Request, limit: number): Promise<string | undefined> {
  const declared = Number(request.headers.get("Content-Length"));
  if (declared > limit) return undefined;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** `body` parsed as JSON, or undefined when it isn't JSON. */
export function parseJsonBody(body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * The JSON object in the body, or the answer that refuses it: 413 over `limit` bytes, 400 for
 * anything else. Its fields are still to be checked.
 */
export async function readJsonObject(
  request: Request,
  limit: number,
): Promise<{ body: Record<string, unknown> } | { refusal: Response }> {
  const text = await readBody(request, limit);
  if (text === undefined) return { refusal: emptyAnswer(413) };
  const body = parseJsonBody(text);
  return typeof body === "object" && body !== null && !Array.isArray(body)
    ? { body: body as Record<string, unknown> }
    : { refusal: emptyAnswer(400) };
}
