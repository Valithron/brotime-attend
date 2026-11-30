# BroTime Attendance

A public attendance, stats, and beer-obligation tracker for BroTime (`https://brotime719.com/`), built with Cloudflare Pages, Pages Functions, and D1.

## Rules

- Active roster: Adam, Isaiah, Julian, Nathan, and Sterling (with alumni member John included in historical seasons and optional in All Time).
- Every missed gathering adds one strike, regardless of reason.
- Each fifth accumulated strike creates one beer obligation and resets that member's active strike count to zero.
- Fulfilling a beer obligation does not change strikes.
- Live `2026` strikes and beer obligations count from October 25, 2026 onward. Historical years (`2024`, `2025`, `2026 (Spring)`) remain read-only with forgiven beer debts and never affect live totals.

## Local preview

The production app uses Cloudflare Pages Functions to read and write data. A plain static server serves the UI shell only without live D1 routes:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000`. Do not open `index.html` directly via `file://`.

## Source layout

- `index.html` is the compiled, directly served entry page generated from `src/`.
- `src/app/` contains the six application modules (`config.js`, `rules.js`, `data.js`, `actions.js`, `selectors.js`, `component.js`).
- `src/app.css` and `src/template.html` hold the presentation, monochrome SVG sprite, and view structure.
- `functions/` holds the Cloudflare Pages Functions API (`/api/state`, `/api/gatherings`, `/api/payments`, `/api/seasons`, `/api/forecast`, `/api/unlock`, `/api/lock`) and helpers (`_lib/db.js`, `_lib/auth.js`, `_lib/gemini.js`).
- `migrations/` contains D1 SQL migrations `0001` through `0008` (initial schema, event details, Discord historical import, multi-activity gatherings, category/backfill cleanup).
- `AGENTS.md` contains detailed design guidelines, domain rules, technical gotchas, and visual inventory for collaborating agents.

## Features

- **Public reads, PIN-protected writes:** Anyone with the URL can browse all views. Recording, editing, deleting, settling beers, starting a new year, or running a Gemini turnout forecast requires unlocking with the shared `EDIT_PIN` secret (stored as a Cloudflare Pages secret and validated via signed HTTP-only cookies).
- **Board (Overview & Trends):** Live strike-glass shelf, full-history attendance tile matrix, and a Trends suite featuring the Gemini-powered **Full-House Planner & Turnout Forecaster** (calibrated per-member show-up odds via `gemini-decision-1` + retention tweaks via `gemini-4-hydrogen`), Weekly Rhythm, multi-line attendance trends with hover/touch date scrubbing, 12-month vertical turnout, Category × Member grid, Sun vs. Mon head-to-head, Studio vs. Away dumbbell, Locations, Games, Disc Golf, Co-Attendance, and Typical Headcount.
- **Members:** Curved pie-slice attendance hero ring, streak strip, running attendance sparkline, Most Often With wingmen, interactive monochrome Category donut, Games, Disc Golf, Locations, Sun vs. Mon summary, and personal gathering log.
- **History & Multi-Activity Logging:** Unified year-scoped (or All Time) timeline with member filters, up to 4 activities per night, Course-only Disc Golf logging, recency-sorted dropdowns, and Discord recap sharing.

## Cloudflare Pages setup

The project has no framework build step or npm dependencies: Pages serves the repository root directly (`build_command` blank / `exit 0`). Bind the D1 database as `DB`, configure `EDIT_PIN` and `GEMINI_API_KEY` (from Google AI Studio, for the Full-House Planner) as secrets in Pages settings, and apply migrations `0001`–`0008` in order.

## Checks & Build

Run all D1 API and UI/recap tests with Node.js 24 or newer:

```sh
node --test scripts/d1-api.test.mjs scripts/share-recap.test.mjs
```

After editing `src/template.html`, `src/app.css`, or `src/app/*.js`, rebuild the directly served page before committing:

```sh
node scripts/build-site.mjs
```

### Approved Discord share format

The bubbly pub-sketch mug is the approved share design. Preserve its three-line bubbly head, wavy rim, rounded handle, and heavy base. It has five fixed name rows with a nine-character interior, filled alphabetically from the bottom. Keep the whole drawing and attendance count in one Discord code block. Weekly and History recaps use the same renderer, and shared URLs stay wrapped as `<https://brotime719.com/>` to suppress Discord link previews.
