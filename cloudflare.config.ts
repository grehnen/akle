import { bindings, defineConfig, triggers } from "cf/config";
import { emailBindingSender } from "./src/accounts/loginEmailSender.ts";
import { DATABASE_IDS } from "./src/server/databases.ts";
import { SITE_URL } from "./src/siteUrl.ts";

const emailBinding = (isPreview: boolean) => {
  const sender = emailBindingSender(isPreview);
  return sender && { EMAIL: bindings.sendEmail({ allowedSenderAddresses: [sender.address] }) };
};

// One Worker: static pages and assets, plus the results API under /api/* (ADR 0009). Production
// runs on SITE_URL, one Preview per same-repo PR on workers.dev.
export default defineConfig({
  worker: ({ isPreview }) => ({
    name: "akle",
    compatibilityDate: "2026-10-23",
    domains: [new URL(SITE_URL).hostname],
    // `cf` defaults Preview URLs to off, so keep both Worker URL switches declarative. No
    // workers.dev URL for production: the zone's WAF rate limit doesn't reach it, so /api/* would
    // go unlimited there. Off on every deploy alike, since it's one setting for the whole Worker;
    // previews run on their Preview URLs, which are switched apart.
    workersDev: false,
    previewUrls: true,
    entrypoint: "./src/server/index.ts",
    // Only the API runs Worker code; pages and assets are served without invoking it.
    assets: { runWorkerFirst: ["/api/*"] },
    // A ceiling on CPU per request, so a runaway request can't run up the Workers Paid bill. The
    // largest itinerary replays in about 60 ms, and a full body of guesses in a few hundred.
    limits: { cpuMs: 1000 },
    env: {
      // All PR previews share one database, apart from production's.
      DB: bindings.d1({ id: isPreview ? DATABASE_IDS.preview : DATABASE_IDS.production }),
      // For login codes: production only, and only once accounts are open.
      ...emailBinding(isPreview),
    },
    // Daily at 03:00 UTC: expires players last seen more than 12 months ago (ADR 0009). Preview
    // uploads reject the field outright, so previews leave it out and never run expiry.
    ...(isPreview ? {} : { triggers: [triggers.scheduled({ schedule: "0 3 * * *" })] }),
    // The API logs nothing (no IPs, no player IDs), so every log and trace sink stays off.
    observability: {
      enabled: false,
      logs: { enabled: false, invocationLogs: false },
      traces: { enabled: false },
    },
    logpush: false,
  }),
});
