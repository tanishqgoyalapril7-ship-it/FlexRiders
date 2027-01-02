# FlexRiders architecture overview

Written for developers (and AI agents) who change this codebase. Describes the system as it runs on
2 January 2027, after the move off Vercel.

## What the product does

FlexRiders puts brand advertising on two-wheelers and auto-rickshaws in Gurugram. Brands buy campaigns;
riders join campaigns, carry the branding, share location while riding, and upload proof photos in set
time slots; admins approve riders, photos and payouts. Brands see progress in a portal and a public
campaign link.

## Parts of the system

| Part | Folder | Stack | Served at |
|---|---|---|---|
| Backend API | `backend/` | Python 3.12, FastAPI, SQLAlchemy 2, Pydantic 2 | Render web service `flexriders-api` (free, Singapore), reached through `https://flexriders.in/api/v1` |
| Admin dashboard + brand portal + public campaign page | `frontend/` | React 19, Vite, Tailwind | `https://flexriders.in/admin`, `/brand`, `/campaign/<slug>` (static files on the Cloudflare Worker) |
| Website | `landing/` | Next.js (static export), TypeScript | `https://flexriders.in` (static files on the Cloudflare Worker) |
| Rider + brand mobile app | `mobile/` | Expo SDK 57, React Native 0.86 (new architecture), bare Android project in `mobile/android` (untracked) | Google Play, package `com.flexriders.app` |
| Edge / hosting glue | `deploy/cloudflare/` | Cloudflare Worker (`worker.js`, `wrangler.jsonc`, `build.sh`) | Custom domains `flexriders.in`, `www.flexriders.in` |
| Database, file storage, scheduler | (hosted) | Supabase Postgres (ap-south-1), Supabase Storage bucket `uploads`, `pg_cron` + `pg_net` | — |

## Request flow

```
Phone app / browser
      │  https://flexriders.in/...
      ▼
Cloudflare Worker "flexriders-web"
  ├─ /, /terms, /privacy, … ─────────► static website (landing/out)
  ├─ /admin, /brand, /campaign/* ────► static dashboard (frontend/dist, base /admin/), noindex
  └─ /api/*, /uploads/* ─────────────► proxy to API_ORIGIN (https://flexriders-api.onrender.com)
                                              │
                                              ▼
                                   FastAPI (uvicorn, 1 process)
                                     ├─ Supabase Postgres (SQLAlchemy, NullPool in production)
                                     ├─ Supabase Storage (photos, documents, selfies)
                                     └─ outside services (below)

Supabase pg_cron (every minute) ─► POST https://flexriders.in/api/v1/internal/cron/slot-reminders
                                    (header X-Cron-Secret; also keeps the free Render instance awake)
```

Production mode is switched on by the environment variable `VERCEL=1` (the name is historical). It
disables API docs, the mock OTP login, startup migrations and the background reminder thread, and
requires a non-default `SECRET_KEY`.

## Backend layout

- `app/main.py`: app factory, CORS, security headers, routers.
- `app/api/v1/api.py`: mounts 38 routers (277 endpoints). Biggest: `campaigns.py` (81 endpoints),
  `support.py`, `offers.py`, `customer.py`, `sales.py`, `admin_riders.py`.
- `app/api/deps.py`: authentication dependencies (`get_current_user`, `get_current_admin`, role checks).
- `app/services/`: business logic (campaigns, fulfillment, payments, bonuses, slot reminders, SMS, email,
  storage, realtime, login guard, data admin/reset, AI sales agent).
- `app/models/`: 76 SQLAlchemy models in `all_models.py`, `campaign_models.py`, `offer_models.py`,
  `sales_models.py`.
- `app/core/`: settings (`config.py`), database engine/session (`database.py`), JWT and password hashing
  (`security.py`), caller address for rate limits (`client_address.py`).
- `migrations/`: hand-written SQL files, run on production by hand before code that needs them.
- `tests/`: pytest, 49 files, in-memory SQLite per test via fixtures in `tests/conftest.py`.

## Users and roles

| Role | Signs in with | Uses |
|---|---|---|
| Rider | Mobile number + password, or SMS/voice OTP | Mobile app |
| Brand (customer) | Email or mobile + password | Mobile app (brand mode) and `/brand` portal |
| Admin / super admin | Email + password | `/admin` dashboard |
| Guest | — | Mobile app guest mode, public campaign list, Redeem Offer |

Sessions are JWTs (HS256, 24 h, `ACCESS_TOKEN_EXPIRE_MINUTES`), sent as `Authorization: Bearer`.
Two logins used by Google Play review are flagged `users.is_review_account` and cannot be deleted,
suspended or reset from the admin panel.

## Outside services

| Service | Used for | Setting |
|---|---|---|
| 2Factor.in | SMS and voice OTP | `TWOFACTOR_API_KEY`, `TWOFACTOR_TEMPLATE` |
| Resend | Password-reset / verification / alert emails | `RESEND_API_KEY`, `EMAIL_FROM` (not set on Render yet) |
| Supabase Realtime | Live dashboard updates | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` |
| Web Push (VAPID) | Admin browser alerts | `VAPID_*` (not set on Render yet) |
| Nominatim (OpenStreetMap) | Area search / geocoding | `GEOCODER_URL` |
| Google Maps short links | Target location from a Maps link | resolved server-side, Google hosts only |
| Anthropic API | AI sales command centre | `ANTHROPIC_API_KEY`, `SALES_AI_MODEL` (not set on Render yet) |
| Google Play In-App Updates | Update popup in the app (1.0.16+) | app-config `android_min_version_code` ← `ANDROID_MIN_VERSION_CODE` |

## Build and release

- Backend: Render builds `pip install -r requirements.txt` in `backend/`, starts
  `uvicorn app.main:app --host 0.0.0.0 --port $PORT --proxy-headers --forwarded-allow-ips '*'`.
  Auto-deploy does not fire on push (repo linked by public URL); trigger a deploy after backend pushes.
- Website + dashboard: `deploy/cloudflare/build.sh` then `wrangler deploy` (Node 22).
- App: `cd mobile/android && ./gradlew bundleRelease` (signing from `~/FlexRiders-signing/`), bump
  `versionCode`/`versionName` in both `mobile/app.json` and `android/app/build.gradle`. The owner uploads
  to Play.
