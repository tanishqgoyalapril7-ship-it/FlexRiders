export const site = {
  name: "Flex Riders",
  title: "FlexRiders: Bike & Auto Rickshaw Advertising in Gurugram",
  description:
    "FlexRiders (Flex Riders): bike and auto rickshaw advertising for local brands in Gurugram. Choose your area and track photo-verified campaigns. Riders earn a daily rate.",
  // Set NEXT_PUBLIC_SITE_URL in production so Open Graph URLs resolve absolutely.
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  // Brand web portal (its own login): flexriders.in/brand in production, the dashboard's dev server locally.
  brandUrl:
    process.env.NEXT_PUBLIC_BRAND_URL ??
    (process.env.NODE_ENV === "production" ? "/brand" : "http://localhost:5180/brand"),
  // The Flex Riders app (riders and brands) on Google Play.
  playStoreUrl: "https://play.google.com/store/apps/details?id=com.flexriders.app",
  // Official social accounts.
  social: {
    instagram: "https://www.instagram.com/flexriders.in/",
    youtube: "https://www.youtube.com/@flexriders",
  },
  // FlexRiders call / WhatsApp number. Temporary (owner, 2026-11-17) while +91 93063 20278 is blocked.
  phone: {
    display: "+91 70155 46885",
    tel: "+917015546885",
    whatsapp: `https://wa.me/917015546885?text=${encodeURIComponent("Hi FlexRiders, I'd like to know more.")}`,
  },
};

export type NavLink = { label: string; href: `#${string}` };

export const navLinks: NavLink[] = [
  { label: "Product", href: "#product" },
  { label: "For Brands", href: "#brands" },
  { label: "For Riders", href: "#riders" },
  { label: "For Customers", href: "#customers" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "About", href: "#about" },
];

export const footerProduct: NavLink[] = [
  ...navLinks.filter((l) => l.href !== "#about"), // "About us" sits under Company
  { label: "Trust & Operations", href: "#operations" },
  { label: "FAQ", href: "#faq" },
];

/** The people behind Flex Riders (shown in the footer and in the site's structured data). */
export type Member = { name: string; role: string; photo?: string };

export const founders: Member[] = [
  // photo: portrait file name in /public/images/team (<name>.webp)
  { name: "Adarsh Chandel", role: "Founder & CEO", photo: "adarsh" },
  { name: "Tanishq Goyal", role: "Co-founder & CTO", photo: "tanishq" },
];

/** Everyone shown under "Meet the Minds" in About Us: the founders, then the rest of the leadership. */
export const team: Member[] = [...founders];
