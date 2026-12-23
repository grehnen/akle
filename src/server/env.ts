import type { SendEmail } from "./accounts/loginEmail";
import type { D1Database } from "./d1";

/** The Worker's bindings, as declared in `cloudflare.config.ts`. */
export interface Env {
  DB: D1Database;
  /** Only in production, and only once `LOGIN_EMAIL_SENDER` is set. */
  EMAIL?: SendEmail;
}
