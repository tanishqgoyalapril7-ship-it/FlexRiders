# Performance baseline

Measured on 2 January 2027, before the Phase 3 changes. Every number below was measured; nothing is
estimated. Client: a Mac in India on a home connection. Hosting: Cloudflare Worker (website, dashboard,
`/api` proxy) → Render free web service (Singapore) → Supabase Postgres (Mumbai).

## 1. API response times (live)

Warm connection, 7 requests per endpoint, review accounts, read-only calls.

### Through `https://flexriders.in/api/v1` (what the apps use)

| Caller | Endpoint | Median | p90 |
|---|---|---|---|
| anyone | `/public/app-config` (no database) | 829 ms | 897 ms |
| anyone | `/public/campaigns` | 1,619 ms | 2,610 ms |
| rider | `/riders/me` | 1,352 ms | 1,412 ms |
| rider | `/riders/me/campaigns` | 1,453 ms | 1,748 ms |
| rider | `/riders/me/earnings` | 1,211 ms | 1,578 ms |
| rider | `/notifications` (2-byte reply) | 995 ms | 1,110 ms |
| brand | `/customer/dashboard` | 1,214 ms | 1,278 ms |
| brand | `/customer/campaigns` | 1,023 ms | 1,129 ms |
| rider | `/auth/login` (one call) | 3,486 ms | — |

### Directly on Render (skipping Cloudflare), same calls

| Endpoint | Median | Note |
|---|---|---|
| `/health` | 108 ms | no database |
| `/public/app-config` | 115 ms | no database |
| `/notifications` (rider) | 706 ms | ~3 queries |
| `/riders/me` | 1,073 ms | |
| `/riders/me/campaigns` | 1,167 ms | |
| `/customer/dashboard` | 962 ms | |
| `/auth/login` | 7,471 ms | one call |

**Reading:** a call with no database work takes ~115 ms; any call that touches the database takes
700–1,100 ms even when it returns almost nothing. The gap is the database connection (see §3).

### Cloudflare hop

| Path | Median | Range |
|---|---|---|
| `flexriders.in/robots.txt` (static, served by Cloudflare only) | 255 ms | 220–301 ms |
| `flexriders.in/api/v1/public/app-config` | 220–520 ms | 138–1,465 ms across runs |
| `flexriders-api.onrender.com/api/v1/public/app-config` | 113 ms | 111–118 ms |

`flexriders.in` is served from Cloudflare's **Singapore** data centre (`colo=SIN`) for this client; Render's
own address is served from **Mumbai** (`colo=BOM`). The free Cloudflare plan routes Indian visitors through
Singapore, which adds a variable 100–400 ms per request.

## 2. Database

| Measurement | Value |
|---|---|
| New connection to the Supabase pooler (from India) | 282 ms median (270–506) |
| One query on an open connection (from India) | 44 ms median |
| Request with 4 queries, new connection each time (the setting in production) | 528 ms median |
| Request with 4 queries, pooled connection | 323 ms median |
| `pgbouncer.get_auth` calls since stats reset (one per new connection) | 555,760 |
| Slowest application query (mean, `pg_stat_statements`) | < 1 ms |
| Production data | 1 campaign, 5 assignments, 110 riders, 4 brands, 1,012 notifications |

The database itself is fast; the cost is round trips and connection setup.

## 3. Queries per request

Local test database built through the API: 24 riders, 3 or 6 live campaigns, 2 photos per rider.

| Endpoint | 12 riders | 24 riders | 3 campaigns | 6 campaigns |
|---|---|---|---|---|
| admin `/campaigns` (list) | 54 | 54 | 53 | 105 |
| admin `/campaigns/{id}/riders` | 25 | 41 | | |
| admin `/campaigns/{id}/photos` | 25 | 41 | | |
| admin `/campaigns/{id}/payouts` | 14 | 22 | | |
| admin `/reports/dashboard` | 40 | 40 | 40 | 40 |
| rider `/riders/me/campaigns` | 43 | 43 | 36 | 55 |
| brand `/customer/campaigns` | 36 | 36 | 31 | 69 |
| brand `/customer/dashboard` | 38 | 38 | 34 | 63 |
| all 26 measured screens (6 campaigns) | | | | 600 |

## 4. Password check

All 116 accounts use bcrypt cost 12. One check takes **234 ms on an Apple-silicon Mac**. Render's free plan
has a fraction of one CPU, which explains most of the 3.5–7.5 s login time.

## 5. Website and dashboard (Lighthouse 12, mobile, simulated throttling)

| Page | Run | Performance | LCP | Total blocking time | Page weight |
|---|---|---|---|---|---|
| flexriders.in (live) | first run | 35 | 6.4 s | 12,970 ms | 3,245 KiB |
| flexriders.in (live) | repeat run 1 | 57 | 3.5 s | 1,240 ms | 1,589 KiB |
| flexriders.in (live) | repeat run 2 | 57 | 3.4 s | 1,320 ms | 1,589 KiB |
| flexriders.in/admin (live) | one run | 70 | 5.0 s | 20 ms | 454 KiB |
| website, original code, local Worker | median of 3 | 67 | 4.0 s | 910 ms | 3,776 KiB |

Accessibility 97, best practices 100, SEO 100 on the website; dashboard accessibility 90 and SEO 66 (the
dashboard is deliberately `noindex`).

Largest website downloads: `bike.glb` 1,696 KB, `auto.glb` 844 KB, `rider.glb` 419 KB (3D models; sent
**uncompressed** — Cloudflare doesn't compress `.glb`), React 229 KB, animation library 150 KB, logo PNG
143 KB. HTML, JS and CSS are Brotli-compressed. The 3D scene redrew at 60 fps with soft shadows and
anti-aliasing; the WebGL script was the largest CPU user in every run.

Dashboard bundle: main script 883 KB (238 KB gzip), 3D studio chunk 701 KB (186 KB gzip, loaded only on the
Brand Studio page), CSS 94 KB (21 KB gzip).

## Not measured

- The Android app's start-up time and bundle size (needs a device run).
- Real-user metrics (no analytics for Core Web Vitals is installed).
