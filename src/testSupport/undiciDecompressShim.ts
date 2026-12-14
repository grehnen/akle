import { interceptors } from "undici";

// jsdom 31.1+ builds its resource dispatcher with undici's `decompress` interceptor,
// which Bun's built-in `undici` shim lacks (oven-sh/bun#50422), so every `new JSDOM()` throws.
// The tests load no network resources, so a pass-through interceptor is enough.
// Remove once Bun ships the fix.
const shimmedInterceptors: Record<string, unknown> = interceptors;
shimmedInterceptors.decompress ??= () => (dispatch: unknown) => dispatch;
