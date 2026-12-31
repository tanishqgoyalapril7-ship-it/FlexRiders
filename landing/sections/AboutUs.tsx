"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import GooglePlayBadge from "@/components/GooglePlayBadge";
import { IconBike, IconCamera, IconPin, IconShieldCheck } from "@/components/Icons";
import { Reveal, RevealHeading } from "@/components/Reveal";
import { WhatsAppIcon } from "@/components/WhatsAppIcon";
import { LEGAL } from "@/lib/legal";
import { site, team } from "@/lib/site";
import s from "./AboutUs.module.css";

const ease = [0.22, 1, 0.36, 1] as const;

const TABS = [
  { key: "about", label: "About Flex Riders" },
  { key: "team", label: "Meet the Minds" },
  { key: "story", label: "Our Story" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const facts = [
  { Icon: IconBike, title: "What we do", text: "Bike and auto rickshaw advertising for local brands." },
  { Icon: IconShieldCheck, title: "How we run it", text: "Verified riders, and every campaign day backed by photos." },
  { Icon: IconCamera, title: "For everyone", text: "Brands run campaigns, riders earn a daily rate, customers get brand offers." },
  { Icon: IconPin, title: "Where we are", text: `Based in ${LEGAL.address}. More cities coming soon.` },
];

const initials = (name: string) =>
  name
    .split(" ")
    .map((w) => w[0])
    .join("");

/** About Us: company details, the team ("Meet the Minds Behind Flex Riders") and our story (coming soon). */
export default function AboutUs() {
  const [tab, setTab] = useState<Tab>("about");
  return (
    <section id="about" className={`section theme-light ${s.about}`} aria-labelledby="about-title">
      <div className="container">
        <Reveal>
          <p className="eyebrow">About us</p>
        </Reveal>
        <RevealHeading
          id="about-title"
          className="display"
          lines={["Local brands,", <span key="b" className="blue-text">on every street.</span>]}
        />

        <div className={s.tabs} role="tablist" aria-label="About Flex Riders">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`about-tab-${t.key}`}
              aria-selected={tab === t.key}
              aria-controls="about-panel"
              className={tab === t.key ? s.tabOn : undefined}
              onClick={() => setTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            id="about-panel"
            role="tabpanel"
            aria-labelledby={`about-tab-${tab}`}
            className={s.panel}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.3, ease }}
          >
            {tab === "about" ? (
              <div className={s.aboutGrid}>
                <div>
                  <p className={`lead ${s.lead}`}>
                    {LEGAL.company} puts local brands on the road. Riders on bikes, scooters and cycles wear the
                    brand&apos;s T-shirt or jacket, and autos carry it on a rear flex, in the areas the brand picks.
                    Our team checks every campaign day with photos.
                  </p>
                  <ul className={s.facts}>
                    {facts.map(({ Icon, title, text }) => (
                      <li key={title}>
                        <span className={s.icon} aria-hidden="true">
                          <Icon size={20} />
                        </span>
                        <span>
                          <b>{title}</b>
                          <em>{text}</em>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className={s.card}>
                  <h3>Get in touch</h3>
                  <dl>
                    <div>
                      <dt>Company</dt>
                      <dd>{LEGAL.company}</dd>
                    </div>
                    <div>
                      <dt>Based in</dt>
                      <dd>{LEGAL.address}</dd>
                    </div>
                    <div>
                      <dt>Email</dt>
                      <dd>
                        <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>
                      </dd>
                    </div>
                    <div>
                      <dt>Phone</dt>
                      <dd>
                        <a href={`tel:${site.phone.tel}`}>{site.phone.display}</a>
                        {" · "}
                        <a href={site.phone.whatsapp} target="_blank" rel="noopener noreferrer" className={s.wa}>
                          <WhatsAppIcon size={14} /> WhatsApp
                        </a>
                      </dd>
                    </div>
                    <div>
                      <dt>Follow</dt>
                      <dd>
                        <a href={site.social.instagram} target="_blank" rel="noopener noreferrer">
                          Instagram
                        </a>
                        {" · "}
                        <a href={site.social.youtube} target="_blank" rel="noopener noreferrer">
                          YouTube
                        </a>
                      </dd>
                    </div>
                  </dl>
                  <GooglePlayBadge className={s.play} />
                </div>
              </div>
            ) : null}

            {tab === "team" ? (
              <>
                <h3 className={s.panelTitle}>Meet the Minds Behind Flex Riders</h3>
                <ul className={s.team}>
                  {team.map((m) => (
                    <li key={m.name} className={s.member}>
                      {m.photo ? (
                        <span className={s.photo}>
                          {/* The moving portrait; visitors who ask for reduced motion get the still one. */}
                          <picture>
                            <source srcSet={`/images/team/${m.photo}.webp`} media="(prefers-reduced-motion: reduce)" />
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/images/team/${m.photo}-motion.webp`} alt={`${m.name}, ${m.role}`} loading="lazy" width={360} height={640} />
                          </picture>
                        </span>
                      ) : (
                        <span className={`${s.photo} ${s.noPhoto}`} aria-hidden="true">
                          <span className={s.avatar}>{initials(m.name)}</span>
                        </span>
                      )}
                      <b>{m.name}</b>
                      <em>{m.role}</em>
                      <span className={s.soon}>Profile coming soon</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}

            {tab === "story" ? (
              <div className={s.story}>
                <span className={s.badge}>Coming soon</span>
                <h3>Our Story</h3>
                <p>How Flex Riders started, and where we&apos;re going next. We&apos;re writing it up: check back soon.</p>
              </div>
            ) : null}
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
