# Performance audit

Date: 2 January 2027. Measurements: [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md). Changes made:
[PERFORMANCE_OPTIMIZATION_REPORT.md](PERFORMANCE_OPTIMIZATION_REPORT.md).

## Where the time goes

A logged-in app screen took about 1–1.5 s per API call. Broken down (medians):

| Part | Cost | Evidence |
|---|---|---|
| Phone → Cloudflare (Singapore) → Render | 100–400 ms, variable | same call via Render's own address: 113 ms steady |
| New database connection on every request | ~300–600 ms | no-DB call 115 ms vs 2-query call 706 ms on Render; 555,760 pooler logins |
| Database round trips (one per query) | ~40–60 ms each | 44 ms per query from India; up to 105 queries per screen |
| Query execution inside Postgres | < 1 ms each | `pg_stat_statements` |
| Login password check | ~2–3 s on Render free | bcrypt cost 12 = 234 ms on a Mac; free plan has a fraction of a CPU |

## Findings

| # | Finding | Impact | Status |
|---|---|---|---|
| P1 | **No database connection pool in production.** `VERCEL=1` (used to mean "production") also switched on the serverless setting `NullPool`, so the always-running Render server opened and closed a database connection for every request. | High: ~0.2–0.6 s on every logged-in call | Fixed (pool on Render; Vercel unchanged) |
| P2 | **One-query-per-row loading** on campaign screens: riders, photos and payouts ran 2–4 queries per rider; campaign lists ran 10–17 per campaign; slot counts ran 2 queries and were recomputed up to 4 times per campaign. | Medium today (1 live campaign), grows with every campaign and rider | Largely fixed (600 → 444 queries over 26 screens; per-rider growth removed) |
| P3 | **Website 3D scene:** the bike and rider models (2.1 MB) downloaded automatically 1.5 s after the page loaded, though most visitors never open the bike; models sent uncompressed; scene redrawn at 60 fps while idle. | Medium: 2.1 MB extra per visit on mobile data; CPU and battery | Fixed (load on intent, gzip, 30 fps idle, lower phone pixel density) |
| P4 | **Cloudflare free plan routes Indian visitors via Singapore** (`colo=SIN`), adding 100–400 ms per API call, variable. | Medium | Not changed: see options below |
| P5 | **Login takes 3.5–7.5 s**: bcrypt cost 12 on Render's free CPU share. | Medium (once per login) | Not changed: lowering the cost weakens password storage |
| P6 | Each request spends 2 extra round trips on `BEGIN`/`ROLLBACK` plus 1 on the pool's connection check. | Low–medium (~100–150 ms per call) | Not changed: see options below |
| P7 | Remaining per-campaign queries in the admin campaign list (~10 per campaign), brand dashboard and rider campaign list (status sync and per-campaign terms/applications). | Low today | Open (measure again when there are 10+ campaigns) |
| P8 | `/reports/dashboard` runs 40 queries (fixed, does not grow). | Low (admin only) | Open |
| P9 | Dashboard main script is 883 KB (238 KB gzip); 3D studio is already split out. | Low (admins on desktop) | Open |
| P10 | Logo PNG is 143 KB. | Low | Open |

Already in good shape: HTML/JS/CSS are Brotli-compressed; the 3D library loads only after the page has
painted and pauses off-screen and in background tabs; admin lists load only what the current page needs;
notifications are capped at 50; all app queries run under 1 ms inside the database.

## Options that need an owner decision

1. **Render Starter ($7/month, 0.5 CPU, no sleep):** the simplest fix for slow logins (P5) and general
   headroom. The free instance also sleeps after 15 idle minutes (the 1-minute reminder cron keeps it awake).
2. **Skip the Singapore hop (P4):** point the apps at an API address served directly by Render (for example
   `api.flexriders.in` as a Render custom domain). Needs a new app release and a different way to protect the
   rate limits (the Phase 2 origin secret relies on the Worker). Measure first with a test build.
3. **Cloudflare Pro ($25/month)** typically serves Indian visitors from Indian data centres; not needed if
   option 2 is taken.
4. **Fewer round trips per request (P6):** read-only requests could skip `BEGIN`/`ROLLBACK`
   (autocommit reads), and the pool check could run only after idle periods. Worth ~100 ms per call; touches
   every endpoint's transaction handling, so it should be its own change with its own testing.
