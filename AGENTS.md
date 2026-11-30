# Agent Context & Repository Guide

## 1. Repository & Deploy Workflow

- **Branching:** Work directly on `main`. Do not create pull requests unless the user explicitly asks for one.
- **Runtime & Environment:** Node.js 24+ is required for tests (`.agents/environment.json` provisions Node 24 in remote environments). There are no npm dependencies.
- **Build step (CRITICAL):** Cloudflare Pages serves the repository root directly with no Pages build command. After **any** edit to `src/template.html`, `src/app.css`, or `src/app/*.js`, you **must** run:
  ```sh
  node scripts/build-site.mjs
  ```
  and commit the updated `index.html` (and any newly generated hashed assets). On Windows CRLF checkouts, avoid staging unchanged `assets/*` files if only line endings changed.
- **Verification tests:** Run both test suites before every push:
  ```sh
  node --test scripts/d1-api.test.mjs scripts/share-recap.test.mjs
  ```
- **Privacy & Safety:** This is a **public** repository. Never commit PIN values, API tokens, email addresses, private Discord chat transcripts, or personal secrets. Never mutate live attendance, strikes, or beer obligations in D1 without explicit user confirmation.

---

## 2. Communication & Design Philosophy

- **Plain English:** Keep explanations concise, clear, and free of unnecessary developer jargon.
- **Visual Language ("less is more"):**
  - Dark pub-chalkboard aesthetic: warm cream (`--tx` `#f4eee1`), glowing amber (`--am` `#e89b3c`), coral (`--co` `#e65f45`, reserved for beer obligations and final-strike heat), steel blue (`--bl` `#69a9d6`, settled beers), and dark espresso surfaces (`--bg`, `--s1`, `--s2`).
  - Favor **self-evident visual encoding** (fill, shape, position, tonal scale) over verbose captions or legend boxes.
  - Keep **Board → Overview** (strike-glass shelf + full-history attendance tile matrix) clean and uncluttered.
  - Use custom monochrome line-art SVG icons in `<svg class="sprite">` (`currentColor`), never colorful OS emojis.

---

## 3. Architecture & Technical Gotchas

- **Source layout:**
  - `src/app/` contains six ordered modules (`config.js`, `rules.js`, `data.js`, `actions.js`, `selectors.js`, `component.js`) joined into `index.html` by `scripts/build-site.mjs`.
  - `src/template.html` and `src/app.css` define all markup and styling.
  - `functions/` holds Cloudflare Pages Functions (`_lib/db.js`, `_lib/auth.js`, and `/api/*` endpoints).
  - `migrations/` holds D1 SQL migrations `0001` through `0008` (all applied to production D1 `brotime-attend-prod`).
- **`x-dc` template rules (important):**
  - **Never put `<sc-for>` inside `<svg>`** — HTML5 foreign-content parsing breaks it. For multi-element SVG charts (multi-line graph, donut pie, radial hero ring), either stack `<svg>` elements inside `<sc-for>` (each containing one `<path>` or `<polyline>`) or compute combined `<path d="...">` strings in `selectors.js`.
  - **Never use negation (`{{!flag}}`) inside `<sc-if>`** — always expose explicit boolean pairs (e.g., `hasEvent` / `noEvent`, `hasClock` / `noClock`).
  - Use `sc-camel-view-box`, `sc-camel-preserve-aspect-ratio`, `sc-camel-on-click`, and `sc-camel-on-change` on template bindings.
- **SQLite / D1 quirks:**
  - `gatherings.activity` has `COLLATE NOCASE`, so case-only `UPDATE` predicates must use `COLLATE BINARY`.
  - Local date boundaries (`today`, `paidOn`) use Mountain Time (`America/Denver`).
- **Auth & Concurrency:**
  - Reads are public; writes require a valid signed HTTP-only edit cookie (`v2.<nonce>.<exp>.<hmac>`) unlocked via the shared `EDIT_PIN` Cloudflare Pages secret (`functions/_lib/auth.js`, `/api/unlock`, `/api/lock`), same-origin checks, stale-year (`expectedSeasonId`) and optimistic concurrency (`expectedSnapshot`) `409` guards, plus Cloudflare WAF rate limiting on non-GET `/api/*`.

---

## 4. Domain Rules & Data Conventions

- **Roster:**
  - **Active members (5):** Adam, Isaiah, Julian, Nathan, Sterling (always alphabetical in people-facing lists).
  - **Alumni (1):** John — shown automatically in historical seasons (`2024`, `2025`, `2026 (Spring)`), hidden by default in `All Time` unless **Show alumni** is toggled on. On multi-line trends, John's line stops at his last known gathering rather than flat-lining into later years.
- **Live vs. Historical Separation:**
  - Live `2026` strikes and beer obligations count strictly from **Oct 25, 2026** onward.
  - Historical years (`2024`, `2025`, `2026 (Spring)`) are read-only with forgiven beer debts.
  - Raw Discord archive tables (`discord_archive_*`) remain in D1 as quiet backups; the old duplicate "Discord records" UI tab was intentionally removed from History now that all historical nights are backfilled into the main year views.
