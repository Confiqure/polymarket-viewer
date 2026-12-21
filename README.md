# Polymarket Viewer

A focused, fast, TV-friendly realtime viewer for Polymarket markets.

> Not affiliated with or endorsed by Polymarket. Data provided without warranty; not trading advice.

## Why This Exists

Polymarket’s native UI is great for trading, but not ideal for passive monitoring, broadcasting on a screen, or quickly inspecting one side of a binary market with delayed / aggregated price context. Polymarket Viewer provides:

- A clean fullscreen / TV mode with large probability readout
- Selectable delay window (latency / anti-spoiler / fair display buffer)
- Adjustable candlestick timeframe (1m–60m)
- Outcome POV toggle (YES / NO), or a tri-state Home/Draw/Away view for matches that can draw
- Auto screen wake (TV mode) so displays don’t sleep
- URL parameter sync & deep-linking (share a specific configuration)

It’s designed for: stream overlays, venue displays, dashboards, and personal monitoring.

## Core Features

| Feature           | Notes                                                                |
| ----------------- | -------------------------------------------------------------------- |
| Realtime prices   | REST polling with WebSocket planned                                  |
| Delayed view      | Client-side buffer to avoid spoilers during live events              |
| Candles           | Built from point-in-time price snapshots (aggregated client-side)    |
| Events & matchups | Multi-outcome events plus a tri-state Home/Draw/Away view for soccer |
| Deep links        | `?url=...&delay=30&tf=5&pov=yes&mode=tv` style sharing               |
| TV Mode           | Enlarged probability, auto wake lock, minimal chrome                 |
| Resilient         | Graceful degradation if a price poll fails (no hard crash)           |

## Data Flow Overview

1. `resolve` API -> normalizes a pasted Polymarket market/event URL into token IDs (Gamma API).
2. `history` API -> initial backfill from Polymarket's data API (`/v2/prices-history`; the CLOB's
   `/prices-history` was retired with a `410`). How far back it reaches and at what resolution
   follows the candle timeframe; the windows and why they end in a recent tail are in
   `src/lib/history.ts` and `src/lib/history.server.ts`.
3. Live feed -> REST polling of best bid/ask for each outcome (CLOB `/price`) -> in-memory series per outcome.
4. Display time = `now - delayMs` -> last-at-or-before sample used (no forward interpolation for spoiler safety).
5. Candlestick builder groups points into timeframe buckets on the client.

Every server-side call to Polymarket goes through `fetchUpstream` (`src/lib/upstream.ts`), which
applies the timeout and logs any non-2xx answer with its status and body, so a retired or changed
endpoint shows up in the server logs as itself.

### Smoke check

`node scripts/smoke.mjs [base-url]` walks the live site's API the way the page does (trending,
resolve, price, then day, week and month history) and fails on anything empty or broken. GitHub
Actions runs it daily against production (`.github/workflows/smoke.yml`), so an upstream change
fails a run (and emails the owner) instead of going unnoticed. GitHub turns off a public repo's
scheduled workflows after 60 days with no activity (it emails a warning first); re-enable the
workflow in the Actions tab if that happens.

## Quick Start (Local Dev)

```bash
npm install
npm run dev
# open http://localhost:3000
```

Paste a Polymarket market or event URL (e.g. `https://polymarket.com/event/...`).

### Scripts

| Script              | What it does                             |
| ------------------- | ---------------------------------------- |
| `npm run dev`       | Start the Next.js dev server (Turbopack) |
| `npm run build`     | Production build                         |
| `npm run lint`      | ESLint                                   |
| `npm run format`    | Prettier write                           |
| `npm run typecheck` | `tsc --noEmit`                           |
| `npm test`          | Vitest unit tests                        |
| `npm run smoke`     | Smoke check against production           |

## URL Parameters

| Param     | Example                                 | Description                                                    |
| --------- | --------------------------------------- | -------------------------------------------------------------- |
| `url`     | `?url=https://polymarket.com/event/...` | Market/event link to auto-resolve                              |
| `delay`   | `delay=30`                              | Seconds of display delay (0–600)                               |
| `tf`      | `tf=5`                                  | Candle timeframe in minutes (1, 2, 3, 4, 5, 7, 10, 15, 30, 60) |
| `pov`     | `pov=yes`                               | Outcome perspective (`yes` or `no`); ignored for matchups      |
| `option`  | `option=draw`                           | Selected outcome id for a multi-outcome event                  |
| `display` | `display=moneyline`                     | Odds format (`percent` or `moneyline`)                         |
| `mid`     | `mid=0`                                 | Hide the 50% midpoint line (shown by default)                  |
| `split`   | `split=67`                              | TV-mode odds/chart vertical split (20–80)                      |
| `mode`    | `mode=tv`                               | TV mode (large probability, wake lock)                         |

Examples:

```text
/ ?url=...&delay=45&tf=5&pov=yes
/ ?url=...&mode=tv&delay=120
```

## TV Mode Notes

TV mode:

- Increases typography scale
- Hides most controls
- Enables screen wake lock (where supported; Safari may need a one-time user interaction)

## Contributing

Lightweight project; PRs welcome for stability, performance, or data correctness improvements.

## License

MIT License – see `LICENSE` file. “Polymarket” is a trademark of its respective owner; usage here is purely descriptive.

---

Questions / features you’d like? Open an issue or drop a note.
