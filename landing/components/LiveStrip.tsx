import { site } from "@/lib/site";
import s from "./LiveStrip.module.css";

/** One quiet line above the top bar: the app is on Google Play. */
export default function LiveStrip() {
  return (
    <a href={site.playStoreUrl} target="_blank" rel="noopener noreferrer" className={s.strip}>
      <span>The Flex Riders app is now on Google Play.</span>
      <u>Download</u>
    </a>
  );
}
