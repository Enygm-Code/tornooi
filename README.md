# Tornooi

Responsive pinball tournament app built with React, TypeScript, Vite, Cloudflare Pages Functions, and D1.

## Local development

Requirements: Node.js 22 or later and npm.

```powershell
npm ci
npm run db:setup
npm run build
npm run pages:dev
```

`npm run db:setup` is a one-time local initialization. It passes Wrangler's `--local` flag and refuses remote arguments. Do not run it again against an already initialized local database. The production D1 database and its schema must not be changed by this command.

For frontend hot reload, run `npm run dev` in a second terminal. The Vite development server proxies `/api` requests to the local Pages server on port 8788.

For local login, create an ignored `.dev.vars` file in the project root:

```dotenv
EVENT_PASSWORD=replace-with-a-local-event-password
ADMIN_PASSWORD=replace-with-a-local-admin-password
```

Never commit passwords or secrets. Production credentials belong in Cloudflare Worker secrets.

## Checks

```powershell
npm test
npm run lint
npm run typecheck
npm run build
```

## Cloudflare Pages

The Pages build output is `dist`. `wrangler.toml` is configured for the existing shared D1 database (`0e557785-3b80-45ae-b830-28ef94e12f49`) with the `tournament` binding. The production Pages project must also have this D1 binding and the `EVENT_PASSWORD` and `ADMIN_PASSWORD` fallback secrets configured. Set password secrets in Cloudflare; never put credentials in the repository.

Do not run remote schema setup, migrations, or seed operations. The existing production database and its structure/data are authoritative. Reuse the `session_secret` and `vapid_keys` already stored in `app_config`; never regenerate them.

After local checks pass and the deployment scope has been reviewed, build and deploy with:

```powershell
npm run build
npx wrangler pages deploy dist --project-name tornooi
```

The Pages project may also deploy automatically when its connected production branch is updated. Confirm its production D1 binding and secrets before pushing to that branch.
