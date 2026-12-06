# Deployment

This guide tells you how a change reaches production, and how to set up optional features the first time.

## How a deploy works

A push or merge to `main` deploys both parts through Cloudflare's GitHub integration. There are no GitHub Actions.

| Part | Source | Cloudflare build |
|---|---|---|
| Frontend and `functions/` | root | Pages: build `npm run build`, output `dist` |
| Worker | `worker/` | Workers Builds, root directory `worker/` |

The Worker deploy command is `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`.

- The pre-commit hook is the only test gate. Run the checks before you push.
- Pages and the Worker deploy independently. Keep each API change backward compatible.
- The agent does not deploy. It runs on your computer.

## Migrations

The Worker build applies new migrations before the new code is live. Each migration runs once. If one fails, the old
Worker continues to serve.

- Keep migrations additive, so the old Worker still runs against the new schema.
- Before a destructive migration (a drop, a rebuild or a data rewrite), record a restore point:
  `cd worker && npx wrangler d1 time-travel info DB`.
- A build that fails with Cloudflare API code 971 or 7403 is a temporary error. Wait one minute and run it again.
- To apply a migration by hand: `cd worker && npx wrangler d1 migrations apply DB --remote`.

## Secrets

The [configuration tables](architecture.md#configuration) list each variable.

- Set Pages variables for production and preview.
- Set a Worker secret with `cd worker && npx wrangler secret put <NAME>`.
- `INGEST_TOKEN_PHONE` and `INGEST_TOKEN_PHONE_NEXT` are optional Worker secrets for the iPhone app. They work only on
  a short list of `/ingest/*` routes. Use `_NEXT` to rotate (steps in [indexing](agents/indexing.md)). The check costs
  one string compare per request.

## First rollout: album sharing

There is no default owner. An album with no owner is visible to nobody. Follow this order.

1. Set the Pages variables `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`. Set `OWNER_EMAIL` in `agent/.env`.
2. Merge. Wait for both deploys. The site can answer 401 until the Pages deploy ends.
3. Run `cd worker && npm run backfill-owner` once. It gives your email to albums and people with no owner.
4. Update and restart the agent.
5. Set up invite-only access (below). Do not open Access to every Google account.

`backfill-owner` is safe to run again. `-- --dry-run` prints the SQL. `-- --local` uses the local D1.

## First rollout: invite-only access

The Access group is the only login gate. This order prevents that you lock yourself out. Never put real addresses in
the repository.

1. In Zero Trust, create the Access group `pixdex-approved`. Add two emails: the admin and the one person with a share.
2. Create a Turnstile widget for the site. Set the Pages variables `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET`.
3. Create an Access application with a Bypass policy for `/enroll` and `/api/enroll` only.
4. Create an API token with one permission: "Access: Organizations, Identity Providers, and Groups Write".
5. Set the Worker secrets `ADMIN_EMAIL` (the agent's `OWNER_EMAIL`), `CF_API_TOKEN`, `CF_ACCOUNT_ID` and
   `CF_ACCESS_GROUP_ID`.
6. Merge.
7. Run `cd worker && npm run seed-access -- --dry-run`. The output must list exactly the two addresses of step 1.
8. Run `npm run seed-access`.
9. Change the PixdeX Access policy to Allow: group `pixdex-approved`.
10. Verify: an account outside the group is blocked. Enroll, approve on `/admin/access`, sign in, then revoke.

- `seed-access` reads the remote D1 and writes `access_requests` only. It refuses if there are not two distinct
  addresses. `-- --local` uses the local D1. The command was not tested from end to end.
- After the rollout, send six enroll requests in one minute from one address. The sixth must get 429.
- Behaviour and known races: [access note](agents/access.md#invite-only-access).

## First rollout: known personalities

1. Merge.
2. In `agent/`, run `known-check`, then `build-known-gallery`. A person needs at least 3 openly licensed photos.
3. Run `backfill-known --dry-run`. It writes nothing and prints counts, scores and sample face ids.
4. If necessary, change `KNOWN_THRESHOLD` (0.6) and `KNOWN_MARGIN` (0.05) in `agent/src/known/matcher.ts`.
5. Run `backfill-known`.
6. In a browser, check the People filter on Search and Timeline, in light and dark mode.

Later use, R2 backup and a new computer: [known personalities](../agent/known/README.md). During step 5, watch the CPU
time of `/ingest/faces/embeddings`. If it is near 10 ms, add `--page-size <n>` (1 to 100).

## After specific migrations

| Migration | Action |
|---|---|
| `0020_species.sql` | Deploy first. Then run `backfill-species --limit 200` and check D1 cost before a full run |
| `0025_photo_place.sql` | Run `backfill-places` ([indexing](indexing.md)) |
| `0026_camera_local_time.sql` | It rewrites `photos.date_time`. Before merge, pause the indexer and record a restore point |

For `0026`: until the new code is live, some times can show 5.5 hours late. Update the agent before you index again.

## One-off cleanup: old header images

Header images are no longer in R2. After both deploys end, you can delete the `hero/` folder of the
`pixdex-thumbnails` bucket in the Cloudflare dashboard.

> [!CAUTION]
> Delete only the `hero/` prefix. The bucket also holds thumbnails, face crops and the known gallery backup.
