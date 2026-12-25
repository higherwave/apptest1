# Harmonic rules and checks audit (2026-12-18)

Read-only audit. Nothing was changed. Direction from David (2026-12-18): one rule set, one flag per rule (Warn or Block, no Off), Harmonic sets
defaults and leans toward Block, accessibility rules Block by default, teams may only tighten, nothing shipped has gaps, nothing with an unresolved
warning can be promoted, and one Exceptions log under Logs and monitors holds what did not pass.

## 1. Today: two engines that do not share a rule

| | Rendered check (prototypes, watched pages) | Source check (repo, CI, MCP `validate_page`) |
|---|---|---|
| Looks at | Facts read from a rendered page (colors, sizes, names) | The page's code |
| Rules | 9 core + 4 chart + 6 custom templates (owner-made) | 17 source rules (`SOURCE_RULE_IDS`) |
| Flag | `error` / `warning` (fixed in the rule; owner picks it only for custom rules) | `off` / `warn` / `enforce` per rule, per workspace, default **warn** |
| Who sets it | Nobody for core rules; owner for custom | Owner; moving to enforce needs one Engineering approval |
| Blocks anything | Never ("warn, never block"); error costs more score | Enforce fails the pull request and the MCP result |
| Waivers | Per-prototype "exception" with end date (`timbre_exceptions`), same for watched pages | None |
| Where results go | Checks tab / Current work, score, drift monitor | CI runs table (`timbre_ci_runs`), counts per rule |

## 2. Where the two engines cover the same ground (the merge candidates)

| Concern | Rendered rule | Source rule | Disagreement |
|---|---|---|---|
| Inline styles | `inline-style` (warning) | `no-inline-style` (warn default) | Same idea, two ids, two flags |
| Hand-made clickable | `real-controls` (warning) | `a11y-clickable-non-interactive` (warn default) | Rendered says warning, source is an a11y rule; both should Block |
| Control has a name | `control-name` (**error**) | `a11y-icon-button-label` (warn default) | Error in one, only a warning in the other |
| Image alt | `image-alt` (**error**) | `a11y-missing-alt` (warn default) | Same: error vs warn |
| Colors from the system | `off-palette-color` (warning) | `no-inline-hex-colors`, `no-color-functions` (warn) | One rule vs two |
| Headings | `heading-order` (warning) | `heading-roles` (warn) | Different things: order vs type role; keep both, name clearly |
| Typeface | `off-palette-font` (warning) | `no-raw-type-values` (warn) | Related, not the same |

**Only in rendered:** text-contrast, page-language, target-size, page-structure, the four chart rules.
**Only in source:** no-raw-px, type-role-unknown, no-numeric-z-index, no-raw-html-primitives, component-not-in-allowlist, component-restricted,
no-whole-library-import, no-hand-rolled-side-panel, no-design-component-markup.

Result: a design can score 100 on the prototype check and fail the repo check on the same thing, or the reverse.

## 3. Proposed single rule set

One list, each rule with: id, title, why, fix, `applies to` (page rendered / code / both), default flag (Warn or Block), the group
(accessibility, tokens, components, charts). A rule that has both a rendered and a source test is one rule with two detectors.
Suggested starting defaults, leaning to Block:

- **Block:** text-contrast, image-alt / a11y-missing-alt, control-name / a11y-icon-button-label, page-language, real-controls /
  a11y-clickable-non-interactive, chart-text-alternative, target-size (WCAG 2.2 minimum), heading-order, page-structure, component-not-in-allowlist,
  component-restricted, no-whole-library-import, no-design-component-markup, type-role-unknown (breaks the build).
- **Warn (first):** off-palette-color / no-inline-hex-colors / no-color-functions, off-palette-font / no-raw-type-values, inline-style, no-raw-px,
  no-numeric-z-index, no-raw-html-primitives, no-hand-rolled-side-panel, heading-roles, chart-legend, bars-from-zero, pie-slices.
  (Move to Block once the shipped library passes them with zero findings, which is the no-gaps work.)
