# Security fixes (Phase 2)

Only fixed issues are listed here: this repository is public. The full audit, including open items and
owner actions, is kept privately.

| Severity | Fix | Files | Verified by |
|---|---|---|---|
| High | Optional origin guard: with `ORIGIN_SECRET` set, the API serves only requests that carry the secret header added by the Cloudflare Worker (so `X-Forwarded-For`, used by rate limits, can't be forged by calling the hosting address directly). `/health` stays open. The Worker drops any client-sent `X-Origin-Secret`. | `backend/app/main.py`, `backend/app/core/config.py`, `deploy/cloudflare/worker.js` | `tests/test_client_address.py` |
| High | Pillow raised to 13.x (image decoding of uploaded photos had published advisories) | `backend/requirements.txt` | full backend suite on Python 3.12; `pip-audit` clean |
| Medium | Brand campaign documents: allowlisted types, content type chosen by the server, at most 20 per campaign; no crash with local storage | `backend/app/api/v1/endpoints/customer.py` | `tests/test_brand_documents.py` |
| Medium | `python-jose` replaced with `PyJWT` (same HS256 tokens; existing logins stay valid) | `backend/app/core/security.py`, `backend/requirements.txt` | full suite; old-token compatibility check |
| Low | Website on Next.js 16.5.3 (Next 15 / PostCSS advisories) | `landing/package.json`, `landing/package-lock.json`, `landing/tsconfig.json` (rewritten by Next) | static build; visible text of all pages identical to the previous build; `npm audit` clean |

New regression guard: `tests/test_access_matrix.py` walks every API route and checks that anonymous
callers, riders, brands and plain admins are refused wherever their role isn't allowed. It also asserts
that route discovery finds the routes (FastAPI 0.17x changed how included routers are exposed).

## Turning on the origin guard

1. Deploy the backend (the guard is off while `ORIGIN_SECRET` is empty).
2. Generate a long random value and set it as a Worker secret:
   `npx wrangler secret put ORIGIN_SECRET` (in `deploy/cloudflare`).
3. Set the same value as `ORIGIN_SECRET` in the Render service environment and redeploy.
4. Check: `https://flexriders.in/api/v1/public/app-config` → 200;
   `https://flexriders-api.onrender.com/api/v1/public/app-config` → 403; `/health` on both → 200.
