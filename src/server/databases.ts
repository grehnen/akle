/**
 * The D1 databases the Worker binds, by ID: production has its own, and every PR preview shares
 * the other. Both are created by hand in the EU jurisdiction, which can't be changed later.
 * Read by `cloudflare.config.ts` (under Node) and by CI's migration steps, so keep it plain data.
 */
export const DATABASE_IDS = {
  production: "73b4a857-f191-4409-b28b-f814be85b6ed",
  preview: "3d803cef-ac68-4575-a4ef-f3cbf1b96ac9",
} as const;
