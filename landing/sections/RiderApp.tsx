"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useRef, useState, type ReactNode } from "react";
import { useContact } from "@/components/Contact";
import { ShotPhone } from "@/components/Devices";
import shotSignup from "@/public/images/app/signup.webp";
import shotDiscover from "@/public/images/app/discover.webp";
import shotEarnings from "@/public/images/app/earnings.webp";
import GooglePlayBadge from "@/components/GooglePlayBadge";
import { IconCheck, IconMegaphone, IconUser, IconWallet } from "@/components/Icons";
import MagneticButton from "@/components/MagneticButton";
import { Reveal, RevealHeading } from "@/components/Reveal";
import s from "./RiderApp.module.css";

const ease = [0.22, 1, 0.36, 1] as const;

type View = {
  key: string;
  label: string;
  Icon: typeof IconMegaphone;
  title: string;
  points: ReactNode[];
  shot: typeof shotSignup;
  alt: string;
};

const views: View[] = [
  {
    key: "signup",
    label: "Sign up",
    Icon: IconUser,
    title: "Join in about 2 minutes",
    points: [
      <>Your name, 10-digit mobile number and a password: that&apos;s your login.</>,
      <>A selfie and your vehicle: bike or scooter, e-bike or Yulu, cycle, auto or three-wheeler.</>,
      <>ID proof and UPI are asked only at your first payout.</>,
      <>Not ready yet? Look around as a guest first.</>,
    ],
    shot: shotSignup,
    alt: "Flex Riders app: Create your rider account, step 1 of 2, with full name, mobile number and password",
  },
  {
    key: "discover",
    label: "Discover",
    Icon: IconMegaphone,
    title: "Find campaigns that fit your area",
    points: [
      <>
        <b>Near You</b>: open campaigns around your current location, nearest first.
      </>,
      <>
        <b>Opening Soon</b>: campaigns starting within the next 48 hours, with a countdown.
      </>,
      <>
        <b>My Areas</b>: campaigns that match the working areas on your profile.
      </>,
      <>Each campaign shows the payout per day, open slots and which vehicles can join.</>,
    ],
    shot: shotDiscover,
    alt: "Flex Riders app home screen: a map of Gurugram with the Near You, Opening Soon and My Areas filters",
  },
  {
    key: "earnings",
    label: "Earnings",
    Icon: IconWallet,
    title: "Track earnings and payouts",
    points: [
      <>Three photos a day (morning, evening and night); each approved day earns the campaign&apos;s daily rate.</>,
      <>Payouts are sent by the Flex Riders payments team to your UPI ID.</>,
      <>Every payout shows its status and transaction reference, and you get a notification.</>,
    ],
    shot: shotEarnings,
    alt: "Flex Riders app: Track your earnings, paid to your UPI, daily earnings and referral rewards",
  },
];

const vehicles = ["Bike / Scooter", "E-bike / Yulu", "Cycle", "Auto", "Three Wheeler"];

export default function RiderApp() {
  const [active, setActive] = useState(views[0].key);
  const openContact = useContact();
  const view = views.find((v) => v.key === active)!;
  // Mount the screen only once the phone is on screen, so its animation plays where people can see it.
  const visualRef = useRef<HTMLDivElement>(null);

  return (
    <section id="riders" className={`section theme-light ${s.riders}`} aria-labelledby="riders-title">
      <div className={`container ${s.grid}`}>
        <div className={s.copy}>
          <Reveal>
            <p className="eyebrow">For riders</p>
          </Reveal>
          <RevealHeading
            id="riders-title"
            className="display"
            lines={["Earn by completing", <span key="b" className="blue-text">real campaigns.</span>]}
          />

          <div className={s.tabs} role="tablist" aria-label="Rider app">
            {views.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`rider-tab-${key}`}
                aria-selected={active === key}
                aria-controls="rider-panel"
                className={active === key ? s.tabOn : undefined}
                onClick={() => setActive(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={view.key}
              id="rider-panel"
              role="tabpanel"
              aria-labelledby={`rider-tab-${view.key}`}
              className={s.panel}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.3, ease }}
            >
              <h3>{view.title}</h3>
              <ul>
                {view.points.map((p, i) => (
                  <li key={i}>
                    <IconCheck size={14} />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </motion.div>
          </AnimatePresence>

          <div className={s.vehicles}>
            <span>Vehicles:</span>
            {vehicles.map((v) => (
              <em key={v}>{v}</em>
            ))}
          </div>

          <div className={s.cta}>
            <GooglePlayBadge />
            <MagneticButton variant="ghost" onClick={() => openContact("start", "rider")}>
              Leave your details
            </MagneticButton>
            <p>Download the Flex Riders app and register, or leave your details and our team will call you.</p>
          </div>
        </div>

        <div ref={visualRef} className={s.visual}>
          <AnimatePresence mode="wait">
            <motion.div
              key={view.key}
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.4, ease }}
            >
              <ShotPhone className={s.phone} src={view.shot} alt={view.alt} />
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
