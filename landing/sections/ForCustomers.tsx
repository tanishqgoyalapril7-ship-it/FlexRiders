"use client";

import { ShotPhone } from "@/components/Devices";
import GooglePlayBadge from "@/components/GooglePlayBadge";
import { IconCamera, IconCheck, IconSearch, IconShieldCheck } from "@/components/Icons";
import { Reveal, RevealHeading } from "@/components/Reveal";
import shotOffer from "@/public/images/app/redeem-offer.webp";
import s from "./ForCustomers.module.css";

/** The same four steps the app shows under "How It Works" on its Redeem Offer screen. */
const steps = [
  { Icon: IconSearch, title: "Spot a FlexRiders ad", text: "A rider in a brand's T-shirt or jacket, or an auto with a brand panel on the back, in your area." },
  { Icon: IconCamera, title: "Take a photo of it", text: "Right then, in the Flex Riders app, with the brand's ad clearly visible." },
  { Icon: IconShieldCheck, title: "We check it", text: "The FlexRiders team matches your photo to the brand." },
  { Icon: TicketIcon, title: "Get your voucher", text: "Show the code at the brand's outlet to get the offer." },
];

const points = ["No account needed", "No OTP: just your name and mobile number", "Offers are set by each brand"];

export default function ForCustomers() {
  return (
    <section id="customers" className={`section theme-light ${s.customers}`} aria-labelledby="customers-title">
      <div className={`container ${s.grid}`}>
        <div>
          <Reveal>
            <p className="eyebrow">For customers</p>
          </Reveal>
          <RevealHeading
            id="customers-title"
            className="display"
            lines={["Spot an ad.", <span key="b" className="blue-text">Get the offer.</span>]}
          />
          <Reveal delay={0.1}>
            <p className={`lead ${s.lead}`}>
              Seen a FlexRiders ad on a bike or an auto? Open the Flex Riders app, tap <b>Redeem Offer</b> and
              send a photo of it. Once our team checks it, you get the brand&apos;s voucher in the app.
            </p>
          </Reveal>

          <ol className={s.steps}>
            {steps.map(({ Icon, title, text }, i) => (
              <li key={title} className={s.step}>
                <span className={s.num} aria-hidden="true">
                  {i + 1}
                </span>
                <span className={s.icon} aria-hidden="true">
                  <Icon size={20} />
                </span>
                <span>
                  <b>{title}</b>
                  <em>{text}</em>
                </span>
              </li>
            ))}
          </ol>

          <ul className={s.points}>
            {points.map((p) => (
              <li key={p}>
                <IconCheck size={14} /> {p}
              </li>
            ))}
          </ul>

          <div className={s.cta}>
            <GooglePlayBadge />
            <p>Free for you. Open the app and tap Redeem Offer.</p>
          </div>
        </div>

        <Reveal className={s.visual}>
          <ShotPhone
            className={s.phone}
            src={shotOffer}
            alt="Flex Riders app: the Redeem Offer screen, Spotted a FlexRiders ad? Take a photo, with How It Works below"
          />
        </Reveal>
      </div>
    </section>
  );
}

function TicketIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z" />
      <path d="M14 6v12" strokeDasharray="2 2" />
    </svg>
  );
}
