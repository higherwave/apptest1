# Style changes

A running record of decisions that change how the app looks, in the order they were made, so the style guide can be written from facts.
Each entry says what changed, why, where it lives, and how to undo it. Newest last. The audit that started this (2026-11-17) is the
"Signal Flow style audit" page; the order of work is typography first, then the rest, and the menu background, selected-tab colour and
primary colour together, last.

## Standing rules

- **Sentence case everywhere** (2026-11-17). Every label, heading, column header, button and tag is written in sentence case: the first
  word and proper names are capitalised, acronyms stay as written (AI, PDF). Nothing changes the case of text with CSS: no
  `text-transform: uppercase | capitalize | lowercase`. Guarded by `scripts/case.test.mjs`; also a rule in the company registry
  (`vendor/design-rules/pack/tokens.json`, `airtable.rules`). Put `case:ignore` on the same line only for stored data that must keep its case.

- **Heading ladder** (decided 2026-11-18, taken from the Themes page; it replaces the Requirements-page guideline): each level is one type role in `src/tokens.scss`,
  so a change to a level reaches every heading of that level. `heading-1` the page title (h1), 32px regular; `heading-2` a detail pane's heading (h2), 22px medium;
  `heading-3` a card title (h3), 16px medium; `heading-4` a smaller heading (h4), 16px in the medium weight (the paragraph size, a little heavier);
  `page-description` the line under a page title, 16px regular. Other roles: `reading-md` 14px for paragraphs; `meta` 12px; `button` 14px; `caption` 12px medium
  (kept free for the prototype screenshot); `label-md` and `body-md` unchanged; `eyebrow` (14px medium, sentence case) is the group label above a section.
  Storyboard slides are outside it. Enforced by the linter (rule `heading-roles`, 2026-11-18): a heading takes `heading-1` to `heading-4`; `display-*`, `title-*` and `panel-title` are only for what is not a heading (a large number, a brand name) and need a `// not-a-heading: why` comment on or above the line, or `// not-a-heading-file: why` at the top of a file (storyboard slides). The roles are in the registry (design-system repo), so the linter knows them.

## Log

### 2026-11-17: All capitals removed

- **What:** the `eyebrow` (14px) and `eyebrow-sm` (12px) type roles no longer set `text-transform: uppercase` or 0.06em letter spacing.
  Size, weight and colour are unchanged, so the labels are the same size and weight, now in the case they are written in. 53 uses in about
  30 files change together. The launch export and PDF (`server/launch-export.ts`: the eyebrow and the table headers) follow.
- **Why:** capitals came from our own type roles (not Carbon, not the Airtable design file) and were used for section headings at three
  heading levels, which made them hard to tell apart. Sentence case reads more calmly and is easier to scan.
- **Where:** `src/tokens.scss` (roles), `server/launch-export.ts`, the registry text in the design-system repo (commit 1e514cc), synced into
  `vendor/design-rules/`.
- **Undo:** restore the two lines (`letter-spacing: 0.06em; text-transform: uppercase;`) in the roles, and revert the registry text.
- **Left as is:** the role names (`eyebrow`) and the heading sizes. The next step in typography is the heading ladder and one page title size.

### 2026-11-17: Platform Themes highlight panel (the "Start here" panel), colours

- **What:** three passes. (1) An indigo ground with a violet glow at the upper right and a teal glow at the lower left (Scheme 6a, "Aurora"). (2) The menu's
  gray blended in: gray at the lower left fading into indigo. (3) After review: mostly the menu's gray, only a trace of indigo at the upper right and a faint
  teal at the lower left, and the white button's text is the menu gray too. One token, `--at-panel-aurora` (and `--at-panel-ink`), in `src/theme.scss`.
- **Why:** the panel next to the multi-coloured header graphic was too much colour; the gray tie to the menu reads calmer.
- **Undo / adjust:** the earlier gradients are in the comment above the token. Raise the two glow percentages for more colour.

### 2026-11-17: Primary colour is the menu gray

- **What:** the primary fill (buttons, the active tab, dark surfaces such as slides and tooltips) is now the menu's gray, #2A2D34, instead of the near-black
  #181d26 (hover #1F2228). The near-black stays only as the text colour (`--at-ink`). The menu uses the same token (`--at-rail` is `--at-primary`). The landing
  and about pages' buttons follow. Switches were not black (they use the link blue) and are unchanged.
