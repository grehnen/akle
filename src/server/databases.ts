/**
 * The D1 databases the Worker binds, by ID: production has its own, and every PR preview shares
 * the other. Both are created by hand in the EU jurisdiction, which can't be changed later.
 * Read by `cloudflare.config.ts` (under Node) and by CI's migration steps, so keep it plain data.
 *
 * TODO(#232): replace both placeholders with the real database IDs once the databases exist.
 * Until then a deploy fails, since no database has these IDs.
 */
export const DATABASE_IDS = {
  production: "00000000-0000-4000-8000-000000000232",
  preview: "00000000-0000-4000-8000-100000000232",
} as const;
