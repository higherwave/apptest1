# Signal Flow: instructions for Claude Code

A research-to-requirements app (React + Carbon + a Hono API + Postgres). `README.md` has the layout, commands, environment variables
and sign-in model. `docs/RUNBOOK.md` is how to operate it; `docs/SETUP.md` is how to stand it up in a new environment. This file is
the working agreement: what to run, what never to do, and the traps that have already cost time.

## Before you call something done

    npm run check:all     # typecheck, API + database tests, design-system rules, token registry
    npm run e2e           # browser tests on an in-memory API (needs Chrome; CHROME_PATH to point at another)

CI (`.github/workflows/ci.yml`) runs the same on every push and pull request. Check an exit status explicitly: `tail` hides it.
After a push, confirm `GET /api/v1/health` reports `version` equal to the short commit SHA before saying it is live.

## The design system is enforced, not advisory

- `npm run validate:pages` runs the design-system rules over `src/`. No raw hex, `rgb()`, inline `style`, raw `px` (only `0` and
  `1px`), `<button>`, `<input>`, `<select>`, `<table>`; only components in `vendor/design-rules/pack/components.json` (Tabs, tables and Switch are allowed, decided 2026-11-18 and tested in the design-system repo: use the library's, never a raw `<table>`).
- Colors and type live only in `src/theme.scss` and `src/tokens.scss`. Everything else uses `var(--at-*)` and the `role()` mixin.
  `npm run check:tokens` keeps the registry (`vendor/design-rules/pack/tokens.json`) in step with `theme.scss`: change both together. It also fails on a token defined twice, `npm run check:contrast` checks the readable pairs in the registry, and the linter refuses hand-set `font-size`, `line-height`, `letter-spacing`, `font-family`, numeric `z-index`, an icon-only `Button` with no `iconDescription`, and namespace or default imports of `@carbon/react`. If nothing fits, add a type role or a layer token upstream; never override in a page. Which design system governs the app is `vendor/design-rules/pack/profile.json` (company-owned, synced); `design-rules.config.json` is this app's settings for the checks (the pack, what is checked and skipped, the theme) and its own list of components it chooses not to use, with reasons. The `design-rules` command and the server's rendered-page rules (`server/timbre-rules.ts`) both come from `@higherwave/design-rules`, pinned in `vendor/design-rules/packages`.
- `vendor/design-rules/` is a pinned copy from the design-system-mcp repo. Never edit it; change the rule upstream and run
  `npm run rules:sync`. `server/generated/base-packs.ts` (the packs a repo downloads from Harmonic) is written by that sync: never edit it either.
- Harmonic's slot previews (`src/previews/`, `preview/*.html`) are real bundles of each design system, run in frames sandboxed without same-origin
  and driven by `postMessage` (`src/previews/protocol.ts`). Keep them that way: no `allow-same-origin` outside development, nothing private in a
  message (sample data and token values only), and no fetches from a preview (its `vercel.json` policy is `connect-src 'none'`). A renderer follows
  its system's mapping in `vendor/design-rules`; change the mapping upstream, never only the drawing. Sample data must pass the slot's contract.
  A page pattern is drawn as the rules package ships it, never edited for a system: only its data (`PAGE_DATA`) is ours, bound with `bindPattern`.
- `.mcp.json` starts the local design-system MCP server (`design-rules`): `search_patterns` before building a page and `validate_page`
  before committing it answer from the pinned pack, the same answers `validate:pages` gives. `list_page_patterns` / `get_page_pattern` and
  `get_slot` give a page's slots with the Carbon components and imports that fill each: build new pages from those. Restart it after a sync.
  Every rule here is enforced (the profile sets no modes); `warn` and `off` exist for imported systems.

## API and types

`openapi/openapi.yaml` is written first and the tests check every route against it. After editing it run `npm run gen:api`;
`npm run check:api-types` fails if `src/api/schema.d.ts` is stale. Writes need an owner or editor; reads work as the read-only viewer.

## Teams

A team owns projects; a person has a role per team (`core.team_memberships`); workspace owners are leaders who see every team, read-only in teams
they are not in; the read-only demo viewer sees everything. Rules live in `server/teams.ts` and are enforced in the API, never only in screens:

- Any route that names a project, directly or through a theme, document, story or agent step, must start with `/projects/{id}`, `/themes/{id}`,
  `/specs/{id}`, `/stories/{id}` or `/agent-steps/{id}`: `withContext`/`withReadContext` then answer 404 to a caller outside the team and 403 to a
  write by someone who may only read. A route about something else goes in `NOT_ONE_PROJECT` in `server/teams.test.ts` with its reason. That test walks
  the API spec, so a forgotten route fails the build.
- A list or rollup of projects takes the caller's visible teams (`visibleTeamIds(ctx)`): `listProjects`, `listSpecs`, and every Platform Insights
  reader (`currentThemes(visible)`). Code that WRITES platform data keeps reading `CURRENT_THEMES` (all teams), or it would treat another team's themes as gone.
- `ctx.role` is the role for everything that is not about one project (owner = leader). A project's own role is `projectAccess()`.
- With `SSO_TEAM_GROUP_PREFIX` set, sign-in groups decide people's places in every team but the default (`server/team-groups.ts`, run from `memberFor`); the Teams page then refuses to edit those people.
- Migration 0036's triggers keep the default team in step with workspace memberships and new projects, so the previous code still works during a deploy.

## Workspaces (tenancy)

Each customer is a workspace; nothing is shared between them. Two locks, both tested in `server/tenancy.test.ts`:

- **The API checks** (team and project rules, `viewerOf` for launches) are the first lock, as before.
- **Row-level security** (migration 0047) is the second: every query a signed-in request makes runs as the restricted role `sf_app` with `app.workspace_id` set, in its own small transaction, so the database refuses another workspace's rows even if application code is wrong. In a handler, `getDb()` is always one workspace's view (it throws outside a request's workspace). `platformDb()` is the owner role that row-level security does not restrict: use it only for paths that act for no workspace (finding who the caller is, the scheduler, Slack's inbound calls, the unsubscribe link), and say why in a comment. Do not add to that list lightly.
- A new table with workspace data needs `workspace_id`, row-level security and the `workspace_isolation` policy (copy 0047's loop); a table that belongs to a person or to Slack goes in `NOT_IN_ONE_WORKSPACE` in the tenancy test with its reason. The test fails otherwise. A child table gets its workspace id from its parent with the `fill_workspace` trigger (migration 0046), so older code that omits it still works during a deploy.
- People are global (one person, several workspaces). A workspace sees only its own members; find or create a person by email with `core.user_id_for_email(...)`, never by reading `core.users` directly.
- Which workspace a request is for: `server/workspace-host.ts` (the subdomain under `WORKSPACE_BASE_DOMAIN`, else `WORKSPACE_SLUG`). Being signed in to one workspace never gets you into another. Sign-in across customer addresses is `subdomainSignIn` in `server/auth.ts`: the cookies belong to the parent domain, `BETTER_AUTH_URL` is the one fixed sign-in address, and only addresses under the base domain are trusted return addresses. `server/auth.subdomains.test.ts` proves the whole trip with a browser-like cookie jar and a control that fails without the shared domain: keep it passing. The client always sends a full return address (`src/auth/authClient.ts`). Names the platform keeps (`shared/reserved-slugs.mjs`) are mirrored in a database constraint; add a new one in both. `OPEN_EDITING` and `PUBLIC_VIEW` (the demo's settings) apply to the home workspace only (`isHome` in `server/context.ts`): a customer's workspace is never readable or editable without signing in, and `server/auth.subdomains.test.ts` keeps it so. A link in an email, Slack post or export is built with `baseUrlFor(db, env, workspaceId)` (`server/workspace-urls.ts`), never from `env.APP_URL` or `env.BETTER_AUTH_URL` directly: a customer's link must lead to its own address, not the fixed sign-in address.
- Connections are per workspace: Slack, Jira and Salesforce (read only, for Pulse's ARR; never write to it, and read only Account id, name and the ARR field) come from `core.workspace_integrations` (token encrypted with `SETTINGS_ENCRYPTION_KEY`, set with `node db/set-integration.mjs`), read through `integrationsFor` in `server/workspace-settings.ts`. The deployment's own `SLACK_BOT_TOKEN` and `JIRA_*` belong to its home workspace only (`WORKSPACE_SLUG`); any other workspace has no connection until it has its own row. Never read `env.SLACK_*` or `env.JIRA_*` in a handler: ask `integrations(workspaceId)`.
- Plans (`core.plans`, set with `node db/set-plan.mjs`): a workspace's AI cap is its own setting, else its plan's, else `AI_MONTHLY_BUDGET_USD` (`workspaceBudget` in `server/ai.ts`); `AI_PLATFORM_MONTHLY_USD` caps all workspaces together; a plan's `seats` limit refuses an invitation with 409 `seat_limit`. The restricted role may only read plans and workspaces.
- Not yet per workspace: company sign-in settings (`OIDC_*`, `SSO_*`), Slack's inbound calls (one signing secret, so the home Slack app), and a master usage view across workspaces.

## Security baseline

- **Headers.** `vercel.json` sets the content security policy and the other security headers on every page and answer; the API adds `nosniff` and a referrer policy itself. The policy allows only this site (no external scripts, fonts, images from other places except `https:` images such as profile pictures) and exactly one inline script, the landing page's, by hash. If `public/landing.html`'s inline script changes, `scripts/headers.test.mjs` fails: put the new hash in `vercel.json`. Do not add `'unsafe-inline'` to `script-src`; add a hash or move the script to a file. Do not load anything from another site without adding it to the policy on purpose.
- **Rate limits.** Costly routes (AI work, PDF exports, thumbnail captures, invitations, Slack codes, Jira tickets) carry `limited(kind, perMinute)` after their context middleware (counted per person in `core.rate_limits`; answers 429 `rate_limited` with `Retry-After`; a counting failure lets the request through). A new route that spends money or starts a slow job gets one.
- **Errors and logs.** An unexpected error answers a plain 500 and logs only its name, code and a short message, never a database detail (it can carry a typed value). Log names and messages, never request bodies, tokens, emails or transcript text.
- **Audit.** A PDF export is recorded (`exported`, with the document and who). New actions that take data out of Signal Flow, or change who may see it, get an audit row.

## Data lifecycle

Rules and procedures are in `docs/DATA-RETENTION.md`; the code is small and each rule has a test.

- **Everything a workspace holds is exportable** (`server/export.ts`, Settings, Data). It dumps every table that carries a `workspace_id`, so a new table is in the export without anyone remembering it; secrets are redacted by name (`REDACT`), so a new table with a secret column needs an entry there. `server/export.test.ts` proves nothing of another workspace is in an export.
- **Deleting content goes to the Trash first** (`server/trash.ts`): a snapshot of the item and everything under it (found from the database's own foreign keys), restorable for 90 days. New content that a person can delete should use `moveToTrash` inside its delete transaction (kinds are `project`, `document`, `journey`), and `?permanent=true` (owners) must check `assertNotHeld`. `server/trash.test.ts` restores a whole demo project and compares every table with what it was before: keep that test passing when tables change.
- **Retention** (`server/retention.ts`, run from `/cron/digest`): Trash after 90 days, audit log and AI usage after 12 months, message records lose their content after 12 months (the row stays as the marker that it was sent: never delete those, or a message can repeat). **Legal holds** stop all of it for what they cover; nothing may delete for good while one is in force.
- **Ending an agreement** is `node db/remove-workspace.mjs` (dry run first; it refuses under a hold and prints the written confirmation).
- **A live check before "done".** The in-memory test database and the real Postgres (Neon) differ in small ways (a catalog `name[]` column comes back as text from the real driver, which broke the Trash on the live site). Anything new that reads the database's catalog or runs set-based SQL (the Trash, the clean-up, the export) gets a check against the real database, inside a transaction that is rolled back, before it is called done. Pattern: a script that opens `lazyPgDb(env)().inWorkspace(id).transaction(...)`, does the work, compares, and throws to roll back.
- Do not add `deleted_at` columns to content tables: the Trash keeps deleted items out of the live tables so no query has to know about "deleted".

## Project lock

Published requirements lock their research project (`server/lock.ts`): no new, edited or removed transcripts, no analysis, no theme edits, no step edits, redo or approval, no change of themes in the document, and the document cannot be deleted (409 `project_locked`; the message says changes from here happen in a new project). Stories, Jira tickets, launch notes and answers stay open. A workspace owner or the final approver (primary or backup) can return the requirements to draft (`POST /specs/{id}/reopen`, a reason is required, audited as `reopened`) until a real Jira ticket exists (a simulated one pushes nothing and does not count); the first real ticket locks it for good (audited `locked_permanently`, the launch owner is told once). Publishing again after a reopen brings the board in line without duplicating stories (`applyBoardSync`). While requirements are in draft after a reopen the launch's sweep asks and chases nobody. A locked project cannot be deleted either, not to the Trash and not for good (`DELETE /projects/{id}` answers 409 `project_locked`; return the requirements to draft first, which is only possible until the first real Jira ticket). A new route that changes a project's transcripts, themes or requirements must call `assertUnlocked`. Tests that edit the seeded demo projects use `createDemoDatabase({ drafts: true })`. A draft is warned only when a new analysis really changed its themes (`compareThemes`), never just because it is stale.

## Launch

Launch (release readiness) is built in slices; the plan is the "Launch: build plan" doc. Rules so far:

- A step with no reviewer is a **gap**, never hidden. "Not used" is a separate, explicit team setting (`core.team_launch_steps`). Never make a step disappear because nobody covers it.
- Who covers a step comes from one function, `reviewersFor`/`coverageState` in `shared/launch.mjs`. Do not re-derive it in a screen or a query. Screens and messages say approver and backup (never reviewer or alternate); only code names and URLs keep the old words.
- Approval authority comes from assignment in Signal Flow (members and teams), never from Slack membership. Slack carries conversation; Signal Flow keeps decisions.
- An external member (`is_external`) is a viewer, covers named teams only, and is refused in the API everywhere except the routes made for them (`EXTERNAL_MAY_CALL` in `server/app.ts`). Add a route to that list only when it is meant for them.
- One launch per project. Launch answers are append-only; a brief change reopens them (the answer keeps the `brief_key` it was given on; never overwrite or delete an answer).
- Who may see or change a launch is `viewerOf` in `server/launches.ts`, not the team check: `/launches/{id}` routes are in `NOT_ONE_PROJECT` for that reason and answer 404 to anyone it does not cover. `EXTERNAL_MAY_CALL` allows `/me` and `/launches...` only.
- Every launch email goes through `deliver` in `server/launch-notices.ts`, the one place the temporary recipient limit and the placeholder-address rule are applied (a message they exclude is stored as `held`, never dropped). A new launch message is a new `kind` and dedupe key there, never a direct `mailer.send`. A failed send must not fail the action that caused it.
- The Slack thread stays short, and Slack only points to the app (a link shows each person their own view or a no-access message): the opener, one message per document (`doc:storyboard`, `doc:requirements`) and one running `status` message, each posted once and then EDITED IN PLACE with `upsertMessage` (a rewrite never adds a post or a notification; a message deleted in Slack is posted again), plus short replies for a reopened answer and the final decision. No research content, no answer buttons (old cards still work), no per-answer posts. Publishing the requirements the first time asks for the answers by itself (`afterRequirements` runs `requestAnswers`; the Writer confirms who will be asked); the last answer before the final decision emails the final approver (`launch.ready_for_signoff`, once per brief version), and the decision email to the team says only "Signed off", "Signed off with N conditions" or "Not signed off". Escalations are email to the owner only; a missing-approver notice goes to the owner's weekly digest. Other posts go through `reply`/`startThread` in `server/launch-slack.ts` (one thread per launch, each event once by dedupe key). A failed post must not fail the action behind it; user text goes through `slackText`; nothing is read back from Slack and approval authority never comes from it. `REMINDERS_ONLY_FOR` does not limit channel posts.
- Reviewers are kept informed automatically (`server/launch-updates.ts`: storyboard written, requirements published, answers asked for), for awareness only; there is no follower feature. A message about a document links to the launch's Product Brief tab (`?tab=brief`), whose Docs panel opens the PDF; an external reviewer never gets the storyboard. A reviewer marked away needs an alternate for every step (409 `no_alternate`); the alternates are emailed through the same send point.
- **Asks are immediate, awareness waits for Monday.** A kind in `WEEKLY_KINDS` (`server/notifications.ts`: a step answered, storyboard written, requirements locked or returned to draft, a step nobody covers, readings due, what customers say, a design system version decided, a Pulse alert) is stored with status `digest`, shows in the bell at once, and is summarised in the person's Monday email (`server/pulse-digest.ts`), which links to My notifications (`server/my-notifications.ts`, `/my-notifications`). Asks (an answer requested or reopened, ready for sign-off, escalations, cover for someone away, changes requested) and the final launch decision stay immediate. The daily reminder is now the email's "Your open work" section (only projects the person created or last edited, in teams they edit) (a week where it is the only section and says what last week said is quiet); the scheduled `runDigest` only keeps the monthly restriction notice. The email opens with Waiting on you, the requests still open (a safety net, not a second ask); standing lists (waiting, open work) alone and unchanged since the last email make a quiet week. A new message is one or the other: add it to `WEEKLY_KINDS` and to `SECTION_OF` if it is awareness.
- A launch export (`server/launch-export.ts`) builds a self-contained, escaped page and never fetches anything; an external reviewer cannot export; `launchForSystem` leaves the brief out unless asked (`withBrief`), so a reader that needs the brief must ask.
- Anything done from Slack runs the same function as the screen, as the member the Slack user is linked to (`contextForUser`): never re-implement a rule for Slack. A Slack request is acted on only after `verifySlackSignature` and `rememberRequest` (see `fromSlack` in `server/app.ts`); a Slack identity comes only from a one-time code, never from a name or email on the Slack account.
- Launch reads its approvals from the shared approvals tables (views in migration 0087) and, since migration 0090, writes them there directly (`setLaunchReviewers`, `setLaunchStepUsed`, `recordLaunchAnswer`, `keepLaunchRequests` in `server/launch-approvals.ts`). Launch's old tables (`delivery.launch_answers`, `core.reviewer_assignments`, `core.team_launch_steps`) were dropped in migration 0091; their names live on only as audit-log entities. A launch's request names the launch by id (no foreign key): the Trash carries it (`BY_SUBJECT` in `server/trash.ts`), and anything else that deletes launches must delete their requests too.
- Do not start a `data-testid` with `story-` for anything but a story card: the project tour points at `[data-testid^="story-"]`.

## Harmonic Current work

The Current work log words each audit verb itself (`PHRASE`, `ENTITY_PHRASE` and the filter's `ACTIONS` in `server/current-work-manage.ts`): a new verb
in Current work needs a phrase and a kind of action there, or it shows as the raw verb and no filter finds it. Title regions share one picture
(`src/shell/RingsGraphic.tsx`): do not add one for a single app.

The check's palette and the colour values the hosted connector serves are one list (`server/design-colors.ts`: the released core colours plus the theme's `--at-*` values from the generated `server/generated/theme-colors.ts`; `npm run theme:sync` writes it): change both through it, never one alone, and never serve the old `fromPrototype` hexes.

The Block gate (`server/design-gate.ts`, 2026-12-18): every way in (the page, the command, the connector) calls `assertUploadAllowed`, which refuses an upload whose files break a Block rule that the files alone show (today `image-alt` and `page-language` in HTML), with the fix; only counts by rule are kept (`core.work_publish_refusals` audit rows, no file names or text). `askApproval` refuses a version with no check, with any Block gap (production) or with any gap at all (gallery): nothing with a gap is promoted. A new Block that the files can show goes in `precheckFiles`; the rendered check covers the rest after the upload. The Gaps list (`server/timbre-gaps.ts`) is read from the newest check of each prototype, watched page, design and repo, never stored.

Uploaded design versions are other people's code. They are only ever served by the preview host (`server/current-work-serve.ts`), never by the app:
on a registrable domain of its own (the app's cookies cover its parent domain), sandboxed without `allow-same-origin`, `connect-src 'none'`.
Do not serve an uploaded file from the API or from any address under the app's domain, and do not loosen those headers. A version's picture (from its check) is stored under `picturePrefix`, which a link can never name; the app shows pictures and frames no design. The lasting addresses people share (`WorkViewPage`) need sign-in and send the tab to a fresh expiring link on the preview host (tested 2026-12-17: keeping the lasting address in the bar broke in-page links). The one exception is the
version download (`versionZip`): a zip sent as an attachment with a `sandbox` policy, never a page. Link tokens are stored only
as a hash. `versionForToken` (`server/current-work-links.ts`) is the one place that reads links without a workspace, because a link holder is in no
workspace: live it runs as the role `sf_preview` (migration 0111), which may read only those columns of `core.work_links`. Grant that role nothing
more. The preview host's deployment (`preview-host/`) bundles only `current-work-serve.ts`, `-store.ts` and `-links.ts`: keep their imports
to those three and their packages, or the bundle pulls in the app. A design's name belongs to one design per workspace (`assertNameFree`, capitals and spacing aside; no database constraint, because designs made before the rule may share one), and `design-rules publish` adds a version to an existing design only with `--add-version`, after the person has been asked: keep that confirmation. A publish token (`hcw_`, slice 4) stands for one person through `contextForUser` and is
accepted only by the routes wrapped in `orPublish` (upload, read designs, check a version): never widen that list to anything that changes
access, makes links or tokens, or reads outside Current work. The personal-data scan keeps kinds, files and counts only, never the matched text. A design's Slack posts (slice 5, `server/current-work-slack.ts`) follow Launch's
rules: each once by dedupe key, a failed post never fails the action, user text through `slackText`, nothing read back; the button opens the app, and
a preview link (a token) is never posted to Slack. Monitoring opens a Current work design (slice 6) through a fresh expiring link at each check: never
store a link or token in `timbre_monitor_pages`. Production and gallery approval (slice 7) are shared-approvals kinds (`work_production`, `work_gallery`), asked for and
answered on the design's page; a gallery entry that points at a version has no address (`work_version_id`) and is opened or checked through a fresh expiring link, never a stored one. Handoff (slice 9b, `server/current-work-handoff.ts`): the pull request is opened by `design-rules handoff` on the customer's machine with their own git and GitHub login, so Harmonic never holds a GitHub credential or opens a pull request itself; the one rule for whether a version can be handed off is `handoffRule` (final, and an approved production request on that exact version when the workspace's `production_required` is on), used by the bundle route, the report route and the screen alike. The two handoff routes are the only ones beyond upload, read and check that take a publish token. Figma (slice 10, `server/current-work-figma.ts`) is a manual, one-way backup: Harmonic never calls Figma and never stores a Figma credential or a page link for it; it only records that a person sent a final version. The hosted MCP server (slice 12, `server/mcp-hosted.ts`) serves the workspace's released rule pack and one writing tool, `publish_design` (`server/mcp-publish.ts`, David's decision 2026-12-17): a design or a new version in Current work, as the signed-in owner or editor, only on a connection allowed after the consent page said so (`can_publish`). It reads nothing else of designs, people or workspace data beyond the named design's owner and version history. It is for Claude on the web and desktop only: authorization is accepted only for the redirect addresses in `allowedRedirects`, clients are made by owners (never add open registration), codes and tokens are stored only as hashes and are shown once, and `holderOf` plus the person's role are checked on every call. `check_design` (2026-12-18) reads the same files `publish_design` would store and stores nothing; it is the check-before-publish step. Register no other write tool on it without David's say-so; the registry write tool stays hosted-registry only. Uploaded React source (slice 9a, `sourceKey`) is stored under a separate prefix that a link can never name, scanned like the built files, counted in the allowance, and only ever leaves in the editors' zip. A design's files are removed from the store only when its Trash entry is removed for good (`purgeWorkFiles`, from `DELETE /trash/{id}` and the retention run): never delete files when a design is merely deleted, or it cannot be restored.

## Vocabulary

The words people read for the sign-off roles (approver, backup, approvals) live in ONE place, `shared/terms.mjs` (`T.approver`, `T.Approver`, `T.a('approver')`, ...). Terminology changes with customer feedback and the market, so no sentence, label, email, Slack post, PDF or error message hard-codes them: write `${T.approver}` (and `T.a(...)` for the article, so "an approver" becomes "a reviewer" correctly). `scripts/terms.test.mjs` fails on a hard-coded one; put `terms:ignore` on the line before it only when the word is stored data (an audit-log verb: history is not re-worded). What does NOT change with the wording, on purpose: tables, API paths and fields (`/approvals`, `approver`, `backup`), error codes, and the names inside the code. To rename: edit `DEFAULTS` in `shared/terms.mjs`, run `npm run check:all`, then update the browser tests (`e2e/` assert the shipped words) and the docs; the nouns are covered, the verbs around them ("approves", "Approved by") are plain English to edit in place. A per-customer vocabulary is `makeTerms({...})`; wiring it to `brand/brand.json` is the next step if a customer needs their own.

## Database

- A migration is `db/migrations/NNNN_name.sql` plus `NNNN_name.down.sql`. Never edit one that has been applied anywhere.
- **Write migrations the previous code can run against.** The old deployment serves until the new one is ready, so add in one
  release and remove or rename in a later one.
- A production build applies pending migrations (`db/deploy-migrate.mjs`). It refuses `drop table|column|schema|type`, `truncate`
  and `delete from` unless the file has the line `-- migrate: allow-destructive`; add that only after a person has reviewed it.
- Applying to production by hand (`node db/migrate.mjs up --yes`) needs the person's explicit yes in the chat first.
- Update the table counts in `db/test.mjs` when a migration adds or removes a table.

## Sign-in

Better Auth in `server/auth.ts`; the company provider (`OIDC_*`) is the social provider `oidc`, Google is `google`. Roles come from an
invitation, or from sign-in groups (`SSO_*_GROUPS`, `server/sso.ts`, applied in `server/context.ts`). `server/auth.oidc.test.ts` runs the
real library against a stand-in provider: extend it when sign-in changes. Never trust an ID token without the library's verification.

## AI

Every model call goes through the provider seam in `server/ai.ts`. Call the model **before** opening a database transaction, never
inside one. Model output is schema-checked and grounded (quotes verbatim, figures from the supplied numbers) before it is saved.
Where a call runs is the provider's `inference_geo`: set `AI_INFERENCE_GEO=us` to ask for US-only (billed at 1.1 times, already in `costUsd`), and the place each call ran is kept in `core.ai_usage.inference_geo`. The data location statement for customers depends on it. Spend is capped by `AI_MONTHLY_BUDGET_USD`; `AI_ENABLED=false` returns everything to the simulation. If what is sent to a provider
changes, update `public/privacy.html` and the landing text in the same change.

## Browser-test traps (e2e/)

- Hidden Carbon dialogs keep their buttons in the DOM: click inside `.cds--modal.is-visible`, and wait about 300 ms after one closes.
- The fixed header can cover a scrolled-to button. Icon-only Carbon buttons have no `aria-label` attribute: use `data-testid`.
- The app uses sentence case, no all-caps labels (2026-11-17); a label written in the markup is what `innerText` returns. Style changes are recorded in `docs/STYLE-CHANGES.md`.
- The theme list deliberately does not repeat project names, quotes or requirement lists.
- On CI, Chrome needs `--no-sandbox` (the tests add it when `CI` is set).

## React trap

State that starts from a prop (`useState(prop)`) does not follow the prop. Initialise from the data that is already there, and key the
component by the thing it edits (`key={`${id}:${title}`}`), or the box opens empty when the data was loaded first.

## Never

- Commit secrets or `db/.env.local`, print a secret in chat, or put a company name, email or domain into code (use settings).
- Change the app name, logo, home page or privacy URLs that a Google OAuth consent screen was verified with, without expecting a
  re-review.
- Merge a platform theme, delete data, or run production migrations without the person asking for it.

## Working style

Small commits straight to `main` (solo project; every push deploys), each one passing the checks above. Say what was not tested.
Platform Insights, Stories and the Design step have long histories in the plan docs; read the README section for the area first.
