# Security checklist

Use before each release and when adding endpoints. Items marked (auto) are enforced by tests or CI.

## Every change
- [ ] (auto) `pytest tests` passes, including `test_access_matrix.py` (role checks on every route).
- [ ] New endpoint uses `get_current_admin` / `require_super_admin` / `get_current_rider` /
      `get_current_customer` unless it is deliberately public; public endpoints have a rate limit.
- [ ] Endpoints taking an ID filter by the caller (`brand_id`, `rider.id`, `user_id`), not just by ID.
- [ ] Uploads: size limit, type allowlist, content type chosen by the server, private folder if personal
      data (`storage_service.PRIVATE_FOLDERS`).
- [ ] No secrets in code, docs, tests or front-end env vars (`VITE_*`, `EXPO_PUBLIC_*`, `NEXT_PUBLIC_*`
      are public).
- [ ] Error replies use fixed messages; never return exception text from outside services.
- [ ] Outbound HTTP only to fixed hosts; never fetch a user-supplied URL without a host allowlist.

## Before deploying
- [ ] Database migrations run on production **before** the code that needs them.
- [ ] `pip-audit -r backend/requirements.txt` and `npm audit --omit=dev` in `frontend/`, `landing/` reviewed.
- [ ] New `public` tables: RLS on (the startup/lock-down step does this locally; check on production).
- [ ] Google Play review logins still work (rider and brand), and are still flagged `is_review_account`.

## Periodically
- [ ] Rotate secrets if they were ever shared (chat, screenshots, email).
- [ ] Check Supabase: RLS on every `public` table, storage bucket private, no unexpected policies.
- [ ] Check 2Factor balance and SMS volume for abuse.
- [ ] Review admin accounts and remove unused ones.
