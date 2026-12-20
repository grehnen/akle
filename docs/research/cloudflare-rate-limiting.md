# Cloudflare rate-limiting and abuse tools for a Worker API on the Free plan

Research for the question "Which rate-limiting tools Cloudflare offers a Worker API on the Free plan". This note records facts only. Akle's policy decisions are made elsewhere.

- **Researched:** 2026-12-20, from Cloudflare's own documentation (raw `index.md` of each docs page, so tables are not paraphrased by a summarizer).
- **Not merged:** this file lives on the branch `research/cloudflare-rate-limiting` only.
- **Context:** the `akle` Worker is deployed with `cloudflare.config.ts` on the custom domain `akle.grehn.net` (so a Cloudflare zone exists), with `workersDev: true` and `previewUrls: true`. Observability is off. Players are identified by an anonymous UUID header; the server stores only its SHA-256.

## Summary table

| Tool                                         | On Free plan?                                                  | Key / characteristic                                        | Scope and accuracy                                                   | Periods                     | Limited request gets                                                                         | Extra cost                                          | Stores or logs IPs?                                                              |
| -------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------- |
| Workers Rate Limiting binding (`ratelimits`) | Not stated on the docs; community answer says yes (see caveat) | Any string you pass, e.g. the hashed player ID              | Per Cloudflare location, approximate, eventually consistent          | 10 s or 60 s                | Nothing automatic: `limit()` returns `{ success: false }` and the Worker builds the response | None documented                                     | Not stated; if you key on player ID no IP is involved                            |
| WAF rate limiting rules                      | Yes: 1 rule                                                    | IP only (+ the colo ID, added implicitly)                   | Per data center (shared only between data centers of one location)   | Count 10 s, mitigation 10 s | Default `429`; Block can set a custom 400-499 code and body of up to 30 KB                   | None documented                                     | IP is the only key; Security Events show IPs for up to 31 days (sampled on Free) |
| Turnstile                                    | Yes: free, unlimited challenges, 20 widgets                    | Not a rate limiter; verifies a token per request or session | Token valid 300 s, single use, reuse detection eventually consistent | n/a                         | Your Worker decides; `siteverify` returns `success: false`                                   | Free                                                | Processes client IP and other signals; `remoteip` on `siteverify` is optional    |
| Bot Fight Mode                               | Yes (Free plan feature)                                        | Whole domain; not configurable                              | Per request, heuristics                                              | n/a                         | A computationally expensive challenge                                                        | Free                                                | Sets a `__cf_bm` cookie                                                          |
| Durable Object counter (DIY)                 | Yes, SQLite-backed only                                        | Anything (per-player object)                                | Strict, single global object per key                                 | Anything you code           | Whatever you code                                                                            | Free tier: 100,000 requests/day and 13,000 GB-s/day | None unless you store them                                                       |
| D1 counter (DIY)                             | Yes                                                            | Anything                                                    | Strict if you use atomic SQL                                         | Anything you code           | Whatever you code                                                                            | Free tier: 100,000 rows written/day                 | None unless you store them                                                       |

## 1. Workers Rate Limiting binding

