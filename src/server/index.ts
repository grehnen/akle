import { systemClock } from "../engine/clock";
import { localDeployment, previewDeployment, productionDeployment } from "./accounts/deployment";
import { bundledGameData } from "./bundledGameData";
import { createWorker } from "./worker";

// Settled when the Worker is built, so a production bundle holds no stand-in for the login email;
// `bun run stand-ins:check` makes sure of it.
const deployment = import.meta.env.DEV
  ? localDeployment()
  : import.meta.env.AKLE_PREVIEW_BUILD
    ? previewDeployment()
    : productionDeployment();

/** The Worker entrypoint named in `cloudflare.config.ts`; it runs only for `/api/*`. */
export default createWorker({ clock: systemClock, gameData: bundledGameData, deployment });