- **Categories, Games & Locations:**
  - Canonical Title Case categories: `Video Games`, `Board Games`, `Disc Golf`, `Movie Night`, `Poker`, `Juice/Wine Night`, `Billiards`, `Other` (plus `Unrecorded` and `Skipped` for archive completeness).
  - `Wardogs` is strictly one word (`normalizeGame`).
  - `Billiards` is the canonical term (normalize `Pool` → `Billiards` across categories, games, display, and `migrations/0009_normalize_billiards.sql`).
  - `Pummel Party`, `Star Realms`, `Zombicide`, `Love Letter`, and `Plunder: A Pirate's Life` belong under `Board Games`.
  - `Oliver Parents' House` is the canonical name for Adam & Julian's parents' house.
  - `Unrecorded` is excluded from Category stats and Record chips (kept in overall totals and History). `Skipped` stays off Record chips and Member Strongest/Soft-spot callouts.
  - Gatherings support up to 4 activities (`gathering_activities`). When all activities on a night share the same location, display that location once at the end (e.g., `Juice + Pummel Party · Adam's House`).
  - `Disc Golf` uses a Course-only dropdown (saves the course to both `game` and `location`, displays once as `Disc Golf · Aviary`). In Trends and Members, **Games** and **Disc Golf** are separate unit-tile panels, and Disc Golf courses are excluded from **Locations** (while still counting as Away in `Studio vs. Away`).
  - Form dropdowns sort descending by most recent use. Non-preset custom Locations are only promoted into the dropdown after **2+ distinct gathering visits**.
- **Approved Discord Share Recap:** Preserve the bubbly pub-sketch mug (`5` rows, bottom-up alphabetical fill, single code block, `<https://brotime719.com/>`) unless explicitly asked to modify it.
- **Archive Completeness (as of Nov 2026):** 73 total gatherings (`2024`: 15, `2025`: 48, `2026 (Spring)`: 5, live `2026`: 5), 0 unknown attendance rows, 71/73 categorized (`2024-12-16` at Studio and `2025-02-16` remain `Unrecorded`).

---

## 5. Current UI & Visualization Map

- **Board → Overview:** Strike-glass shelf, full-history drag-scrollable attendance tile matrix (pinned right to latest dates, sticky member names, `'YY` year-change markers, clicking any tile opens and smoothly scrolls to that card in History), recent gatherings, and Copy Weekly Recap.
- **Board → Trends:**
  - KPI strip (`Gatherings`, `Avg Turnout`, `Full Houses`, `Full Streak`)
  - **Weekly Rhythm:** 53-week stacked year contribution strips (pinned right, sticky year labels, clickable squares)
  - **Multi-Line Attendance Graph:** No heading; hover/touch vertical hairline + snapped date pill; clickable right-edge labels to spotlight a member
  - **Monthly Turnout:** 12 vertical calendar-month columns (`Jan`–`Dec`, pooled across years in All Time) with dashed overall average line
  - **By Category:** Category × Member tile grid with custom monochrome SVG icons (`i-cat-*`)
  - **Sun vs. Mon:** Head-to-Head diverging tug-of-war card (overall totals + per-member preference sweep, Saturday omitted)
  - **Locations:** Bar length = visits, bar color = turnout tier (non-disc-golf places, `2+` visits in All Time)
  - **Studio vs. Away:** Dumbbell chart comparing Studio vs. away-from-Studio attendance per member
  - **Games** & **Disc Golf:** Separate clickable unit-tile rows (flying-disc icon on Disc Golf)
  - **Co-Attendance:** 5×5 (or 6×6) pair overlap matrix
  - **Typical Headcount:** Clickable brick histogram by group size
- **Members:**
  - Hero card with strike glass, beer pints, and curved **pie-slice Hero Ring** (subdivides into `N` curved arcs around 360°; cream attended, amber current streak, coral beer, dark track misses)
  - Strongest / Soft-spot callout, clickable attendance tile strip with streak highlights, and running attendance sparkline vs. group average
  - **Most Often With:** Clickable wingman strip linking to each buddy's page
  - **By Category:** Warm monochrome thick donut chart with custom monochrome SVG icons; hover/tap pops the slice outward in amber and displays icon + `%` + fraction in the center hole
  - **Games** & **Disc Golf:** Separate personal unit-tile rows (clickable to History)
  - **By Location:** Proportional attended + missed bars (non-disc-golf places)
  - Compact **Sun vs. Mon** card + chronological member gathering list
- **History:** Single unified gatherings timeline for the selected year (or `All Time`), member miss filters, expandable cards with auto-scroll on jump, edit button (when unlocked), and event recap sharing.
- **Ledger:** Live beer obligations, pint rail, settle/undo controls (when unlocked), and historical-year notice banner when viewing archived years.
