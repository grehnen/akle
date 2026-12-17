# PR previews deploy with a second Cloudflare token, in a `preview` environment

Production deploys use a Cloudflare API token scoped to _Workers Scripts: Edit_, stored in a GitHub `production` environment limited to `main` ([#17](https://github.com/grehnen/akle/issues/17)). A preview per same-repo PR has to deploy from the PR's branch, which `production` won't hand its secret to, so previews get their own `preview` environment with no branch restriction and a second token with the same scope. We chose a second token over lifting `production`'s branch limit, so production deploys still only happen from `main`, and so the preview token can be revoked on its own.

## Consequences

- _Workers Scripts: Edit_ covers every Worker on the account, so the preview token can edit the production Worker too. We accept this risk: the environment keeps forks away from it (PR workflows run on `pull_request`, never `pull_request_target`), but anyone who can push a branch to the repo can use it.
- Dependabot PRs get no environment secrets, so they get no preview. This is deliberate: their checks still run, and we don't hand Dependabot a token that can edit production.
- There are two tokens to rotate instead of one.
- Both tokens also get _D1: Edit_, so CI can run migrations ([ADR 0009](./0009-results-api-on-the-worker-with-d1.md)). It covers every database on the account, so the preview token can reach production results directly. We accept this too: that token could already deploy code bound to the production database.
