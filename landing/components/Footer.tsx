"use client";

import Link from "next/link";
import { LEGAL } from "@/lib/legal";
import { SERVICES } from "@/lib/services";
import { footerProduct, site, team } from "@/lib/site";
import { useContact } from "./Contact";
import GooglePlayBadge from "./GooglePlayBadge";
import Logo from "./Logo";
import { WhatsAppIcon } from "./WhatsAppIcon";
import s from "./Footer.module.css";

/** Opens the website chat (ChatWidget listens for this event). */
const openChat = () => window.dispatchEvent(new Event("flexriders:open-chat"));

const initials = (name: string) =>
  name
    .split(" ")
    .map((w) => w[0])
    .join("");

/** linkBase "/" on other pages, so the homepage section links (#faq, …) point back to the homepage. */
export default function Footer({ linkBase = "" }: { linkBase?: string }) {
  const openContact = useContact();
  return (
    <footer className={`theme-dark ${s.footer}`}>
      <div className={`container ${s.grid}`}>
        <div className={s.brand}>
          <Logo height={24} tone="light" />
          <p>Bike and auto rickshaw advertising for local brands, run by verified riders and photo-checked every day.</p>
          <ul className={s.reach}>
            <li>
              <button onClick={openChat} className={s.chat}>
                <ChatIcon /> Chat with us
              </button>
            </li>
            <li>
              <a href={site.phone.whatsapp} target="_blank" rel="noopener noreferrer">
                <WhatsAppIcon size={16} /> WhatsApp
              </a>
            </li>
            <li>
              <a href={`tel:${site.phone.tel}`}>
                <PhoneIcon /> {site.phone.display}
              </a>
            </li>
            <li>
              <a href={`mailto:${LEGAL.email}`}>
                <MailIcon /> {LEGAL.email}
              </a>
            </li>
          </ul>
          <ul className={s.social} aria-label="Follow FlexRiders">
            <li>
              <a href={site.social.instagram} target="_blank" rel="noopener noreferrer" aria-label="FlexRiders on Instagram">
                <InstagramIcon />
              </a>
            </li>
            <li>
              <a href={site.social.youtube} target="_blank" rel="noopener noreferrer" aria-label="FlexRiders on YouTube">
                <YouTubeIcon />
              </a>
            </li>
          </ul>
          <GooglePlayBadge className={s.play} />
        </div>

        <nav className={s.cols} aria-label="Footer">
          <div>
            <h2>Explore</h2>
            <ul>
              {footerProduct.map((l) => (
                <li key={l.href}>
                  <a href={`${linkBase}${l.href}`}>{l.label === "Product" ? "Overview" : l.label}</a>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2>Services</h2>
            <ul>
              {SERVICES.map((sv) => (
                <li key={sv.slug}>
                  <Link href={`/${sv.slug}`}>{sv.h1}</Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2>Company</h2>
            <ul>
              <li>
                <a href={`${linkBase}#top`}>About</a>
              </li>
              <li>
                <button onClick={() => openContact("talk")}>Contact</button>
              </li>
              <li>
                <button onClick={() => openContact("support")}>Support</button>
              </li>
              <li>
                <a href={site.brandUrl}>Brand login</a>
              </li>
            </ul>
          </div>
          <div>
            <h2>Legal</h2>
            <ul>
              <li>
                <Link href="/privacy">Privacy</Link>
              </li>
              <li>
                <Link href="/terms">Terms</Link>
              </li>
              <li>
                <Link href="/delete-account">Delete account</Link>
              </li>
              <li>
                <Link href="/credits">Credits</Link>
              </li>
            </ul>
          </div>
        </nav>
      </div>

      <div id="founders" className={`container ${s.team}`} aria-labelledby="founders-title">
        <h2 id="founders-title">Our team</h2>
        <ul>
          {team.map((f) => (
            <li key={f.name}>
              <span className={s.initials} aria-hidden="true">
                {initials(f.name)}
              </span>
              <span>
                <b>{f.name}</b>
                <em>{f.role}</em>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className={`container ${s.bottom}`}>
        <p>© {new Date().getFullYear()} {LEGAL.company}. All rights reserved.</p>
        <p>Based in {LEGAL.address}</p>
      </div>
    </footer>
  );
}

const ChatIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
  </svg>
);
const PhoneIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
  </svg>
);
const MailIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2" y="4" width="20" height="16" rx="2" />
    <path d="m22 7-10 6L2 7" />
  </svg>
);
const InstagramIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="5" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
  </svg>
);
const YouTubeIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8z" />
    <path fill="#0b1220" d="M9.75 15.5V8.5L15.8 12z" />
  </svg>
);