- **Where:** `src/theme.scss` (`--at-primary`, `--at-primary-active`, `--at-surface-dark`, `--at-rail`), and the registry's hover colour in the design-system repo.
- **Undo:** put #181d26 and #0d1218 back in those two tokens (and the registry mapping).

### 2026-11-17: Header glow lighter

- **What:** the soft violet and blue glow behind page titles (Platform Insights and the other hero pages, and the project header) was 60% violet and 40% blue.
  It is now 28% violet and 30% blue, so the link to the landing page stays but is quieter. Two tokens: `--at-glow-violet-mix` and `--at-glow-blue-mix`.

### 2026-11-17: Requirements page title

- **What:** the h1 is **Requirements**, like the other pages (Test Plan, Participants, Storyboard), and the line under it still says "Built from <project> · N sessions · N themes". A stand-alone document, which has no project, keeps its own name. (`WriterView.tsx`.)

### 2026-11-17: Typography decisions (to review live, then decide whether to make them the checked standard)

- **One page title size:** every page title is `display-md`, 32px regular. Platform Insights and the other hero pages (Settings, Launches, Trash, Projects,
  Measure) were `display-lg`, 40px; they now match the project pages. (`src/shell/PageHero.module.scss`.)
- **Storyboard is its own context.** Its slides, which can be downloaded, edited and re-themed, keep their own type styles and are outside the app's heading
  hierarchy. The current look stays.
- **Kept as they are:** `label-md` (16px medium) for item names and field labels, as long as it is used the same way across the app; Carbon's button text;
  `meta` (12px) for small supporting text.
- **No all capitals** (see above). A later, deliberate use of capitals as an offset is possible; for now none.
- **Heading ladder:** adopted as the current guideline, as shown on the Requirements page (see Standing rules). Not enforced by the linter yet, and codifying it is on hold (2026-11-17): live with it first.

## Queued (decided, not yet made)

- Nothing queued.

### 2026-11-18: Tags (badges) are soft tints

- **What:** Carbon's bright tag fills are replaced by soft tints with dark text, in one place (the Carbon tag variables in `src/theme.scss`). Green (done, worked) is a mint tint with
  dark green text, red (needs attention) a coral tint, gray a light gray, warm gray a sand tint, and the cool colours (purple, teal, blue) pale tints with dark text of the same hue.
  Every pair is at least 6.4:1. The outline tag keeps a quiet gray edge. Tags are pills (`--at-radius-full`), matching the success view and the Measure design; the registry rule now says so.
- **Why:** Carbon's tags were too bright and distracting; the soft palette was already used in the success view and the Measure design.
- **Undo / adjust:** delete the `--cds-tag-*` block, or change a pair there. To go back to the small corner, set the radius in the `.cds--tag` rule to `--at-radius-sm` (and the registry rule).

### 2026-11-18: Heading roles

- **What:** `heading-1` to `heading-4` and `page-description` added (see Standing rules). Applied so far: every page title (h1), the line under it, and the Themes page's
  detail heading and card title. `button` is now 14px, `caption` 12px; the five places that used `caption` for a group label now use `eyebrow` (same look as before).
- **Sweep (2026-11-18):** the rest of the app's headings now use the ladder, so a future change to a level is global. `heading-2` (22px medium): launch name, Measure panel title,
  launch success heading, Stories title, resume panel project, project card name (were `title-md`, 20px regular). `heading-3` (16px medium): launch stage and document titles,
  setup step names, account name, tour and welcome titles, case study / customer / journey stage names, empty-state titles (were `title-md` or `title-sm`), plus the
  panel, section, requirement and item titles that already looked like it (were `label-md`). Left alone: big numbers, the app name, footer brand, avatar, and the storyboard slides.
  Row names (people, trash, areas, launches list) are still `label-md`.

## Ideas to discuss

