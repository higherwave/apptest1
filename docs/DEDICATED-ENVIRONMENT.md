# Running a client in a dedicated environment

Status: a plan, not built (2026-12-19). Written so the work can start quickly if clients ask for a dedicated environment for security or regulatory reasons. Build the parts only when a client asks for them by name.

## What already helps

- Every table that holds workspace data has `workspace_id` and row-level security (CLAUDE.md, "Workspaces (tenancy)"). A dedicated environment runs the same code with one workspace.
- **Single-workspace mode already exists.** With `WORKSPACE_BASE_DOMAIN` unset, the whole deployment is the one `WORKSPACE_SLUG` workspace (README, environment table). A dedicated environment is this mode with its own database, secrets and domain.
- Per-workspace connections (`core.workspace_integrations`), plans and budgets, the full export (`server/export.ts`), retention and legal holds (`docs/DATA-RETENTION.md`), and workspace removal (`db/remove-workspace.mjs`) all work per workspace.
- Company sign-in (`OIDC_*`, `SSO_*`) is already per deployment. `docs/SETUP.md` is the recipe for a new environment and `docs/RUNBOOK.md` the operating guide.

## What would change

### 1. A repeatable recipe for the stack
Today: one Vercel project, one Neon database, a GitHub Actions caller for the scheduled jobs, one preview host. Needed: infrastructure as code (or a scripted setup) that creates the same stack for a client, in their cloud account or a separate account of ours, with its own domain, secrets, migrations (`db/deploy-migrate.mjs`) and release path. Start by turning `docs/SETUP.md` into a script and a checklist.

### 2. Parts that are shared today and must be per environment
| Today | In a dedicated environment |
|---|---|
| One Slack app and signing secret for all workspaces (inbound calls go to the home app) | The client's own Slack app (`SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`) |
| Scheduled jobs from our GitHub repository (`.github/workflows/reminders.yml`: `/cron/digest`, `/cron/monitor`) | A scheduler in the client's environment that calls the same two routes with their `REMINDERS_SECRET` |
| `AI_PLATFORM_MONTHLY_USD` caps all workspaces together; a master usage view across workspaces does not exist | Not needed: one workspace, its own `AI_MONTHLY_BUDGET_USD` |
| Reserved workspace names, plans and seat limits (`core.plans`) | Not needed, or set once |
| `CURRENT_WORK_PREVIEW_URL`: one preview host on a different registrable domain from the app | One preview host per environment, on its own domain, with its own file store (the preview host is the only thing that may serve uploaded design code; never serve it from the app's domain) |
| One `SETTINGS_ENCRYPTION_KEY` | One key per environment (see 4) |

### 3. Where data lives and where it is processed
- **Region:** the database, the file store and the preview host in the client's chosen region. Record it in the client's data statement.
- **AI:** calls go through one seam (`server/ai.ts`). Today the provider is Anthropic, with `AI_INFERENCE_GEO=us` to ask for US-only processing and the place of each call kept in `core.ai_usage.inference_geo`. A regulated client may need the model through their own cloud account (for example Bedrock or Vertex) or a private endpoint, and a clear statement of what leaves their boundary. Only the Anthropic provider exists, so another provider is new work in the seam, with the same schema checks and grounding. `AI_ENABLED=false` keeps everything on the simulation and is the fallback for a client who will not allow external AI at all. If what is sent to a provider changes, update `public/privacy.html` and the landing text in the same change.

### 4. Keys and secrets
- A key per environment for `SETTINGS_ENCRYPTION_KEY`, ideally held in the client's key service (customer-managed keys), with a rotation procedure. Today there is no rotation: tokens stored under an old key stop being readable.
- Secrets live in the client's secret store, not in our repository. Nothing identifying goes in code (CLAUDE.md, "Never").

### 5. Backups, retention, logs
- Backup and restore, and point-in-time recovery, for the database and the file store; a tested restore.
- Audit log and application logs sent to the client's logging system (today the audit log is in the database and kept 12 months). Logs keep names and messages only, never bodies, tokens, emails or transcript text.
- Retention periods that a client may want to change (today fixed in `server/retention.ts`): make them settings per environment.

### 6. Access and network
- The client's single sign-on as the only way in; access for our support staff only by an agreed, logged, time-limited route.
- Optional: restrict the app to the client's network (allow-list, private networking, or a private link to the database).
- Review the content security policy (`vercel.json`) for the client's domains.

### 7. Updates across many environments
- One version number per environment (`/api/v1/health` already reports the commit), a rollout order, and pinning so a client can stay on a version for a period.
- Migrations stay additive for a release before anything is removed (already the rule), so environments one version apart are safe.
- Run the browser tests against a staging copy of each environment type before a rollout. They currently test the header layout only.

### 8. Evidence a client will ask for
SOC 2 or ISO 27001 report, an independent penetration test, a data-processing agreement, a subprocessor list, an access-review process, an incident response plan, and a data-location statement. These take longer than the code and need an owner on the business side.

## What stays the same
Row-level security, the team and project rules, the audit log, the Trash and retention rules, and the export. They protect data inside a workspace wherever it runs.

## A first slice (when it is wanted)
1. A "single-tenant" checklist in `docs/SETUP.md`: the variables to set and the parts to leave out (Slack home app, platform cap, reserved names).
2. A setup script that creates the environment from that checklist and runs the migrations.
3. A scheduler recipe for the two cron routes outside GitHub.
4. The data-location statement and the AI options (3) written for the client.
Then, on request: customer-managed keys with rotation, a second AI provider, log forwarding, per-environment retention settings.
