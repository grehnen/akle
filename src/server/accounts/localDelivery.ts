import { type LoginCodeDelivery, spacedCode } from "./loginEmail";
import { STAND_IN_MARKER } from "./standInMarker";

/** Prints codes in the dev server's terminal instead of sending them. */
export function localDelivery(print: (line: string) => void = console.log): LoginCodeDelivery {
  return {
    async deliver(_to, code) {
      print(`[${STAND_IN_MARKER}] Login code: ${spacedCode(code)}`);
      return "sent";
    },
  };
}
