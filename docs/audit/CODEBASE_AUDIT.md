# Codebase audit (Phase 1)

Date: 2 January 2027. Branch `chore/audit-hardening`, starting from `0500956`.
Scope: `backend/`, `frontend/src`, `mobile/src` + `mobile/App.js`, `landing/`, `deploy/cloudflare/`.
Security findings are kept out of this public repository (see "Security" below).

## Baseline before changes

| Check | Result |
|---|---|
| Backend tests (`pytest tests`) | 337 passed |
| Dashboard build (`vite build`) | passes |
| Website build (`next build`, static export) | passes |
| App JavaScript bundle (`expo export --platform android`) | passes |
| Frontend / app / website tests | none exist |
| Linters configured in the repo | none (`landing` has `next lint` script only) |
| CI | none (no `.github/workflows`) |

Size: backend 21.5k lines (69 files), dashboard 19.3k (55), app 15.4k (63), website 3.4k.

## Tools used

- `ruff` (rules F, E9, B, SIM) and `vulture` (confidence ≥ 80) on `backend/app`.
- ESLint 9 with `no-undef`, `no-unused-vars`, `no-dupe-keys`, `no-duplicate-case`, `no-unreachable`,
  `react-hooks/rules-of-hooks`, `react/jsx-uses-vars` on dashboard and app.
- Import-graph search for files nothing imports (checked by hand before any deletion).

## Findings

| # | Severity | Where | Finding | Status |
|---|---|---|---|---|
| 1 | Medium (bug) | `backend/app/services/fulfillment_service.py:632,651` | The closing snapshot dict set `"brand"` twice: the brand **name**, then the brand money breakdown, so the name was silently lost. | Fixed: name stored as `brand_name`; regression test in `tests/test_fulfillment.py` |
| 2 | Low (latent bug) | `backend/app/api/v1/endpoints/reports.py:360` | Local variable `status` shadowed FastAPI's `status` module inside the report function; any later `status.HTTP_…` there would crash. | Fixed: renamed to `campaign_status` |
| 3 | Low (duplication) | `geo.py`, `enquiries.py`, `offers.py`, `password.py` | The caller-address logic for rate limits was copied four times (the login guard borrows it from `password.py`). | Fixed: one helper `app/core/client_address.py` with unit tests |
| 4 | Low (dead code) | 19 backend files | 44 unused imports | Removed |
| 5 | Low (dead code) | 23 dashboard/app files | 53 unused imports | Removed; checked each removed name is not used in its file |
| 6 | Low (dead code) | `backend/app/services/bonus_service.py:99` | Unused variable `paid_text` | Removed |
| 7 | Low (dead data) | `landing/lib/demo.ts` | Unused mock data module (nothing imports it) | Deleted |
| 8 | Info | `backend` | 523 × ruff B008 (`Depends()` in defaults) | Not a problem: FastAPI's standard pattern |
| 9 | Info | `backend` | 77 × B904 (`raise` inside `except` without `from`) | Tracked in TECHNICAL_DEBT.md |
| 10 | Info | app | Unused state: `knownDevice`, `otpLogin` (`App.js`), `loading` (`CustomerApp.js`), setters `setLanguages`, `setBudgetType` (`CustomerCreateWizardScreen.js`), `colors` (`CampaignViews.js`) | Left: they may be half-finished features; tracked in TECHNICAL_DEBT.md |
| 11 | Info | many | Very large files (see TECHNICAL_DEBT.md) | Tracked, not split (risk of regressions without UI tests) |

ESLint found no undefined names, no duplicate keys or cases, and no rules-of-hooks violations.

### False positives checked and kept

An automated "nothing imports this" search first flagged five website files (`Devices.tsx`, `Reveal.tsx`,
`Showroom3D.tsx`, `lib/useTilt.ts`, `lib/proof.ts`). They are used from `landing/sections/`; the search had
missed that folder. The website build caught it; the files were restored before any commit.
`frontend/src/main.jsx` is the Vite entry point (referenced from `index.html`).

## Security

Security findings are written to a private report outside the repository (the repository is public).
Only fixed issues are described in public files.

## Verification after the changes

- `pytest tests`: 340 passed (337 before + 3 new helper tests; the snapshot test gained assertions).
- Dashboard `vite build`, website static `next build`, app `expo export --platform android`: all pass.
