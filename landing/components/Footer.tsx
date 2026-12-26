"use client";

import Link from "next/link";
import { LEGAL } from "@/lib/legal";
import { SERVICES } from "@/lib/services";
import { footerProduct, site, team } from "@/lib/site";
import { useContact } from "./Contact";
import GooglePlayBadge from "./GooglePlayBadge";
import Logo from "./Logo";
import { WhatsAppIcon } from "./WhatsAppButton";
import s from "./Footer.module.css";

/** linkBase "/" on other pages, so the homepage section links (#enquiry, …) point back to the homepage. */
export default function Footer({ linkBase = "" }: { linkBase?: string }) {
  const openContact = useContact();
  return (
    <footer className={`theme-light ${s.footer}`}>
      <div className={`container ${s.top}`}>
        <div className={s.brand}>
          <Logo height={22} tone="dark" />
          <p>Bike and auto rickshaw advertising for local brands, run by verified riders and tracked every day.</p>
          <div className={s.reach}>
            <a href={site.phone.whatsapp} target="_blank" rel="noopener noreferrer" className={s.wa}>
              <WhatsAppIcon />
              WhatsApp us
            </a>
            <a href={`tel:${site.phone.tel}`} className={s.call}>
              Call {site.phone.display}
            </a>
          </div>
          <GooglePlayBadge className={s.play} />
          <div id="founders" className={s.founders} aria-labelledby="founders-title">
            <h2 id="founders-title">Our team</h2>
            <ul>
              {team.map((f) => (
                <li key={f.name}>
                  <span className={s.initials} aria-hidden="true">
                    {f.name
                      .split(" ")
                      .map((w) => w[0])
                      .join("")}
                  </span>
                  <span>
                    <b>{f.name}</b>
                    <em>{f.role}</em>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <nav className={s.cols} aria-label="Footer">
          <div>
            <h2>Product</h2>
            <ul>
              {footerProduct.map((l) => (
                <li key={l.href}>
                  <a href={`${linkBase}${l.href}`}>{l.label}</a>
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
                <a href={site.brandUrl}>Brand Login</a>
              </li>
              <li>
                <Link href="/privacy">Privacy</Link>
              </li>
              <li>
                <Link href="/terms">Terms</Link>
              </li>
              <li>
                <Link href="/delete-account">Delete account</Link>
              </li>
            </ul>
          </div>
        </nav>
      </div>
      <div className={`container ${s.bottom}`}>
        <p>© 2026 Flex Riders · Based in {LEGAL.address}</p>
      </div>
      <p className={`container ${s.credits}`}>
        3D models (compressed; ad panel and clothing print added, pose changed):{" "}
        <a href="https://sketchfab.com/3d-models/tuk-tuk-rikshaw-0bdfdf97a0f248008806840f7188367c" target="_blank" rel="noopener noreferrer">
          Tuk Tuk Rikshaw
        </a>{" "}
        by alnmathew,{" "}
        <a href="https://sketchfab.com/3d-models/125cc-naked-motorcycle-c8c2a4c00c464c99969b1fc7503b14d2" target="_blank" rel="noopener noreferrer">
          125cc Naked Motorcycle
        </a>{" "}
        by drydoctoregg and{" "}
        <a href="https://sketchfab.com/3d-models/3d-person-798ed33384a640779139afad49e02294" target="_blank" rel="noopener noreferrer">
          3D person
        </a>{" "}
        by leandroluca404, licensed under{" "}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">
          CC BY 4.0
        </a>
        .
      </p>
    </footer>
  );
}