Source: [Workers Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) (page modified 2026-11-12); [changelog "Rate Limiting in Workers is now GA"](https://developers.cloudflare.com/changelog/post/2025-09-19-ratelimit-workers-ga/) (2025-09-19).

**Configuration** (wrangler config; Wrangler 4.36.0 or later):

```jsonc
"ratelimits": [
  { "name": "MY_RATE_LIMITER", "namespace_id": "1001",
    "simple": { "limit": 100, "period": 60 } }
]
```

- `namespace_id`: a string holding a positive integer, unique within the account. Bindings with the same `namespace_id` share counters per key within each location, including across Workers.
- `simple.limit`: threshold per period, per Cloudflare location.
- `simple.period`: "Must be either `10` or `60`" seconds. `simple` is the only supported type.
- Status: GA since 2025-09-19 ("stable and recommended for all production workloads"). The older `unsafe` binding keeps working.
- `delta` (weighted requests): optional positive integer, default `1`. Added by the changelog entry "Count weighted requests with the Rate Limiting binding API in Workers" (2026-11-04). Needs Wrangler 4.157.0 or later for local development and `@cloudflare/workers-types` 5.20261106.1 or later for types.

**Call and result:** `const { success } = await env.MY_RATE_LIMITER.limit({ key })`. The decision uses the count before the call: a call succeeds while the count is below the limit, even if its `delta` takes the count past it, and a call that returns `success: false` does not add to the count. The binding returns only `success`; the Worker writes the response itself (the docs example returns status 429).

**Keying:** `key` is "any string of your choosing". The docs recommend stable identifiers such as API keys, user IDs, tenant IDs, URL paths or query parameters, and say "It is not recommended to use IP addresses or locations", because many users share them. A player UUID (or its hash) is therefore a documented, recommended key. A common pattern is actor ID plus resource.

**Scope and accuracy** (quotes from the docs):

- "Rate limits that you define and enforce in your Worker are local to the Cloudflare location that your Worker runs in", and counts "do not combine into one worldwide limit".
- "The Rate Limiting API provides an approximate limit. Counts are eventually consistent." Requests can exceed the limit within a location. For example, with 30 per 10 s, a burst can return more than 30 `success: true`.
- Each check uses a locally cached count and `await` does not wait for synchronization.
- For one strict limit across locations, the docs point to a Durable Object limiter.

**Free plan and cost:** the binding page does not mention plans or pricing, and neither does the Workers pricing page or the Workers limits page (searched for "rate limit"). The only statement I found that it works on the Free plan is a Cloudflare Community answer found through search ([thread](https://community.cloudflare.com/t/are-workers-rate-limiting-api-bindings-free-on-the-workers-free-plan/971323), not fetched because the site returned 403 to automated clients; I know only the search-result summary). That is a secondary source, so treat Free availability as **probable but unconfirmed by the primary docs**. A deploy to the Free plan would settle it.

**Logging and IPs:** the page says nothing about IPs. Bindings are "not currently visible in the Cloudflare dashboard". The docs suggest Workers Observability (Workers Logs, Traces) to see 429s, or Workers Analytics Engine for custom `rate_limited` events. With observability off and a player-ID key, nothing in the binding's own interface involves an IP. The Worker can still read the IP in `CF-Connecting-IP` (see section 7).

## 2. WAF rate limiting rules

Sources: [Rate limiting rules](https://developers.cloudflare.com/waf/rate-limiting-rules/) (page modified 2026-12-18); [Rate limiting parameters](https://developers.cloudflare.com/waf/rate-limiting-rules/parameters/) (2026-11-27); [Request rate calculation](https://developers.cloudflare.com/waf/rate-limiting-rules/request-rate/) (2026-04-16); [Error 1015](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1015) (2026-05-14).

**Free plan limits** (Availability table, raw page):

| Feature                    | Free                                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------- |
| Number of rules            | 1                                                                                                     |
| Fields in rule expression  | Path, Verified Bot                                                                                    |
| Counting characteristics   | IP                                                                                                    |
| Custom counting expression | No                                                                                                    |
| Counting model             | Number of requests                                                                                    |
| Action behavior            | Perform action during the mitigation period (no throttling; throttling with Block is Enterprise only) |
| Counting period            | 10 s (Pro: up to 1 min; Business: up to 10 min)                                                       |
| Mitigation timeout         | 10 s (Pro: up to 1 h; Business: up to 1 day)                                                          |
| Cache exclusion            | No                                                                                                    |

Pro gets 2 rules and Business 5. Keying on headers, cookies, query or a custom field requires Enterprise Advanced Rate Limiting. **A header such as the player ID cannot be a counting characteristic on Free.** Free also cannot match on request headers in the rule expression (fields are Path and Verified Bot only).

Note: an automated summary of this page (WebFetch) mis-assigned the columns and reported "2 rules, up to 1 min" for Free; the raw page table above is the authoritative reading.

**Scope and accuracy:**

- Counters are "not shared across data centers", except data centers associated with the same geographical location. "Cloudflare does not support global rate limiting counters across the entire network."
- Every rule implicitly includes the data center ID (`cf.colo.id`) as a characteristic.
- "There may be a delay of up to a few seconds between detecting a request and updating rate counters", so excess requests can still reach the Worker.
- Some Workers subrequests to the same zone are counted as separate requests.

**What a limited request gets:** default action response is HTTP `429`. With the Block action the status code (400-499), content type (`application/json`, `text/html`, `text/xml`, `text/plain`) and body (up to 30 KB) can be customized. The Cloudflare error page for this case is error 1015. Since 2026-03-12 error 1015 carries `Retry-After: 30` (all plans); a value set by the rule takes precedence. Challenge actions are also available (Managed, JS, Interactive); on Free they cannot have a duration and always throttle.

**Applies to which hostnames:** WAF rules live in a zone you own, so they cover the custom domain or routes of that zone. A `workers.dev` hostname (including Preview and Version URLs) is on a Cloudflare-managed zone; the workers.dev docs state that settings in your own zone "only affect your zone" (page: [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/), 2026-11-06, which says this about Browser Integrity Check). Inference, not stated for rate limiting rules: with `workersDev: true`, `/api/*` would also be reachable on `akle.workers.dev` outside any zone rule. Same-zone Worker-to-Worker subrequests also skip WAF custom and managed rules ([Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/), 2026-12-16).

**Cost:** the Availability table lists it per plan with no metered fee for Free. The older usage-billed product is documented as "no longer available".

**IPs and cookies:**

- IP is the only counting characteristic on Free, so the edge keeps a per-IP counter for the period. The docs do not say how long or in what form.
- Blocked requests become Security Events. On Free the dashboard shows "Sampled logs only", with retention "Up to the last 31 days" ([Security Events](https://developers.cloudflare.com/waf/analytics/security-events/), 2026-10-02). Top events by source include IP addresses.
- The `_cfuvid` cookie is set only if a rule uses `cf.unique_visitor_id` ("IP with NAT support"), which is Business or higher. `__cfruid` belongs to the previous rate-limiting version ([Cloudflare cookies](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/), 2026-11-10).

## 3. Turnstile

Sources: [Turnstile overview](https://developers.cloudflare.com/turnstile/) (2026-08-14); [Plans](https://developers.cloudflare.com/turnstile/plans/) (2026-12-01); [Validate the token](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) (2026-12-01); [Turnstile Privacy Addendum](https://www.cloudflare.com/turnstile-privacy-policy/) (last updated June 18, 2025).

- **Free plan:** yes. Price "Free", "Unlimited challenges (traffic or verification requests)", up to 20 widgets per account, 10 hostnames per widget, 7 days of analytics. Not on Free: Turnstile in China, any-hostname widgets, Ephemeral IDs, off-label. "Turnstile can be used independently without requiring other Cloudflare services."
- **What it is:** a CAPTCHA alternative that verifies a visitor looks human. It is not a rate limiter and has no request counting.
- **Flow:** the widget (Managed, Non-interactive or Invisible) yields a token; the server calls `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` with `secret`, `response`, and optional `remoteip` and `idempotency_key`. The widget alone protects nothing.
- **Token properties:** valid 300 s, intended for single use. Replay yields `timeout-or-duplicate`, but reuse detection is eventually consistent (SLO: reject at least 99% of repeats received 5 s or more after the first validation). Concurrent or closely spaced validations of the same token may succeed.
- **Keying:** none. Tying a token to a player means your Worker stores or checks it. Ephemeral IDs (a per-visitor ID for fraud detection) are Enterprise only.
- **Limited request gets:** nothing automatic; the Worker rejects when `success` is false.
- **IPs and privacy:** the Addendum says Turnstile processes "client IP address, TLS Fingerprint, User-Agent Header and Sitekey and associated origin", and that Cloudflare "does not have the ability to directly identify any individuals" from them. Cloudflare is a processor for bot detection on the operator's behalf, and a controller for the signals it processes to improve Turnstile ("legitimate interests"). It refers to the Cookie Policy for cookies. Sending `remoteip` to `siteverify` is optional.

## 4. Bot Fight Mode

Sources: [Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/) (2026-08-03); [Bots Free plan](https://developers.cloudflare.com/bots/plans/free/).

- Free plan: yes ("All Free customers"). One toggle for the whole domain.
- Detects "simple bots from cloud hosting providers and headless browsers" and issues "a computationally expensive challenge". It is "applied to all traffic across a domain", cannot be customized through WAF custom rules, and cannot be skipped with WAF rules (Super Bot Fight Mode, Pro and up, supports skip rules).
- The docs warn it "may challenge API or mobile app traffic". A challenge is a page or script flow built for navigations (inference: a plain `fetch` to `/api/*` would not complete it), so legitimate API calls could fail. It is not a rate limiter.
- Cookie: `__cf_bm` is placed on end-user devices for sites using Bot Management or Bot Fight Mode. It is generated per site and "does not correspond to any user ID" in the customer's application ([Cloudflare cookies](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/)).
- Events appear in Security Events labelled "Bot Fight Mode".

## 5. DIY limiters on Durable Objects or D1

Sources: [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) (2026-12-11); [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/) (2026-11-13); [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) (2026-10-30); [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) (2026-12-17).

**Durable Objects** (the docs' recommendation for a strict global limit):

- Free plan: only SQLite-backed Durable Objects.
- Free allowances: 100,000 requests/day and 13,000 GB-s/day duration. Daily limits reset at 00:00 UTC, and "further operations on your Durable Objects may fail with an error" past them.
- Limits: 100 classes per Free account; storage 5 GB per account, 1 GB per object.
- Strict limit: route all requests for a key (e.g. a player ID or a global key) to one object and check and update its counter together. The limiter's own latency and the single-object throughput limit apply. Every check is a Durable Object request against the 100,000 daily allowance.

**D1:**

- Free: 5 million rows read/day, 100,000 rows written/day, 5 GB storage, 10 databases. On exceeding daily limits "you will not be able to run queries against D1" (this would also take the game's own D1 reads and writes down).
- A counter table costs at least one row write per checked request (more if indexed), competing with the daily write allowance used for game data. Atomic SQL (`INSERT ... ON CONFLICT DO UPDATE ... RETURNING`) gives a strict count within one database.
- Neither stores IPs unless the code writes them.

**Free-plan Worker budget:** Free allows 100,000 Worker requests per day per account, after which Cloudflare returns error 1027 (fail closed) or bypasses the Worker (fail open) ([limits](https://developers.cloudflare.com/workers/platform/limits/)). Static asset requests are "free and unlimited". Requests the WAF blocks before they reach the Worker would not run it. I did not find a page stating that WAF-blocked requests are excluded from Worker billing; this follows from WAF running ahead of the Worker.

## 6. Other items seen

- **WAF custom rules** (Free tier), Super Bot Fight Mode, IP access rules, and Browser Integrity Check exist but were not investigated in depth. Browser Integrity Check always runs on `workers.dev` hostnames and can return error 1010 to clients with default library user agents.
- **API Shield, Advanced Rate Limiting, Bot Management:** Enterprise-only features. Not relevant to the Free plan.

## 7. IP handling summary

| Place                         | IP involved?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workers Rate Limiting binding | Only if your key is the IP. Docs recommend not to. Nothing else documented.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| WAF rate limiting rule (Free) | Yes, always: IP is the only characteristic. Hits show in Security Events (sampled, 31 days).                                                                                                                                                                                                                                                                                                                                                                                                      |
| Turnstile                     | Cloudflare processes client IP and other signals; optional `remoteip` on `siteverify`.                                                                                                                                                                                                                                                                                                                                                                                                            |
| Bot Fight Mode                | Cloudflare uses its own signals; blocked or challenged requests show in Security Events.                                                                                                                                                                                                                                                                                                                                                                                                          |
| Worker code                   | `CF-Connecting-IP` is passed to the Worker. A **Remove visitor IP headers** Managed Transform strips `cf-connecting-ip`, `x-forwarded-for` and `true-client-ip` from requests sent to the origin ([Managed Transforms](https://developers.cloudflare.com/rules/transform/managed-transforms/reference/), 2026-09-24; [HTTP headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/)). Whether it applies to a Worker acting as the origin on the Free plan is not stated. |
| Cloudflare's own edge         | Cloudflare receives every request's IP as a processor in any case. Its general processing is outside this note.                                                                                                                                                                                                                                                                                                                                                                                   |

## 8. Bottom line (facts only, no policy)

1. Of the Cloudflare-native tools, only the **Workers Rate Limiting binding** can key on the player ID (any string), has a 10 s or 60 s period, and needs no IP. It is per location, approximate and eventually consistent, and it only returns `success` (the Worker builds the 429). Its Free-plan availability is not confirmed by the primary docs.
2. **WAF rate limiting rules on Free** are the least flexible: 1 rule, IP as the only characteristic, 10 s period and 10 s mitigation, path-only expression fields, per data center. They need the custom domain's zone and do not cover `workers.dev` URLs. They key on IP by construction.
3. **Turnstile** is free and unlimited and stops scripted clients, not rate. It processes IPs at Cloudflare. Tokens are 300 s single-use, so per-request use needs a fresh token each time, or the Worker has to remember a verified player.
4. **Bot Fight Mode** is free but not configurable and may challenge `fetch` calls to the API.
5. A **strict, global** limit needs a **Durable Object** (Free plan: SQLite-backed, 100,000 requests/day) or a **D1** counter (Free: 100,000 row writes/day shared with game data).
6. The Worker-level Free budget of 100,000 requests/day per account is itself a limit that heavy abuse could exhaust, regardless of which limiter is used.