- Teams may only tighten: a Warn can become Block; a Block cannot be loosened. Custom rules: Warn or Block, same rule.
- The `off` mode and the per-rule "relax with a reason" path go away. Moving to Block today needs an Engineering approval; with Harmonic's defaults
  leaning to Block, the approval would apply to tightening only if we keep it (open question below).

## 4. No gaps: what ships today

- 23 slot mappings in the Signal Flow pack: **13 have gaps (16 gaps in all)**, 10 are a full fit.
  - Carbon has no sparkline (bulk-action-table, data-table, expandable-table, key-figures).
  - Chart keyboard access (compare-categories, part-of-whole, trend-over-time).
  - Carbon Tag has no amber (status-card-grid, step-card).
  - detail-panel close label, empty-state, people-and-roles confirmation line, side-nav group heading.
- The gaps are properties of the system's mapping, not of pages. Under the new rule each is either closed (build the missing part, or choose a
  different slot design) or the slot is held back from the shipped library until it is.
- 12 patterns in the pack, a gallery of prototypes: **not yet run through the unified set.** The gallery sample scored 100 on the rendered check, but
  the source rules have never been run on it, and the patterns' example code has not been run through either engine.

## 5. Naming clash to settle before building

"Exceptions" already means a per-prototype waiver with an end date (`timbre_exceptions`, `timbre_monitor_exceptions`, ExceptionForm). David wants an
**Exceptions log** for what did not pass. Proposal: keep the waiver feature as "Waivers" (a team's choice to ship with a warning, with a reason and end date)
and make **Exceptions** the log of findings. A waiver is then one status on an exception row.

## 6. Where findings live today (to fold into one Exceptions log)

- Rendered findings: `timbre_checks` (per prototype version), `timbre_monitor_checks` (watched pages).
- Source findings: `timbre_ci_runs` (counts per rule, file, lines; never code).
- Both are shown in separate places (Checks tab, Current work, Monitoring, CI runs). The Exceptions log would list one row per finding group:
  rule, flag at the time, where (prototype / watched page / repo + file), source (upload / MCP / CI / drift), first seen, status
  (open / waived until / fixed). Filters: rule, flag, group, where, source, status. The library (rules, tokens, components, patterns) stays on the
  design pages and never mixes with this log.

## 7. Where checks run, and what blocks where

| Point | Today | Proposed |
|---|---|---|
| While building (MCP `validate_page`) | Source rules, enforce returns `pass: false` | Same, from the unified set; Block = not passed |
| Upload / publish from claude.ai | Rendered check, never blocks | Block rules hold the version with its findings; Warn rules pass with the warning shown |
| Promote to patterns / prototypes / design system | No gate | Refused while any finding is unresolved (waivers do not count) |
| CI | Enforce fails the pull request | Block fails; same ids as upload |
| Drift monitoring | Weekly, opt-in | Backstop; anything it finds that earlier checks should have caught becomes a rule change |

## 8. Open questions

1. Do custom (owner-made) rules also need the Block / Warn flag only, or can an owner keep one `off` while drafting it?
2. Is the Engineering approval kept for tightening a rule, or dropped now that tightening is the safe direction?
3. A Block at upload: hold the version as a draft the person can fix and re-upload, or refuse outright? (Recommend hold, so the findings stay visible.)
4. Waiver on a Block rule: allowed for non-accessibility Blocks only? (Recommend yes: accessibility Blocks cannot be waived.)

## 9. Suggested build order (not started)

1. Library audit: run every shipped slot, pattern and gallery prototype through both engines; list failures; close the 16 mapping gaps.
2. One rule list in the rules package (ids, flags, detectors), keep the old ids as aliases so packs and CI runs already stored stay readable.
3. Rules page: the two views (rules and flags; what is out of compliance).
4. One Exceptions log under Logs and monitors with filters; rename today's per-prototype waivers.
5. Block at upload and at promotion.

## 10. Library audit results (2026-12-18, decisions in section 8 answered; waivers to be retired)

Decisions since section 8: Block refuses at upload with fix guidance; no draft state for custom rules; tightening needs no approval; waivers retired;
compliance findings are called **Gaps**; the Rules view gets categories; pattern gaps may be fixed at will.

**Source engine run over the shipped pack (the three patterns that carry code):** carbon-smoke-test, signal-flow-right-panel and signal-flow-story-board
all pass with zero findings. Mapped slot components (RightPanel, Skeleton*, chart components) pass too: local wrappers and the charts package are not
held to the allowlist (an observation: the allowlist does not govern charts).

**Patterns: 9 of 11 reference patterns are not best practice as shipped.** They are Claude Design exports with no code (`snippet: null`), and their own
descriptions say the markup fails `validate_page` and the React version is not built:
signal-flow-agent-step-card, app-shell, journey-map, platform-matrix, priority-matrix, project-cards, transcripts, wizard, and (story-board has code but
carries the same note); supply-chain-flow says "do not copy". These must be rebuilt as compliant code or removed from the shipped library.
The two newer slot-based page patterns (review-a-list, monitor-performance) are the model: composed from mapped slots, so already checkable.

**Slots:** 23 mappings, 13 with gaps (16 in all), listed in section 4. Fixable by us: detail-panel close label (RightPanel can pass a label),
people-and-roles (put the confirmation line in the slot), side-nav group heading, status tags (warm-gray vs amber: add a tag color to the theme),
sparklines (build one design-system sparkline component, used by four slots), chart keyboard access (three slots; real work).
Slots with gaps today: none are Block-clean until these close.

**Gallery:** the demo gallery's six prototypes point to example.com placeholders, so they cannot be checked. The live gallery lives in the database and
needs the rendered check run over it (Chrome); not done here.

**Waivers to retire:** tables `core.timbre_exceptions` and `core.timbre_monitor_exceptions` (migration 0073, 0105); server/timbre.ts and
timbre-monitor.ts; routes in app.ts, schemas.ts, openapi.yaml; ExceptionForm.tsx and its use in RulesPage, PrototypeDetailPage, MonitorDetail,
ChecksPanel; hooks/client; tests (timbre-rules, timbre-rules-owner, timbre-monitor, teams, e2e/timbre.mjs). Per CLAUDE.md the tables are dropped in a
later release than the code stops using them, with the destructive-migration line and a person's review.

### Progress 2026-12-18 (uncommitted, in design-system-mcp and this app)
- Removed the 9 code-less patterns (agent-step-card, app-shell, journey-map, platform-matrix, priority-matrix, project-cards, transcripts, wizard, supply-chain-flow).
  Correction to the list above: story-board has compliant code and stays, with right-panel and carbon-smoke-test. Pack tests pass (145).
- Slot gap closed: detail-panel `closeLabel` (RightPanel passes it to Carbon's Modal `closeButtonLabel`; mapping and Carbon preview updated). 15 gaps left.
- Re-synced the pin (`npm run rules:sync`): server tests 85 pass, typecheck clean.
- Slot gaps closed (David: first five, charts left for later): status tag amber (`StatusTag`, used by status-card-grid, step-card and three app screens),
  sparkline (`TrendSparkline`/`TrendCell`: bulk-action-table, data-table, expandable-table, key-figures), people-and-roles (`LiveStatus` announcer),
  side-nav (`SideNavGroup`: group heading and counts), empty-state (`EmptyState`). New parts live in `src/components/`, mapped as `src/components/X`
  like RightPanel; the Carbon previews now draw them. **5 gaps left:** three chart keyboard gaps (compare-categories, part-of-whole, trend-over-time ×2:
- Chart keyboard gaps closed (David, 2026-12-24, option A): compare-categories, part-of-whole and trend-over-time now name the Table view as the keyboard route (its switch comes before the plot), and the trend target is named in the summary. **1 gap left:** the step-card "may become one card" note. A keyboard-operable plot (arrow keys, live region) is deferred until a real screen uses a chart and the analytics-library accessibility review is done.
  keyboard and target label) and the step-card "may become one card" note.
