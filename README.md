# Kīlauea Episode 59 Forecast — Render web service

A standalone Node web service (no Retool runtime). `server.mjs` and `early-warning.mjs` use only Node built-ins. They serve the Vite/React bundle from `dist/` plus same-origin API routes for live USGS HANS notices, news and the two-hour early warning.

## Build and run

```sh
npm install        # build tools are in "dependencies", so this also works with NODE_ENV=production
npm run build      # vite build of frontend/ -> ./dist
npm start          # node server.mjs  (binds 0.0.0.0:$PORT, default 3000)
npm run typecheck  # optional: tsc --noEmit on frontend/
```

Render settings: **Build command** `npm install && npm run build`, **Start command** `npm start`, **Health check path** `/api/health`. The Node version is pinned to 24 in `.node-version`. No environment variables are needed apart from `PORT`, which Render sets.

## API routes

All routes are GET/HEAD and return `application/json` with `Cache-Control: no-store`. Unknown `/api/*` paths return 404 JSON.

| Route | Returns |
|---|---|
| `/api/hans` | `{newest, recent, live, stale, source, fetchedAt, latestNoticeId, ...}`. `newest` is USGS `volcano/newestForVolcano/332010` and `recent` is `notice/recent/hvo/7`, both unmodified. Cached for 60 s. If USGS fails, the server returns the last good live result (up to 6 h old) with `stale: true`. With no live data it returns `newest: null, recent: null, live: false, fallback: "saved"`, and the UI then falls back to its saved notice, labeled "Saved or stale". |
| `/api/news` | `{items, failed}`, using the same feeds and the same parse, filter and dedupe as the Loop 3 `getNews`. Up to 8 items, newest first. Cached for 5 min, but only when at least one feed succeeded. If every feed fails it returns `{items: [], failed: 2}`. |
| `/api/early-warning` | Node port of `hourly_prob.py`: `{status, prob_2h_pct, baseline_2h_pct, should_call, score_type, drivers, summary_line, checked_at, checked_at_hst, degraded, limited_data, note, checklist[{key,label,state,value,detail,time_hst,fresh}], feeds_summary, feeds, informational.quakes_15km, model_snapshot}`. `status` is QUIET, ELEVATED, IMMINENT, STARTED, ENDED or UNAVAILABLE. Results are cached for 60 s and concurrent callers share one computation. An expired result less than 10 min old is served at once while a refresh runs; its own `checked_at` shows its age. The cache is warmed at startup. A cold computation takes about 5–35 s, depending on how fast USGS and EarthScope respond. |
| `/api/health` | `{ok, hansLive, hansStale, latestNoticeId, newsCount, newsFailedFeeds, earlyWarning, checkedAt}`. It refreshes HANS and news through the same caches. `earlyWarning` is the last cached early-warning summary, or null; the health check never waits for it. |

## Layout

- `frontend/`: the Vite + React 19 + Tailwind 3 UI. `frontend/postcss.config.js` holds the Tailwind config, and the build runs from `frontend/` so its content globs resolve.
- `server.mjs`: the static server and API.
- `early-warning.mjs`: the early-warning screen. It contains the HANS notice parser, a PNG decoder for the UWD tilt plot, a Steim-2 decoder for HV.UWE.QC.HHZ, the earthquake counts and the `report()` scoring rules, all ported from the verified hourly_prob.py screen.
- `frontend/src/TopPanel.tsx`: the top-of-page early-warning banner, precursor checklist and Episode 59 timing panel.
- `screens/`: verification screenshots at 390×844 and 1440×900.
- `backend/`: the original Retool functions, kept for reference only. The server does not use them; it contains a port of the same logic.
