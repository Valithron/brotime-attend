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
- **Shared Google Drive Folder (Non-Repo Files):** There is a companion Google Drive folder named **`Brotime Attendance App`** for shared files that do not belong in this public GitHub repository (such as private notes, raw exports, design mockups, planning docs, or cross-agent handoff materials). Agents with Google Drive access should locate it by searching Drive for the folder named `Brotime Attendance App` (do not commit private Drive URLs, IDs, or sensitive contents into the public repo).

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
  - `functions/` holds Cloudflare Pages Functions (`_lib/db.js`, `_lib/auth.js`, `_lib/gemini.js`, `_lib/http.js`, and `/api/*` endpoints: `/api/state`, `/api/gatherings`, `/api/payments`, `/api/seasons`, `/api/forecast`, `/api/unlock`, `/api/lock`, `/api/auth/discord`, `/api/auth/discord/callback`, `/api/auth/logout`).
  - `migrations/` holds D1 SQL migrations `0001` through `0010` (`0009_normalize_billiards.sql` normalizes historical `Pool` entries to `Billiards`; `0010_forecast_cache.sql` creates `forecast_cache` and `ai_daily_usage`).
- **`x-dc` template rules (important):**
  - **Never put `<sc-for>` inside `<svg>`** — HTML5 foreign-content parsing breaks it. For multi-element SVG charts (multi-line graph, donut pie, radial hero ring), either stack `<svg>` elements inside `<sc-for>` (each containing one `<path>` or `<polyline>`) or compute combined `<path d="...">` strings in `selectors.js`.
  - **Never use negation (`{{!flag}}`) inside `<sc-if>`** — always expose explicit boolean pairs (e.g., `hasEvent` / `noEvent`, `hasClock` / `noClock`).
  - Use `sc-camel-view-box`, `sc-camel-preserve-aspect-ratio`, `sc-camel-on-click`, and `sc-camel-on-change` on template bindings.
- **SQLite / D1 quirks:**
  - `gatherings.activity` has `COLLATE NOCASE`, so case-only `UPDATE` predicates must use `COLLATE BINARY`.
  - Local date boundaries (`today`, `paidOn`, daily Gemini quota `usage_date`) use Mountain Time (`America/Denver`).
- **Two-Layer Access Control & Concurrency:**
  - **Layer 1 — Discord OAuth allowlist lock (`functions/_lib/auth.js`):** Optional; enabled when `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, and `ALLOWED_DISCORD_IDS` (plus `SESSION_SECRET`) are set in Cloudflare Pages secrets. Gates all reads and writes (`/api/state` included) to allowlisted BroTime Discord user IDs via signed HTTP-only `brotime_session` cookies (`v1.<discordId>.<nonce>.<exp>.<hmac>`, 90-day TTL) and a 10-minute `brotime_oauth_state` CSRF cookie. Redirect URI: `https://brotime719.com/api/auth/discord/callback`. Writes and beer payments also record `recorded_by_discord_id` / `reversed_by_discord_id`.
  - **Layer 2 — Edit PIN lock:** Writes AND `/api/forecast` require a valid signed HTTP-only `brotime_edit` cookie (`v2.<nonce>.<exp>.<hmac>`) unlocked via `EDIT_PIN` (`/api/unlock`, `/api/lock`), same-origin checks, stale-year (`expectedSeasonId`) and optimistic concurrency (`expectedSnapshot`) `409` guards, plus Cloudflare WAF rate limiting on non-GET `/api/*`.
- **Gemini Full-House Planner & Cloudflare Workers Gotchas (`functions/_lib/gemini.js`):**
  - Enabled when `GEMINI_API_KEY` is configured in Pages secrets (optional `GEMINI_DAILY_LIMIT`, defaults to `20` fresh calls/day).
  - **Two-stage pipeline (`POST /api/forecast`):**
    1. Calibrated per-member show-up odds via Gemini Decisions API (`v1beta/decisions`, model `gemini-decision-1`).
    2. Concise retention verdict, per-member stat cues, and 2–3 one-click scheduling tweaks via Gemini Interactions API (`v1beta/interactions`, `Api-Revision: 2026-05-20`, primary model `gemini-4-hydrogen` with automatic fallback to `gemini-3.5-flash-lite` on transient `503`/`500`/`429` spikes).
  - **D1 cache & daily quota (`forecastGatheringWithGuard`):** Computes a SHA-256 fingerprint of full attendance state (`computeStateFingerprint`) + proposed `(day, activity, location)` (`v2` cache key in `forecast_cache`). Cached hits bypass Gemini and do not spend daily quota; fresh calls reserve 1 slot in `ai_daily_usage` and roll it back on upstream failure; state changes prune stale cache rows automatically. `ensureForecastTables` also creates both tables lazily if `0010` hasn't been applied yet.
  - **Workers pitfalls to remember:**
    - Never pass bare `fetch` as a callback reference in Cloudflare Workers — always wrap as `(u, i) => fetch(u, i)` to avoid illegal invocation errors.
    - Return HTTP `422` (never `502`) for Gemini upstream failures so Cloudflare does not replace JSON error responses with an HTML gateway error page.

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
  - `Billiards` is the canonical term (never `Pool`). Normalize `Pool` → `Billiards` across categories (`normalizeActivity`), games (`normalizeGame`), Record form defaults (`DEFAULT_ACTIVITIES` / `DETAIL_META`), History/Recap display (omitting duplicate detail when `game` matches the category, e.g., `Billiards · The Crooked Cue`), Billiards-night notes display, and `migrations/0009_normalize_billiards.sql`.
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

- **Access Gate (when Discord OAuth is enabled):** Full-screen Discord sign-in gate before loading `/api/state`, plus Sign out in the Options menu.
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
- **Board → Planner:** Dedicated Full-House Planner & Turnout Forecaster pill (`Overview` / `Trends` / `Planner`). Dark-surface toolbar with subtle amber box outlines for proposing Day (`Sun`/`Mon`), Activity, and Location; displays expected headcount, 5/5 full-house odds, risk level, retention verdict, per-member show-up bars with concise stat cues, one-click scheduling tweak cards, and cache/daily-quota feedback.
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
