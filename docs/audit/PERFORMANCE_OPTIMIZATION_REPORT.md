# Performance optimization report

Date: 2 January 2027. Baseline: [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md). Findings:
[PERFORMANCE_AUDIT.md](PERFORMANCE_AUDIT.md). No feature was removed and no API response changed.

## Changes

### 1. Database connection pool on Render (finding P1)

`backend/app/core/database.py`: the pool choice moved into `engine_options()`. Real serverless hosting
(production and not `RENDER`) keeps `NullPool`; an always-running server (Render sets `RENDER=true`) uses the
small pool that local development already used (5 + 3 overflow, under Supabase's 15-client limit; recycle
300 s; pre-ping on).

| Request with 4 queries (measured from India against the production database, read-only) | Median |
|---|---|
| New connection per request (before) | 528 ms |
| Pooled connection (after) | 323 ms |

Test: `tests/test_database_pool.py`.

### 2. Fewer database round trips (finding P2)

- Campaign riders, photos and payouts load their related rows in batches (`selectinload`).
- Campaign lists (admin, brand, rider app) batch-load assignments, extensions, brand kit and feature
  switches (`campaign_service.LIST_LOAD`).
- `slots_reserved()` counts riders and pending join requests in one query instead of two; the campaign
  card reuses that number instead of counting again; `campaign_stats()` derives "slots used" from the
  per-status counts it already has.

Queries per screen, local test database with 24 riders, 6 live campaigns:

| Screen | Before | After |
|---|---|---|
| admin campaign list | 105 | 61 |
| admin campaign riders | 25 | 12 |
| admin campaign photos | 25 | 12 |
| admin campaign payouts | 14 | 7 |
| admin campaign summary | 23 | 17 |
| admin campaign page | 20 | 15 |
| rider app campaign list | 55 | 40 |
| rider app campaign page | 32 | 19 |
| brand campaign list | 69 | 49 |
| brand dashboard | 63 | 52 |
| all 26 measured screens | 600 | 444 |

Riders, photos and payouts no longer grow with the number of riders (they did by 2–4 queries per rider).

**Same output:** all 26 responses were saved before and after and compared with timestamps and random
test values masked: identical. Regression guard: `tests/test_query_budget.py` (fails on the old code:
17 → 33 queries when riders are added; passes now).

### 3. Website 3D showroom (finding P3)

`landing/components/Showroom3D.tsx`, `deploy/cloudflare/{build.sh,worker.js,wrangler.jsonc}`:

- The bike and rider models load when a visitor points at, focuses or touches "Bike", instead of 1.5 s
  after every page load.
- While the vehicle only turns by itself, the scene draws 30 frames a second instead of 60; dragging, the
  brand preview and the entrance animation stay at full rate.
- Phones render at up to 1.5× pixel density instead of 1.75×.
- The build writes gzip copies of the models; the Worker serves them (`Content-Encoding: gzip`) to browsers
  that accept gzip. Verified locally: decoded files are byte-identical to the originals.

| Model | Before (bytes sent) | After |
|---|---|---|
| auto.glb | 843,092 | 736,274 |
| bike.glb | 1,695,428 | 1,289,088 (and only when asked for) |
| rider.glb | 418,688 | 358,773 (and only when asked for) |

Lighthouse (mobile), same local Worker setup, median of 3 runs each:

| | Before | After |
|---|---|---|
| Page weight | 3,776 KiB | 1,606 KiB |
| Script CPU | 2.7 s | 2.3 s |
| Performance score | 67 | 68 |
| Total blocking time | 910 ms | 906 ms |
| LCP | 4.0 s | 3.8 s |

The score and blocking time didn't move: the blocking comes from parsing and setting up the 3D scene, not
from the frame rate. Browser check: the auto loads on open, the bike is not fetched until "Bike" is
hovered, then loads and shows; no console errors.

Note: Cloudflare (and the local Worker runtime) normalise `Accept-Encoding` before the Worker sees it, so a
client that refuses gzip still receives gzip. All browsers accept gzip.

## Verification

- Backend: full suite 358 passed (Python 3.12), including the new pool and query-budget tests.
- Website and dashboard build; website served through the local Worker; browser test of the showroom.

## Live results

To be measured after deployment: the same API timing script against `flexriders.in` and Render, and
Lighthouse on the live website.
