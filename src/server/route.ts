import type { GameContext, OpenContext, SessionContext } from "./requestContext";

type Handler<Context> = (context: Context, params: string[]) => Promise<Response>;

/** One method on one path. `access` says who the caller is found to be, and what is refused first. */
export type Route = {
  method: "GET" | "POST" | "PUT" | "DELETE";
  /** Matched against the whole path; capture groups are passed to `handle`. */
  path: RegExp;
} & (
  | {
      /** The game: the player ID or account header names the caller, and anyone may ask. */
      access: "game";
      /** 403 for an account, which manages its name and data through `/api/account`. */
      withoutAccount?: true;
      handle: Handler<GameContext>;
    }
  | {
      /** Accounts, before signing in: the session cookie isn't read. */
      access: "open";
      handle: Handler<OpenContext>;
    }
  | {
      /** Accounts: 401 without a live session cookie, or when `Akle-Account` names another account. */
      access: "session";
      /**
       * 400 without `Akle-Account`: for what a device sends of its own, which must never land in
       * an account another tab has signed in to since.
       */
      needsAccountHeader?: true;
      handle: Handler<SessionContext>;
    }
);
