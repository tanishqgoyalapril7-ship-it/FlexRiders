# Refactoring report (Phase 1)

Every change keeps behaviour and UI the same. Nothing user-visible changed except finding #1 (the
closing snapshot now also keeps the brand's name).

## Changes

| Change | Files | Why | Verified by |
|---|---|---|---|
| Keep the brand name in the closing snapshot as `brand_name` | `backend/app/services/fulfillment_service.py` | Duplicate dict key overwrote the name | New assertions in `tests/test_fulfillment.py::test_closing_snapshot_is_immutable` (fail before the fix) |
| Rename shadowing local `status` → `campaign_status` | `backend/app/api/v1/endpoints/reports.py` | Avoid hiding `fastapi.status` | Report tests, full suite |
| One caller-address helper | new `backend/app/core/client_address.py`; `geo.py`, `enquiries.py`, `offers.py`, `password.py` | Four copies of the same rate-limit logic; one place to harden later | New `tests/test_client_address.py`; rate-limit suites (`test_sms_otp`, `test_password_recovery`, `test_enquiries`, `test_redeem_offer`, `test_geo_targeting`) |
| Remove 44 unused imports | 19 backend files | Dead code | `ruff check --select F` clean; full test suite |
| Remove unused variable | `backend/app/services/bonus_service.py` | Dead code | Bonus tests |
| Remove 53 unused imports | 23 dashboard / app files | Dead code | ESLint `no-undef` clean; script check that no removed name is used in its file; dashboard build; app bundle export |
| Delete unused mock-data module | `landing/lib/demo.ts` | Dead code, and the project avoids dummy data | Website static build |

## Deliberately not changed

- Large files (`campaigns.py` 2.5k lines, `campaign_service.py`, mobile `App.js`, `BrandPortal.jsx`,
  `CampaignDetailView.jsx`). Splitting them without UI tests risks regressions; listed in TECHNICAL_DEBT.md
  with a suggested order.
- Unused state variables in the app (finding #10) — may be unfinished features; the owner decides.
- `raise … from` style (B904) — no behaviour impact.
