import { LOGIN_EMAIL_SENDER } from "../../accounts/loginEmailSender";
import { SITE_URL } from "../../siteUrl";
import type { Env } from "../env";
import { localDelivery } from "./localDelivery";
import { cloudflareEmailDelivery, type LoginCodeDelivery } from "./loginEmail";
import { previewOutbox } from "./previewOutbox";

/** The site a request came to: the only origin its account requests may come from. */
export interface Site {
  origin: string;
  /** WebAuthn's relying party ID, which passkeys are tied to. */
  rpId: string;
}

/**
 * What differs between production, previews and the dev server. `src/server/index.ts` picks one
 * when the Worker is built, so the others aren't in the bundle.
 */
export interface Deployment {
  /** The site at `url`, or undefined for a host this deployment doesn't serve accounts on. */
  site(url: URL): Site | undefined;
  /** How login codes are sent; undefined while accounts are closed. */
  loginDelivery(env: Env, now: number): LoginCodeDelivery | undefined;
}

const siteAt = ({ origin, hostname }: URL): Site => ({ origin, rpId: hostname });

/** akle.grehn.net: real email, or closed while there is no sender or binding. */
export function productionDeployment(sender = LOGIN_EMAIL_SENDER): Deployment {
  return {
    site: (url) => (url.origin === SITE_URL ? siteAt(url) : undefined),
    loginDelivery: ({ EMAIL }) =>
      sender && EMAIL ? cloudflareEmailDelivery(EMAIL, sender) : undefined,
  };
}

const PREVIEW_ORIGIN = /^https:\/\/pr-\d+[a-z0-9-]*\.[a-z0-9-]+\.workers\.dev$/;

/** A PR preview: codes go to the preview database. */
export function previewDeployment(): Deployment {
  return {
    site: (url) => (PREVIEW_ORIGIN.test(url.origin) ? siteAt(url) : undefined),
    loginDelivery: ({ DB }, now) => previewOutbox(DB, now),
  };
}

/** `bun run dev`: codes are printed in its terminal. */
export function localDeployment(): Deployment {
  return {
    site: (url) =>
      url.protocol === "http:" && url.hostname === "localhost" ? siteAt(url) : undefined,
    loginDelivery: () => localDelivery(),
  };
}
