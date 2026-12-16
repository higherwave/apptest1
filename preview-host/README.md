# Current work preview host

Harmonic's Current work keeps uploaded design versions in a private Blob store and shows them only through this small app, deployed as its own
Vercel project on its own registrable domain. The app's sign-in cookies cover the app's parent domain and its `vercel.json` sets headers on
every response, so uploaded pages must never be served from the app's project or under its domain.

The code is `../server/current-work-serve.ts` (the same code the app's tests run), bundled with this folder's packages by `build.mjs` into one
function (Vercel's Build Output API). Nothing else of the app is installed or deployed here.

## Set it up (once)

1. **Vercel:** Add New, then Project, and import the same repository again under a new name (for example `apptest1-previews`).
   Root Directory: `preview-host`. Framework: Other. Keep the install and build commands from `vercel.json`.
2. **Blob:** on the `current-work` store's page, connect this project (Production). That adds `BLOB_READ_WRITE_TOKEN`.
3. **Database:** after the app's production build has applied migration 0111, run `node db/preview-role.mjs --yes` from the repo (with
   `db/.env.local`) in your own terminal. Paste the address it prints into this project as `PREVIEW_DATABASE_URL`. The role it signs in as
   can read only the link columns of `core.work_links`.
4. **Settings:** `CURRENT_WORK_PREVIEW_HOST` = this project's domain, host only (for example `apptest1-previews.vercel.app`);
   `CURRENT_WORK_APP_ORIGINS` = the app's address(es), space separated (for example `https://apptest1-eta.vercel.app`).
5. **Region:** Settings, Functions: the same region as the database (pdx1 for the demo).
6. Redeploy. Any request it cannot serve gets a plain 404; a request while the database or store is down gets a plain 503.

Then the app: set `CURRENT_WORK_STORE=blob` and `CURRENT_WORK_PREVIEW_URL=https://<this domain>`, and add `https://<this domain>` to
`frame-src` in the app's `vercel.json`, so its pages can show versions in frames.

## Builds

`vercel.json`'s `ignoreCommand` skips a build unless this folder or the three server files it bundles changed. Locally: `npm ci && npm run build`
here writes `.vercel/output/`.
