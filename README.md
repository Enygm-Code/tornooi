# The Zone Pinball Tournament

A web app for running a pinball tournament: players enter their scores on their phones, the standings update live, and a TV screen shows the scoreboard, the Spotlight and the podium.

- **Stack:** React + TypeScript (Vite) for the app, Hono for `/api/*` on Cloudflare Pages Functions, and Cloudflare D1 for the data.
- **Areas:** the player app at `/`, the admin area at `/admin` and the TV screen at `/tv`.
- **Languages:** English and Dutch. Each device picks its language and theme.
- **Notifications:** Web Push sends "your next round is free" and rare-achievement notifications.

## Requirements

- Node.js 22 or later and npm.
- A Cloudflare account on the free tier. You only need it to deploy.

## Local setup

```powershell
npm ci
npm run db:setup     # one time: creates the schema in the LOCAL D1 (.wrangler/state)
npm run db:seed      # adds the 14 Game Type templates and some Tables to the LOCAL D1
```

Create a `.dev.vars` file in the project root. It is git-ignored, so it is never committed:

```dotenv
EVENT_PASSWORD=local-event-pass
ADMIN_PASSWORD=local-admin-pass
```

Then build and run the app with the API:

```powershell
npm run build
npm run pages:dev    # http://127.0.0.1:8788 — app, API and local D1 together
```

For hot reload, also run `npm run dev` in a second terminal. Vite forwards `/api` requests to the Pages server on port 8788.

Both database scripts accept only `--local` and refuse every other argument. The remote database already has its schema, Game Types and Tables. Never run a schema change, a seed or a reset against it.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Starts the Vite dev server with hot reload. Needs `pages:dev` running for the API. |
| `npm run build` | Typechecks the app and the worker, then builds the app into `dist/`. |
| `npm run pages:dev` | Serves `dist/` and the `/api` functions on the local D1 at port 8788. |
| `npm test` | Runs the Vitest unit tests: rules, compute, i18n completeness, Web Push crypto and number formats. |
| `npm run test:api` | Runs the end-to-end API test against the local server (`pages:dev` must be running, local D1 seeded and no tournament present). It creates a test tournament and deletes it again. It refuses any URL that is not local. |
| `npm run typecheck` | Typechecks the app (`tsc -b`) and the worker (`tsconfig.worker.json`). |
| `npm run lint` | Runs oxlint on `src` and `functions`. |
| `npm run db:setup` | Creates the schema in the local D1. Run it once. |
| `npm run db:seed` | Adds the Game Type templates and Tables to the local D1. Safe to run again. |
| `npm run make:icon` | Regenerates `public/icon-192.png`. |

On Windows, run Vitest from a path with an uppercase drive letter (`C:\…`). A lowercase `c:` path makes Vitest fail to load its config.

## Secrets

| Name | Purpose |
| --- | --- |
| `EVENT_PASSWORD` | The fallback event password that players log in with. |
| `ADMIN_PASSWORD` | The fallback admin password. |

The app works like this:

- Once an admin changes a password in **Settings**, the app stores a PBKDF2 hash in D1, and that hash takes priority over the secret.
- The app generates its session-signing secret and its Web Push (VAPID) keys itself. It stores them in D1 once and never regenerates them.

Set the production secrets with `wrangler pages secret put EVENT_PASSWORD` and `wrangler pages secret put ADMIN_PASSWORD`, or in the Cloudflare dashboard. Never put a password in the repository.

## Deployment (Cloudflare Pages)

- **Build:** `npm run build` writes the output to `dist/`. The `/api` worker is `functions/api/[[path]].ts`.
- **Configuration:** `wrangler.toml` sets the compatibility date (2026-11-19) and binds the existing shared D1 database. The binding is `tournament`, the database is `tournament` and its id is `0e557785-3b80-45ae-b830-28ef94e12f49`.
- **Pages project:** it needs that same D1 binding and the two secrets.
- **Command:** `npx wrangler pages deploy dist`.

**Never deploy to production without the owner's explicit approval.** Before a deploy, explain what will change and what the risks are. Deploys never touch the database schema or its data.

## Project layout

```
functions/api/[[path]].ts   Pages Function: hands /api/* to Hono (with waitUntil)
src/server/                 API routes, auth, the state snapshot, achievements, Web Push, background work
src/shared/                 pure rules shared by server and UI: scoring, standings, next round, formats, game types
src/app/, src/components/   React context (data polling, language, theme, toasts) and UI building blocks
src/pages/                  player, admin and TV pages
src/i18n/                   EN/NL dictionaries, one per area
db/schema.sql               the existing schema (local setup only)
scripts/                    local DB setup and seed, the API test, the icon generator
docs/DECISIONS.md           decisions where the spec left room
```
