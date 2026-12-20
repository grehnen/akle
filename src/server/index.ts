import { systemClock } from "../engine/clock";
import { createWorker } from "./worker";

/** The Worker entrypoint named in `cloudflare.config.ts`; it runs only for `/api/*`. */
export default createWorker({ clock: systemClock });
