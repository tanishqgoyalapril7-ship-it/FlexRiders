import { Reveal, RevealHeading } from "@/components/Reveal";
import s from "./Trust.module.css";

// Minimal redesign (2026-11): four plain lines instead of eight icon cards.
const items = [
  {
    title: "Verified riders",
    text: "ID, driving licence, vehicle RC and a selfie are reviewed before a rider is approved.",
  },
  {
    title: "Approved campaigns",
    text: "Every brand request is reviewed by our team before it goes live.",
  },
  {
    title: "Photo proof every day",
    text: "Morning, evening and night photos, each approved or rejected with a reason.",
  },
  {
    title: "Tracked payments",
    text: "Every payout moves from pending to paid, with a transaction reference.",
  },
];

export default function Trust() {
  return (
    <section id="operations" className={`section theme-light ${s.trust}`} aria-labelledby="trust-title">
      <div className={`container ${s.grid}`}>
        <div className="section-head">
          <Reveal>
            <p className="eyebrow">Trust &amp; operations</p>
          </Reveal>
          <RevealHeading id="trust-title" className="display" lines={["Checked at every step."]} />
        </div>

        <dl className={s.list}>
          {items.map(({ title, text }) => (
            <div key={title} className={s.row}>
              <dt>{title}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
