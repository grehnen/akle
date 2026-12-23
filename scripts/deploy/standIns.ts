import { PREVIEW_OUTBOX_TABLE } from "../../src/server/accounts/previewOutbox";
import { STAND_IN_MARKER } from "../../src/server/accounts/standInMarker";

/** The traces of the login email's stand-ins found in a Worker bundle's code; none in production's. */
export const standInsIn = (code: string): string[] =>
  [STAND_IN_MARKER, PREVIEW_OUTBOX_TABLE].filter((trace) => code.includes(trace));
