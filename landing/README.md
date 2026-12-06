# Flex Riders — Marketing Landing Page

The public landing page for Flex Riders, built with Next.js 15 (App Router), Framer Motion and Lenis.

## Run

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm start   # production
```

The pages render without the backend. The enquiry form and the `/delete-account` form post to `/api/v1/…`,
which is only forwarded when `BACKEND_URL` is set. To test them locally, start the backend (see the root
README) and run:

```bash
BACKEND_URL=http://127.0.0.1:8000 npm run dev
```

## Configuration

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Public URL, used for canonical, Open Graph, sitemap and structured-data links. Defaults to `http://localhost:3000`. |
| `NEXT_PUBLIC_BRAND_URL` | Where **Brand Login** (nav, For Brands, footer) goes: the brand web portal, which has its own login. Defaults to `/brand` in production and `http://localhost:5180/brand` locally. |
| `BACKEND_URL` | Backend address. When set, `/api/v1/*` and `/uploads/*` are forwarded to it (see `next.config.ts`). Without it, the forms can't submit. |
| `ADMIN_APP_URL` | Admin dashboard deployment. When set, `/admin`, `/brand` and `/campaign/:slug` are forwarded to it. |
| `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` | Optional Google Search Console "HTML tag" verification code. |

## Structure

```text
app/            layout (SEO metadata, fonts, structured data), homepage, service pages
                (/bike-advertising-gurugram, /auto-rickshaw-advertising-gurugram), /privacy, /terms,
                /delete-account, robots.txt, sitemap.xml, icons
components/     Navbar, Footer, Logo, MagneticButton, Reveal, SmoothScroll, Contact dialog and EnquiryForm,
                Devices (Phone, Browser, StatusPill), AppScreens (rider app mockups: Campaigns, Photos, Earnings),
                ServicePage, LegalPage, LiveStrip, WhatsAppButton, MobileActionBar (phone-only sticky CTA)
sections/       Homepage, in order: Hero, Snapshot, ForBrands, HowItWorks, RiderApp, Trust, Proof, FAQ,
                FinalCTA (enquiry form). Proof renders only when lib/proof.ts has real stats or testimonials.
lib/            site config and nav (site.ts), legal details (legal.ts), service pages (services.ts),
                social proof (proof.ts), mockup demo data (demo.ts), scroll helpers, reduced-motion hook
public/images/  optimised brand assets derived from ../Photos
```

## Notes

- **Product facts.** Copy describing the app (Near You / Opening Soon / My Areas, 48-hour Opening Soon window, radius expansion, Morning/Evening/Night photos, UPI payouts, vehicle types) mirrors the backend and rider app; update it if those rules change.
- **No campaign prices.** The site shows no campaign pricing; cost questions ask brands to enquire for a quote. The ₹/day figures in the mockups are sample rider pay (demo data).
- **Demo data.** Everything shown inside the mockups (riders, brands, campaigns, amounts, IDs) comes from `lib/demo.ts` and is labelled on the page as demonstration data.
- **Features and claims.** The platform is described as managing and tracking payments. It is not described as moving money.
- **Motion.** Framer Motion follows the visitor's reduced-motion setting (`MotionConfig reducedMotion="user"`), and Lenis smooth scrolling is skipped for reduced motion and on touch devices.
- **Hero text never fades in.** The hero copy only slides up. Its initial animation state is in the server-rendered HTML, so starting it at `opacity: 0` would hide the headline until JavaScript loads (and hurt Largest Contentful Paint). Decorative visuals may still fade.
- **Privacy and Terms.** `/privacy` and `/terms` hold the full policies. The business details they show (registered name, address, grievance officer) come from `lib/legal.ts`; confirm every field there before relying on them for Google Play or the DPDP Act. Their versions must match the backend's `PLATFORM_TERMS_VERSION` / `PRIVACY_POLICY_VERSION`.
