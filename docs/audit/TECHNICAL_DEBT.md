# Technical debt register

Ordered by impact. "Effort" is a rough size: S (hours), M (a day or two), L (several days).

| # | Impact | Effort | Item | Recommendation |
|---|---|---|---|---|
| 1 | High | M | No automated checks on GitHub; nothing stops a broken push reaching production | Add CI running backend tests and the three front-end builds on every push and pull request (Phase 4) |
| 2 | High | M | No tests for the dashboard, website or app; only the backend is covered | Start with smoke/build checks in CI, then component tests for login and campaign screens |
| 3 | Medium | S | Production mode is the env var `VERCEL=1` though hosting is now Render | Accept a clearer alias (for example `PRODUCTION=1`) and keep `VERCEL` working |
| 4 | Medium | S | Render does not deploy on push (linked by public URL) | Connect the GitHub app in Render, or keep triggering deploys after backend pushes |
| 5 | Medium | L | `backend/app/api/v1/endpoints/campaigns.py` is 2,504 lines with 81 endpoints | Split by area (admin CRUD, applications, activity/photos, fulfillment, payouts) into separate routers with the same URLs |
| 6 | Medium | L | `backend/app/services/campaign_service.py` 1,838 lines | Split status/slots, assignments and reminders into modules |
| 7 | Medium | L | `mobile/App.js` 1,073 lines holds navigation, data loading and state for the whole rider app | Move screen routing and data loading into hooks/context, once UI tests exist |
| 8 | Medium | M | Dashboard views over 800 lines: `BrandPortal.jsx`, `CampaignDetailView.jsx`, `CampaignModals.jsx`, `App.jsx`, `CampaignFulfillment.jsx`, `CustomerDetailView.jsx` | Extract tab panels into components |
| 9 | Medium | S | Local backend venv is Python 3.9; Render runs 3.12 | Use 3.12 locally so tests match production |
| 10 | Low | S | 77 × `raise` inside `except` without `from` (ruff B904) | Add `from err` / `from None` when touching those functions |
| 11 | Low | S | Unused app state: `knownDevice`, `otpLogin` (`mobile/App.js`), `loading` (`CustomerApp.js`), `setLanguages`, `setBudgetType` (`CustomerCreateWizardScreen.js`), `colors` (`CampaignViews.js`) | Owner to confirm whether these were planned features; remove if not |
| 12 | Low | S | `DEPLOY.md` and `docs/AWS_DEPLOYMENT.md` still describe Vercel/AWS | Rewrite for Cloudflare + Render |
| 13 | Low | S | Mobile `android/` folder is not in Git | Keep, but document the native changes (signing, versionCode) in `mobile/README` |
| 14 | Low | M | SQL migrations are run by hand | Add a migrations log table or a small runner with a dry-run mode |
| 15 | Low | S | Large binary assets in Git (`frontend/public/studio/sky_2k.hdr` 5.3 MB, several PNGs 2 MB+) | Compress or move to storage |
