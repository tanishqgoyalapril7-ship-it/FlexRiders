#!/bin/sh
# Builds public/ for the Cloudflare Worker: the website (landing/, static export) at /, and the
# admin/brand dashboard (frontend/, built for /admin/) under /admin/.
set -e
cd "$(dirname "$0")"
ROOT="$(cd ../.. && pwd)"
rm -rf public
(cd "$ROOT/landing" && rm -rf out && STATIC_EXPORT=1 NEXT_PUBLIC_SITE_URL="${SITE_URL:-https://flexriders.in}" npx next build)
(cd "$ROOT/frontend" && rm -rf dist && npm run build:admin)
cp -R "$ROOT/landing/out" public
# 3D models: Cloudflare doesn't compress .glb files, so ship gzip copies the Worker serves to browsers.
for f in public/models/*.glb; do gzip -9 -k -n "$f"; done
mkdir -p public/admin
cp -R "$ROOT/frontend/dist/." public/admin/
# Hardening headers for the website files the asset store serves directly (the Worker adds them to the rest).
cat > public/_headers <<'H'
/*
  X-Frame-Options: DENY
  Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'self'
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  Strict-Transport-Security: max-age=31536000; includeSubDomains
H
echo "public/ ready: $(du -sh public | cut -f1)"
