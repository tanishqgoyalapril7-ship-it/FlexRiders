/**
 * flexriders.in on Cloudflare (Workers + static assets, free plan).
 *
 *   /api/v1/*, /uploads/*        → the FlexRiders API (API_ORIGIN, e.g. https://api.flexriders.in)
 *   /admin, /brand, /campaign/*  → the admin / brand dashboard (single-page app in /admin/)
 *   everything else              → the website (static export of landing/)
 *
 * Every response gets the same browser hardening headers the Vercel setup used.
 */
const SECURITY_HEADERS = {
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};
// The website never needs these; the dashboard (photo upload, route maps) does, so it's only set there.
const SITE_PERMISSIONS = "camera=(), microphone=(), geolocation=(), payment=()";

const isApi = (p) => p.startsWith("/api/") || p.startsWith("/uploads/");
const isDashboard = (p) =>
  p === "/admin" || p.startsWith("/admin/") || p === "/brand" || p.startsWith("/brand/") || p.startsWith("/campaign/");

function harden(res, path) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  if (!isDashboard(path)) out.headers.set("Permissions-Policy", SITE_PERMISSIONS);
  return out;
}

async function proxyApi(request, env, url) {
  if (!env.API_ORIGIN) {
    return Response.json({ detail: "FlexRiders is being moved to a new server. Please try again shortly." }, { status: 503 });
  }
  const target = new URL(url.pathname + url.search, env.API_ORIGIN);
  const headers = new Headers(request.headers);
  // The API rate-limits by the first X-Forwarded-For address: set it from Cloudflare, never from the client.
  const ip = request.headers.get("CF-Connecting-IP") || "";
  headers.set("X-Forwarded-For", ip);
  headers.set("X-Forwarded-Proto", "https");
  headers.set("X-Forwarded-Host", url.host);
  // Proves to the API that the request came through here; a value sent by the client is never passed on.
  headers.delete("X-Origin-Secret");
  if (env.ORIGIN_SECRET) headers.set("X-Origin-Secret", env.ORIGIN_SECRET);
  const init = { method: request.method, headers, redirect: "manual" };
  if (!["GET", "HEAD"].includes(request.method)) init.body = request.body;
  const res = await fetch(target, init);
  // API responses (JSON, photos) pass through untouched apart from the hardening headers.
  return res;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (url.hostname === "www.flexriders.in") {
      url.hostname = "flexriders.in";
      return Response.redirect(url.toString(), 301);
    }
    if (isApi(path)) return harden(await proxyApi(request, env, url), path);

    if (isDashboard(path)) {
      // Files (scripts, icons, service worker) are served as they are; every other dashboard address
      // (/admin/..., /brand/..., /campaign/<slug>) is a client-side route and gets the dashboard's index.html.
      const isFile = path.startsWith("/admin/") && /\.[a-z0-9]+$/i.test(path);
      const res = isFile
        ? await env.ASSETS.fetch(request)
        : await env.ASSETS.fetch(new Request(new URL("/admin/", url), request));
      const out = harden(res, path);
      if (!path.startsWith("/admin/assets/")) out.headers.set("Cache-Control", "no-cache");
      // Login pages and dashboards are not for search results.
      out.headers.set("X-Robots-Tag", "noindex, nofollow");
      return out;
    }
    return harden(await env.ASSETS.fetch(request), path);
  },
};
