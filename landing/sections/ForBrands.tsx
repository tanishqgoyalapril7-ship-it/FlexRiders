"use client";

import Image from "next/image";
import bikeRender from "@/public/images/render/bike.webp";
import autoRender from "@/public/images/render/auto.webp";
import { IconArrowRight } from "@/components/Icons";
import MagneticButton from "@/components/MagneticButton";
import { Reveal, RevealHeading } from "@/components/Reveal";
import { site } from "@/lib/site";
import s from "./ForBrands.module.css";

const checklist = [
  "Target a specific city and area",
  "Choose vehicles: cycle, bike, auto or three-wheeler",
  "Set the riders needed and payout per day",
  "Define campaign dates and daily hours",
  "Track daily photo activity rider by rider",
  "Review progress in the app or brand web portal",
];

const channels = [
  {
    img: bikeRender,
    alt: "A Flex Riders rider in a brand-printed jacket standing beside a commuter motorbike",
    title: "Riders, bikes & cycles",
    text: "Riders in your brand's T-shirt or winter jacket, seen street by street in the areas you pick.",
  },
  {
    img: autoRender,
    alt: "Auto rickshaw from behind, with a large brand flex panel on its rear",
    title: "Autos & three-wheelers",
    text: "Rear-panel branding seen by passengers, pedestrians and traffic.",
  },
];

export default function ForBrands() {
  return (
    <section id="brands" className={`section theme-light ${s.brands}`} aria-labelledby="brands-title">
      <div className={`container ${s.grid}`}>
        <div>
          <Reveal>
            <p className="eyebrow">For brands</p>
          </Reveal>
          <RevealHeading
            id="brands-title"
            className="display"
            lines={["Put your brand", <span key="b" className="blue-text">on the road.</span>]}
          />
          <Reveal delay={0.1}>
            <p className={`lead ${s.lead}`}>
              Mobile advertising on bikes and auto rickshaws. Choose where and how your campaign runs. Our
              team reviews it, verified riders join, and
              every campaign day is backed by photos.
            </p>
          </Reveal>

          <ul className={s.checklist}>
            {checklist.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>

          <div className={s.ctas}>
            <MagneticButton href="#enquiry" arrow>
              Start a Campaign
            </MagneticButton>
            <a className={s.login} href={site.brandUrl}>
              Brand login <IconArrowRight size={14} />
            </a>
          </div>
        </div>

        <div className={s.channels}>
          {channels.map((c, i) => (
            <Reveal key={c.title} delay={0.08 * i} className={s.channel}>
              <div className={s.media}>
                <Image src={c.img} alt={c.alt} sizes="(max-width: 899px) 50vw, 480px" />
              </div>
              <div className={s.channelText}>
                <h3>{c.title}</h3>
                <p>{c.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
