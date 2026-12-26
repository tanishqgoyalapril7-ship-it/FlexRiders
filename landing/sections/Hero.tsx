"use client";

import { motion } from "framer-motion";
import Showroom3D from "@/components/Showroom3D";
import { useContact } from "@/components/Contact";
import { IconCamera, IconCheck, IconShieldCheck } from "@/components/Icons";
import Logo from "@/components/Logo";
import MagneticButton from "@/components/MagneticButton";
import s from "./Hero.module.css";

const ease = [0.22, 1, 0.36, 1] as const;
// The hero copy only slides up; it never fades in from opacity 0. The server-rendered HTML carries the
// initial state, so a fade would keep the headline (the page's largest content) invisible until JavaScript
// loads: blank on slow phones and a worse Largest Contentful Paint. The phone visual below may still fade.
const enter = (delay: number, y = 20) => ({
  initial: { y },
  animate: { y: 0 },
  transition: { duration: 0.9, ease, delay },
});

const trust = ["Campaigns approved by our team", "Verified riders", "Photo-checked every day"];

export default function Hero() {
  const openContact = useContact();

  return (
    <section id="top" className={`${s.hero} theme-dark`} aria-labelledby="hero-title">
      <div className={s.glow} aria-hidden="true" />

      <div className={`container ${s.grid}`}>
        <div className={s.copy}>
          <motion.div {...enter(0.05, 10)} className={s.mark}>
            <Logo height={22} wordmark={false} priority />
            <span>Flex Riders</span>
          </motion.div>

          <motion.h1 {...enter(0.15, 28)} id="hero-title" className={s.title}>
            <span className="metal-text">Turn everyday rides into</span> <span className="blue-text">brand visibility.</span>
          </motion.h1>

          <motion.p {...enter(0.28)} className={`lead ${s.lead}`}>
            Bike and auto advertising for local brands: get seen street by street in the areas you choose.
            Riders on cycles, bikes, autos and three-wheelers earn a daily rate for every campaign day they
            complete.
          </motion.p>

          <motion.div {...enter(0.4, 14)} className={s.ctas}>
            <MagneticButton href="#enquiry" arrow>
              Promote Your Brand
            </MagneticButton>
            <MagneticButton variant="ghost" onClick={() => openContact("start", "rider")}>
              Join as Rider
            </MagneticButton>
          </motion.div>

          <motion.ul {...enter(0.52, 10)} className={s.trust} aria-label="Why Flex Riders">
            {trust.map((t) => (
              <li key={t}>
                <IconCheck size={13} />
                {t}
              </li>
            ))}
          </motion.ul>
        </div>

        <motion.div
          className={s.visual}
          initial={{ opacity: 0, y: 40, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 1.2, ease, delay: 0.3 }}
        >
          <Showroom3D />

          <motion.div
            className={`${s.chip} ${s.chipA}`}
            aria-hidden="true"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.7, ease, delay: 2.0 }}
          >
            <span className={s.chipIconBlue}>
              <IconShieldCheck size={15} />
            </span>
            <span>
              <b>Every rider verified</b>
              <em>ID, vehicle and selfie checked</em>
            </span>
          </motion.div>
          <motion.div
            className={`${s.chip} ${s.chipB}`}
            aria-hidden="true"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.7, ease, delay: 2.8 }}
          >
            <span className={s.chipIconOk}>
              <IconCamera size={15} />
            </span>
            <span>
              <b>Photo proof every day</b>
              <em>Morning, evening and night</em>
            </span>
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}
