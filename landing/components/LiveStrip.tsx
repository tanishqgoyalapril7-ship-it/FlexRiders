import { site } from "@/lib/site";
import s from "./LiveStrip.module.css";

/** Short, true lines that scroll across the top bar. The first is the news: the app is on Google Play. */
const lines = [
  "The Flex Riders app is now live on Google Play",
  "Riders: earn a daily rate for every campaign day",
  "Brands: put your brand on bikes and autos in your area",
  "Spotted a FlexRiders ad? Get the brand's offer in the app",
];

function Run({ hidden }: { hidden?: boolean }) {
  return (
    <span className={s.run} aria-hidden={hidden || undefined}>
      {lines.map((l, i) => (
        <span key={i} className={s.item}>
          {i === 0 ? <b className={s.badge}>NEW</b> : null}
          <PlayIcon />
          {l}
          <u>Download now</u>
        </span>
      ))}
    </span>
  );
}

/** A moving headline above the top bar (still for people who turn off motion). Tapping it opens Google Play. */
export default function LiveStrip() {
  return (
    <a href={site.playStoreUrl} target="_blank" rel="noopener noreferrer" className={s.strip} aria-label="The Flex Riders app is now on Google Play. Download now">
      <span className={s.track}>
        <Run />
        <Run hidden />
      </span>
    </a>
  );
}

const PlayIcon = () => (
  <svg width="12" height="13" viewBox="0 0 24 26" aria-hidden="true" className={s.play}>
    <path fill="#00d7fe" d="M1 1.2 13.6 13 1 24.8a1.6 1.6 0 0 1-.6-1.3V2.5c0-.5.2-1 .6-1.3z" />
    <path fill="#ffce00" d="m17.8 8.9-4.2 4.1 4.2 4.1 4.8-2.7c1.4-.8 1.4-2 0-2.8z" />
    <path fill="#00f076" d="M1 1.2c.4-.3 1-.3 1.6 0l15.2 7.7-4.2 4.1z" />
    <path fill="#f63448" d="m13.6 13 4.2 4.1-15.2 7.7c-.6.3-1.2.3-1.6 0z" />
  </svg>
);
