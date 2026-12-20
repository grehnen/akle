import { systemClock } from "../engine/clock";
import { bundledGameData } from "./bundledGameData";
import { createWorker } from "./worker";

/** The Worker entrypoint named in `cloudflare.config.ts`; it runs only for `/api/*`. */
export default createWorker({ clock: systemClock, gameData: bundledGameData });
