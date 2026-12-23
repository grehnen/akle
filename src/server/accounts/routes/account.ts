import { json } from "../../http";
import type { Route } from "../../route";
import { readAccount } from "../accounts";

export const accountRoutes: Route[] = [
  {
    method: "GET",
    path: /^\/api\/account$/,
    access: "session",
    handle: async ({ db, session, receivedAt }) => json(await readAccount(db, session, receivedAt)),
  },
];
