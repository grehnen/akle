# Development and operations

Domain terms are in [GLOSSARY.md](../GLOSSARY.md), decisions in [adr/](adr/), the committed data in [data/README.md](../data/README.md), and opening and closing accounts, data requests, abusive players and the preview database in the [maintainer runbook](runbook.md).

## Development

Needs the Bun version in `package.json` (`packageManager`, which `bun run bun-version:check` requires to equal the exact `@types/bun` version) and the Node version in `.node-version`: the Cloudflare Vite plugin and the `cf` CLI load `cloudflare.config.ts` with Node, because it can't load on Bun.

```sh
bun install
bun run dev      # Vite dev server
bun run test     # the tests, with the test files in parallel
bun run check    # every required check, as CI runs them
```

Run the whole suite with `bun run test`, not `bun test`: `bunfig.toml` can't turn on `--parallel`, so only the script has it. `bun test <file>` is fine for a single file.

The dev server runs the Worker locally with a local D1 database under `.cloudflare/state/`. Before trying the API there, apply the migrations to it with `bunx cf d1 migrations apply <production database ID> --local` (the ID is in [`src/server/databases.ts`](../src/server/databases.ts)). The tests need none of this: they run the API against in-memory SQLite with the same migrations. Global stats have launched, so _Gå med_ and Global statistik show everywhere. `GLOBAL_STATS_LAUNCHED` in [`src/globalStats/launch.ts`](../src/globalStats/launch.ts) is the launch switch: set to false, they show only on the dev server and on PR previews.

`bun install` points Git at [`.githooks/`](../.githooks/), whose `pre-push` hook runs the quick checks (format, lint, typecheck, tests) before every push.

### Logging in locally

Accounts are always open on the dev server. Apply the migrations as above, open `http://localhost:<port>/konto` (login refuses `127.0.0.1`) and ask for a code with any address. No email is sent: the code is printed in the terminal that runs `bun run dev`, as `[akle-login-stand-in] Login code: 1234 5678`. Passkeys made there work only on `localhost`.

## Deployment

Åkle is one Cloudflare Worker, `akle`. It serves the pages and assets statically, and runs code only for the API under `/api/*`: results and leaderboards ([ADR 0009](adr/0009-results-api-on-the-worker-with-d1.md)) and accounts ([ADR 0010](adr/0010-optional-accounts-own-a-player.md)). Its server code is in [`src/server/`](../src/server/). [`cloudflare.config.ts`](../cloudflare.config.ts) configures it, and the [`cf` CLI](https://developers.cloudflare.com/cf/) builds and deploys it. `vite build` writes the Worker's Build Output to `.cloudflare/output/`. [`public/_headers`](../public/_headers) sets the caching: hashed files under `/assets/` (graph version data included) are `immutable`, and the pages (`index.html`, `fri.html` served at `/fri`, `resplan.html` served at `/resplan`, `integritet.html` served at `/integritet`, `konto.html` served at `/konto`, the account's tabs in `konto/`, and `profil.html` served at `/profil`) are `no-cache`. `bun run headers:check` checks the build against it.

[CI](../.github/workflows/ci.yml) runs the required checks on every PR and every push to `main`, then:

- **Database migrations:** the API stores results in D1. Production has its own database, and every PR preview shares a second one; both are bound by ID from [`src/server/databases.ts`](../src/server/databases.ts). Each deploy job applies [`migrations/`](../migrations/) to its database first (`cf d1 migrations apply`), and a failed migration stops the deploy. Migrations only add, so the Worker already live keeps working: removing a column takes two deploys. If two PRs both change the schema, [reset the preview database](runbook.md#resetting-the-preview-database). Both deploy tokens need D1 edit permission ([ADR 0005](adr/0005-separate-preview-cloudflare-token.md)).
- **Production:** a push to `main` deploys the build that passed the checks to `akle.grehn.net`. Production deploys run one at a time, in order, and are never cancelled. A deploy is skipped when `main` has already moved on, so a slow older run can't roll production back.
- **Previews:** every PR from a branch in this repo gets a public Workers Preview named `pr-<number>` on `workers.dev`, linked from the PR as a deployment to the `preview` environment. `workers.dev` sends `X-Robots-Tag: noindex`, and `_headers` adds it too. [Preview cleanup](../.github/workflows/preview-cleanup.yml) deletes the preview when the PR closes.
- **Schedule extension:** a [quarterly workflow](../.github/workflows/schedule-extension.yml), also runnable by hand (with a dry-run option) from the Actions tab, opens or updates the PR that extends the schedule when fewer than 2 years (730 days) of trips are left, and turns on its auto-merge under 1 year (365 days). The required runway check fails under 100 days, blocking other PRs until the extension merges. See [data/README.md](../data/README.md#runway-bun-run-runwaycheck-and-bun-run-scheduleextend).
- **Forks:** PRs from forks run the checks only. They get no preview and no secrets, and no workflow uses `pull_request_target`. Dependabot PRs deliberately get no preview either: they get no environment secrets, and their checks still run.

## Accounts

### Logging in on a preview

Accounts are open on every PR preview, but previews never send email. A preview keeps each code, without the address, in the preview database, so only someone with D1 access can log in. Ask for a code on the preview's `/konto`, then read it, from the repo root and signed in to Cloudflare with `cf`:

```sh
database="$(bun --eval 'import { DATABASE_IDS } from "./src/server/databases.ts"; console.log(DATABASE_IDS.preview)')"
bunx cf d1 query "$database" --sql "SELECT code, datetime(sent_at / 1000, 'unixepoch') AS sent_utc
FROM preview_login_outbox ORDER BY sent_at DESC LIMIT 5;"
```

All previews share the database, so accounts made on one exist on the others. Sessions and passkeys don't carry over, as each preview has its own hostname. The table is made by the first code sent, and codes over an hour old go when the next one is sent.

`bun run stand-ins:check` fails if the code that prints or keeps login codes is in the built Worker. It must pass on every production build, and fails on a preview's.

### Opening accounts

`LOGIN_EMAIL_SENDER` in [`src/accounts/loginEmailSender.ts`](../src/accounts/loginEmailSender.ts) is the switch. While it is `null`, accounts are closed in production: no icon leads to them, `/konto` says so, and the Worker has no email binding. The steps for [opening](runbook.md#opening-accounts) and [closing](runbook.md#closing-accounts) them are in the runbook.

## Rollback

**By default, revert the commit** (`git revert`, through a PR) and let the pipeline deploy `main` again. This keeps `main` and production the same.

**Instant rollback is for emergencies only**, when production is broken and a revert would take too long. Find the last good version (each deploy is tagged with its short commit SHA), then deploy it:

```sh
bunx cf workers versions list --worker-id akle
bunx cf workers deployments create --worker akle --strategy percentage \
  --versions '[{"version_id":"<VERSION_ID>","percentage":100}]'
```

The Cloudflare dashboard (Workers → `akle` → Deployments) can do the same. Then revert or fix the commit on `main`, because the next push to `main` deploys over the rollback.

**A rollback restores the Worker, never the database.** Migrations only add, so an older Worker still works with the newer schema.

A Worker from before accounts knows nothing about them: signed-in devices look as if they had never joined until accounts are back. Their account and statistics are kept.

**Never roll back across a graph version already in effect.** If a graph version has started (today's trip number has reached its `startsAtTrip`, see [ADR 0004](adr/0004-versioned-graphs-keyed-by-trip-number.md)), never deploy a build from before that version was added: the trips that use it would break. Revert or fix forward instead.