- **Dark mode that follows the system** (2026-11-17): feasible because every colour is a token; needs the token and contrast checks to understand dark values, a Carbon audit, new primary and menu values, dark soft colours, and a screenshot pass. Suggested: a spike on a few screens first (a dark palette, following the system, about six key screens, judged visually before committing to the full pass), and no manual toggle in the first version. Rough estimate: about a day for the spike, a few days for the full pass with the tooling. **Parked for December (decided 2026-11-17).**
  What the full pass involves: the token check and contrast check (design-system repo) must accept scoped dark values and check dark pairs; audit Carbon's own variables (fields, layers, focus) in dark; new dark values for the primary and the menu (the primary is now the menu gray, so buttons and the active tab need a light fill in dark); dark versions of the status tints, tags, charts, Aurora panel and header glow; exports, PDFs, the public landing, about and privacy pages and the storyboard slides stay light unless decided otherwise; a screenshot pass of every main screen in both themes and a dark browser-test run; and from then on every new component is designed and checked in both.

## 2026-11-18: Title region is a slate blue wash
- **What:** the title region of every page (PageHero, and the bar behind the project's name) was white with a violet/blue glow and a bottom border. It is now `--at-title-wash`:
  a top-to-bottom gradient from pale slate blue (rgb 235 240 247) into the page colour, with no border, so it bleeds into the page. The glow tokens (`--at-glow-*`) are no longer used by any page.
- **Why:** quieter than the glow, and it matches the gray primary; the header no longer reads as a separate white strip. The section switch on Insights stays white, as in the mock.
- **Registry:** the wash colour is `--at-title-wash-top` (#ebf0f7), in the colour registry (added 2026-11-18, at David's go-ahead).

## 2026-11-18: In a project, the step rail runs up flush under the app bar
- **What:** on wide windows (1024px and up) the project's step rail starts directly under the app bar. The project bar (All projects | name | status, with the slate blue wash) stays
  at the top of the page but starts to the right of the rail instead of spanning the full width. Narrower windows keep the full-width bar and the steps strip.
- **Why:** the rail now meets the app bar cleanly and the title region runs up against the rail.

## 2026-11-18: The heading ladder is a linter rule
- **What:** rule `heading-roles` in the design-system repo. Using a sized role (`display-*`, `title-*`, `panel-title`) in a stylesheet fails the check unless the line says `// not-a-heading: why`. Headings use `heading-1` to `heading-4`.
- **Limit:** it cannot tell that a `label-md` is really a heading (that role is also for labels), and it checks styles, not which HTML element the class lands on. Reviewing a new heading is still on a person.
- **Setup page title** moved from `display-md` to `heading-1` (same look).

## 2026-11-18: Requirements document looks like the Stories view
- **What:** the "Product brief" and "Requirements document" headings on the Requirements page are h2 (heading-2). The document panel is white with each section a gray block (the Stories view's `.block` and `.blockHead` styles, copied), with body-md text.

### 2026-11-19: Highlight panel background (Platform Insights "Start here" panel)

The panel's background is now the LinkedIn banner's ribbons (blue, violet, teal, mint, with no lines or dots) at 55% opacity, fading into the
original dark gray (the menu rail colour) at the left so the text there sits on plain gray. It replaces the purple and teal glows.
Lives in `--at-panel-aurora` in `src/theme.scss` (an inline SVG, so no image file). Why: David's choice after trying a lighter gray, a slate blue
base and a slate-blue highlight. Legibility checked by eye on the task list (the ribbons are the weakest spot; the first try at 75% was too bright).
To undo: restore the previous `--at-panel-aurora` (two radial glows over a 115deg gradient from the rail colour) from git.

## 2026-11-20: the app header and launcher replace the left icon strip

- The 68px dark icon strip down the left (opening to 240px on hover) is gone. A dark bar (`--at-rail`) now runs across the top of every page: the launcher (nine dots) at the left, the
  current app's one-colour mark and name, its items, and at the far right the AI badge, "Take a tour", Admin and the account. The project step rail and project bar are unchanged and now start at the left edge.
- The launcher opens a panel of cards: Platform Insights (the suite home, a plain tile) first, then Signal Flow and, for an owner with the preview on, Pulse, with the full-colour icons; the
  Prototype gallery and Decision Guides links sit at the foot of the panel.
- Width: below 68rem the AI badge goes and "Take a tour" keeps only its icon; below 60rem the items fold into one menu (tablet portrait).

## 2026-11-21: the title bar and a horizontal menu for projects and Admin

- Inside a project and inside Admin, the vertical step rail and the tall Admin title area are replaced by a slim title bar (3rem, `--at-surface-soft`) under the app header: the project's back arrow, name and status, or "Admin"
  (and, for an owner, "Set up your workspace"). Four soft, blurred ribbons sit at its right and fade out toward the left (`TitleBar`; colours `--at-signature-mint`, `--at-link`, `--at-glow-violet` and the new `--at-ribbon-sky`,
  `-lilac`, `-teal`, `-mask`, registered upstream in design-system-mcp). From design-handoff/title-and-menu.
- Under the title bar a horizontal menu (`SectionNav`) shows the groups with their names above them: a project's Discovery, Analysis, Strategy and Delivery steps (set-up states and locks kept), and Admin's Experience Categories
  (Categories, Matches), Usage and Costs (AI, System), Communication (Notifications), User Access (People, Teams, Approvals), Data and Compliance (Data, Audit log), Pulse (owners, while the preview is on) and Previews.
  Admin's former in-page tabs and its title area are gone; the menu's items open the same pages (`?tab=` in the address).
- Width: under 56.25rem (tablet portrait) the group names drop away and the spacing tightens, so all ten steps stay in one row at 820px; under 40rem (a phone) the row becomes one button ("Analysis › Themes") that opens the
  groups as a list. The page's padding narrows with the window (`--at-content-pad`), and the page's title area follows it. On a phone the app header also drops "Take a tour" and the app mark.
- The Platform Insights launcher card uses its own full-colour icon (design-handoff/app-icons/platform-insights) instead of the plain tile.
- To undo: restore `AppShell.tsx`, `StepNav.*` and `SettingsHeader.tsx` from git (commit before this entry).

## 2026-11-24: a section heading level on the ladder
- **What:** new type role `heading-section` (18px medium, `--at-ink`) for the heading of a section or table on a page (h2). Section headings used the small `eyebrow` label (14px, the same size as body text), so they barely read as headings and sat below the 16px row titles under them. `eyebrow` is unchanged and stays for fields and group labels (about 54 uses).
- **Where:** Recommendations, Themes across projects, Heard in Pulse, Recent merges (Platform Insights); What is left to do (the resume panel, on dark); Test methods and Participants (Test Plan); Themes used, Agent reasoning and Output (Requirements); Where topics were heard (Pulse). Each has a `.sectionHeading` class beside its `.label`.
- **How:** `heading-section` maps to `title-sm` in `src/tokens.scss`, so a later change to the level is one edit. Registered in the design-system repo (`registry/tokens.json`, named in the `heading-roles` message, with a test).
- **To undo:** point `heading-section` back at `eyebrow` in `src/tokens.scss`.

## 2026-11-24: Settings, Previews becomes Settings, Apps; the app switcher is no longer hidden
- **What:** the "Previews" group in Settings is now "Apps" (`/settings/apps`; `/settings/preview` redirects). It has a plain "Use Pulse in this workspace" switch, in place of "Show Pulse (preview)", and the Workspace setup card. The Pulse group follows it while Pulse is on.
- **Launcher:** the build flag `VITE_SHOW_SUITE` is gone. The launcher in the header is always there. The launcher also holds the Prototype gallery and Decision Guides links, so it stays even for a workspace with one app.
- **Platform Insights** is Signal Flow's home (where people land after signing in, and on switching to Signal Flow), so it no longer has a launcher card.

## 2026-11-24: the "Heard in Pulse" table is removed from Platform Insights
- Pulse stays in its own app. A theme that Pulse also heard still says "Also heard in Pulse" when opened.

## 2026-12-10: the palette comes from Harmonic (version 1): blue primary, slate neutrals, 12px corners
- **What:** the core colours, the font and the medium corner radius now come from a released Harmonic version, the look of the restyled onboarding prototype (Harmonic's core 1.0 plus 12px corners). Primary buttons, selected choices and links are blue (#2563eb, pressed #1d4ed8); text is slate (#0f172a, body #334155, muted #475569, tertiary #64748b); borders #e2e8f0, field borders #7d8ba0; the page #f8fafc; hover #f1f5f9; success #198038. The header, the left menu, the storyboard's dark slides and the dark panels are slate 800 (#1e293b) instead of the dark grey that was also the primary.
- **Kept:** the pastel tints and category colours, the board colours, the title region, ribbons and glows, the task panel's indigo, and dark mode (Harmonic holds one set of values, so `src/theme-dark.scss` stays hand-set).
- **How:** `harmonic/theme-map.json` names which Signal Flow token takes which Harmonic token; `harmonic/version.json` is the pinned version; `npm run theme:sync` writes them between the `harmonic:begin` and `harmonic:end` lines of `src/theme.scss`, and `npm run check:harmonic` (in `check:all`) fails when that block is out of step. The other neutrals are hand-set below the block to Tailwind slate steps. Every contrast pair passes (36 light, 36 dark). The registry's record of the old prototype's hex values now calls them near matches (design-system repo).
- **To change:** change the value in Harmonic, release it, download its tokens from Version history and run `npm run theme:sync -- --file <file>`. **To undo:** restore the previous `src/theme.scss` values (the Airtable greys: primary #2a2d34, ink #181d26, body #333840, muted #41454d, hairline #dddddd, link #1b61c9) and remove the block and the two `harmonic/` files.

## 2026-12-11: the title pictures are lighter
- **What:** the signal bars (Signal Flow), the staggered bars (Harmonic) and the project bar's wave are drawn at 35% opacity instead of 75%; Pulse's heartbeat line at 45% instead of 100%. Shapes, colours and positions are unchanged, in light and dark.
- **Why:** at full strength they drew the eye away from the title and the tabs on top of them.
- **Where / to undo:** `.wave` (and the `pulse` rule under it) in `src/shell/PageHero.module.scss`.

## 2026-12-11: the app switcher is back, with four apps and room to say what each is for
- **What:** Pulse (was Conversational Intelligence), Signal Flow, Resonance (was Measure) and Harmonic are each an app with its own header, reached from the dots at the left of the header on every screen. Platform Insights and Projects are Signal Flow's items, and Platform Insights is still where people land. The single-app look of 2026-11-28 and its build flag `VITE_SHOW_APP_SWITCHER` are gone.
- **The panel** is 60rem wide (was 36rem), two cards to a row (one under 46rem), each with the icon at 56px, the name, a tagline and a short description; the app a person is in says "You are here". On a short window it scrolls.
- **Icons:** four marks of the same five bars in green, dark and pink, one SVG tile and one header mark each in `public/app-icons/`. Pulse's one-colour heartbeat line and the two PNG tiles are gone.
- **Title pictures:** Pulse's pages have their heartbeat line again; Resonance uses the signal bars.
- **Tours** belong to their app: Signal Flow's welcome offers two, Pulse's offers its own under "Welcome to Pulse".
- **Fixed on the way:** on a tablet in portrait the header showed its items and the folded menu side by side (now only the menu); in dark mode the chosen side of a segmented switch was white text on near-white.
- **Not changed:** the addresses (`/pulse`, `/measure`, `/timbre`), the API and the names in the code.
- **Where:** `src/shell/apps.ts` (names, descriptions, items, order), `AppHeader.tsx`, `AppHeader.module.scss`.

## 2026-12-11: Harmonic has a Home
- **What:** `/timbre` is now Harmonic's Home: "What are you building?", one search over tokens, slots, page patterns, prototypes and rules (all words must match, five of each kind at most, arrow keys and Escape work, ⌘K focuses it), buttons for the four jobs, a release card, recent activity, the three newest prototypes and the page patterns. The header reads Home | Design system | Prototype gallery.
- **Release card:** waiting on you (dark panel, Review button), waiting on others, changes not released (Open the draft), the latest version, or nothing released yet; it lists three changes and says how many in all.
- **Moved:** the design system's Latest version is at `/timbre/system`. Old links (`/timbre?slot=...`, `?item`, `?pattern`, `?panel`, `?tab`, ...) are sent there, so emails and the Approvals page still work; an approval's link is now `/timbre/system?panel=approval`.
- **Where:** `src/pages/timbre/HomePage.tsx`, `Home.module.scss`, `PrototypeThumb.tsx` (moved out of the gallery); API `GET /timbre/home` and `GET /timbre/search` (`server/timbre-home.ts`).
- **Also:** in demo mode the header's "Demo" is a pill badge on the avatar's gray (`.demoBadge` in `src/auth/AccessBar.module.scss`), so the word no longer spills out of a 2rem circle; a signed-in person still sees their picture.

## 2026-12-11: Design system has a Checks tab
- **What:** a Checks tab after Rules. Repos lists the connected repos as cards (the token's last four characters, who made it, when it was last used; a gray Revoked tag), with Connect a repo for owners. Recent runs is a Carbon expandable table (Result tag green Passed or red Failed, repo, pull request and branch, short commit, enforced, warned and file counts, when); a row opens to the findings by rule, each with its Enforced (red) or Warned (warm gray) tag and its files and line numbers. No code is shown: the repo never sends any.
- **Connect a repo:** a small dialog for owner/name and a Design system select (the workspace's, Carbon or the shadcn/ui starter; the card then names a chosen one); then the token in a read-only field with a Copy button, shown once, and three numbered setup steps.
- **Where:** `src/pages/timbre/ChecksPage.tsx`, `DesignSystemHeader.tsx`, `Timbre.module.scss` (`.connect`, `.connectText`, `.tokenRow`, `.steps`, `.end`, `.finding`, `.findingFiles`, `.filePath`).

## 2026-12-11: Rules has Prototype checks and Code checks
- **What:** Harmonic's Rules tab now has two tabs. Prototype checks is what it showed before. Code checks lists the 17 rules a team's repo is checked against in CI, in three groups (Tokens and type, Components, Accessibility), each with its mode tag (Enforce red, Warn warm gray, Off gray), who set it and why, and a blue "Waiting for Engineering" tag while enforcing it is asked for.
- **Change mode:** a small dialog with three radio buttons under a "Mode" legend and a reason box; moving to enforce says it needs one Engineering approver and the button reads "Ask for approval".
- **Settings, User Access, Approvals:** a second card, "Rules moved to enforce", with one Engineering stage.
- **Where:** `src/pages/timbre/CodeRulesPanel.tsx`, `RulesPage.tsx`, `Timbre.module.scss` (`.codeRules`, `.ruleTabs`, `.modeChoices`, `.modeLegend`, `.modeNote`), `src/pages/approvals/DesignSystemApprovals.tsx`.

## 2026-12-17: One title picture for every app (edge rings)
- **What:** every title region and the slim project bar show quiet rings centred on the right edge, fading as they grow. It replaces the signal bars, Pulse's heartbeat strands, Harmonic's staggered bars and Resonance's ripple. My notifications, which had a plain wash, has it too.
- **Why:** less visual distraction matters more than a picture for each app (David). The header icon and name say which app you are in.
- **Where:** `src/shell/RingsGraphic.tsx`, `PageHero.module.scss` (`.art`, `.rings`). The strength (0.22 at the centre), spacing (44) and colours are set there.
- **To undo:** revert commit 3fa27f6; the four earlier pictures are in git history.

## 2026-12-17: Harmonic clean-up
- **Menu:** Monitoring became **Logs and monitors**, with the tabs Monitor production pages, Design system versions (was Design system's Version history tab) and Current work log (was the Log button on Current work).
- **Current work log:** filters for design name, person, kind of action and a date range, with Clear filters; phrases read "checked version 2 of Name".
- **A design's page:** laid out like a prototype's page (three cards, picture, a Checks card with details in a side panel, versions); icon buttons for edit and copy link; delete is the last item of the "..." menu, in red, for workspace owners.
- **Statuses:** a version reads In review or Final; an icon beside Final takes it back.
- **Page-level patterns:** picture cards, each with its own page and a "When to use it" card.
- **Settings:** the handoff switch is under Apps; design storage is under Usage and Costs, System.

## 2026-12-18: Rules is one list with one flag per rule
- **What:** The Rules page no longer has Prototype checks and Code checks tabs. It has category tabs (All rules, Accessibility, Colors and type, Spacing and layout, Components, Charts, Your rules). Each rule shows a Block (red) or Warn (amber) tag, Harmonic's own flag, where it is checked, why and how to fix. Owners get "Make this rule block" or "Back to Harmonic's default". Custom rules say Block or Warn instead of Error or Warning.
- **Why:** One set of flags for pages and code, no Off, no approval to tighten.

## 2026-12-18: Personas and Journeys moved to Resonance
- **What:** Personas and Journeys are items of Resonance (`/measure/personas`, `/measure/journeys`), after Results and Case studies. Platform Insights keeps Platform Themes only, so its row of sections is gone. The old addresses (`/insights/personas`, `/insights/journey`, `/insights/customers`, `/insights/onboarding`) redirect, keeping a chosen workflow. The Platform Insights tour now visits them in Resonance.
- **Why:** Platform Insights is the starting view (themes, reminders, jump links), observability and project management. Resonance is about understanding customers, their journey and what worked.

## 2026-12-19: the rail is the default navigation
- **What:** A dark rail of apps (Platform Insights, Pulse, Resonance, Harmonic; icon marks grey until the app is open, then full colour) with a white page panel beside it replaces the header and its launcher. Platform Insights is the home and has no panel; its icon is the Signal Flow bars. Pulse is the one app for Topics and Projects (Signal Flow is no longer a separate name): a project opens its steps as a second level in the panel (a flat list, no category labels), and so do a topic and a Harmonic section. Settings is the gear in the rail (owners): the panel lists its six groups, and a group's views are tabs along the bottom of the title region. Page titles follow the open panel item (Topics, Results, the Settings group).
- **Wide and narrow:** the panel is static when wide. At tablet width (744px is the narrowest supported) it is hidden, and tapping the open app's rail button again (or the gear) slides it in over the page from under the rail. The spend and problem banners start beside the rail and panel (`--at-banner-start`, set by `RailLayout`).
- **Account:** the dark/light switch is in the account panel with My notifications and My deleted items.
- **Roll back:** `?nav=header` brings back the header and is remembered; `VITE_NAV_DEFAULT=header` makes it a build's default. The browser tests are pinned to the header, so they do not cover the rail.
- **Settings > Apps:** General (connections, workspace setup), Pulse, and Harmonic (its switches, the read-only demo switch, handoff, and Design system source with its import wizard at `/settings/apps/import`). Harmonic's Design system tabs are Latest version, Rules and Checks.
- **Where:** `src/shell/RailLayout.tsx`, `railNav.ts`, `railMode.ts`, `AppShell.tsx`, `nav.ts` (`ADMIN_GROUPS`).

## 2026-12-20: tours, demo panel, case studies gallery
- **Tours:** Harmonic has two new tours, *Design system* (Home, Latest version, save and release, Rules, Checks, Gaps, Versions) and *Current work* (list, checks, approvals, hand-off, log; dropped where the deployment has no Current work). The Welcome offers the tours of the app that is open (in the rail: Pulse, Harmonic, or Signal Flow's two). Resonance and Harmonic now show **Take a tour** (`hasTour` in `src/shell/apps.ts`). Data: `src/tour/tours.ts` (`toursFor`).
- **Demo panel:** the Demo pill's panel opens to the right of the rail (it would open off screen at the foot of the rail) and carries the Dark/Light switch and Take a tour in rail mode (`src/auth/AccessBar.tsx`).
- **Case studies:** a gallery like Harmonic's Prototype gallery. A card is a thumbnail of a storyboard sheet (problem, what people said, what was decided, what happened) with title and outcome. One click opens `/measure/case-studies/{p|c}/{id}`: the enlarged sheet, summary, **Download PDF** and Copy prompt. `p` = a project's brief, `c` = a written case study. PDFs: `GET /projects/{id}/case-study.pdf`, `GET /insights/case-studies/{id}/pdf` (`server/case-study-export.ts`, audited as `exported`). The old `?project=` address redirects to the page.
- **Where:** `src/pages/insights/CaseStudiesView.tsx`, `CaseSheet.tsx`, `CaseStudyDetailPage.tsx`, `caseEntries.ts`.

## 2026-12-24: Harmonic's menu
- **What:** Current work replaces Harmonic's Home page (title "Harmonic", subtitle "Current work"); Page-level patterns move to a Design system tab; the Prototypes tab becomes the Prototype gallery menu item; "Patterns and prototypes" is gone. The home page's search, job shortcuts, activity, recent prototypes and patterns were removed (the audit logs cover activity).
- **Release banner:** the release card became a banner under every Harmonic title region. It shows only when a version waits on this person, or a draft has unreleased changes (for people who can edit); quiet otherwise. It is hidden on the Design system's first page, which has its own release panel.
- **Title region:** `PageHero` has an optional `subtitle` line.
- **Addresses unchanged:** `/timbre/patterns`, `/timbre/gallery`, `/timbre/work/{id}`; `/timbre/work` redirects to `/timbre`; old `/timbre?slot=...` links still go to the Design system.
- **Where:** `src/pages/timbre/TimbreHome.tsx`, `ReleaseBanner.tsx`, `DesignSystemHeader.tsx`, `src/shell/apps.ts` (`needs: 'currentWork'` hides an item), `RailLayout.tsx`.
