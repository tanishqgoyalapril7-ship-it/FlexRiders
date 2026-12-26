"use client";

/**
 * "A campaign day": one interactive day on a scrubber. The photo windows are the app's real defaults
 * (PhotoSlot.DEFAULT_WINDOWS in the backend: Morning 06:00-11:00, Evening 12:00-15:00, Night 17:00-21:00);
 * brands can set their own. The sky, the sun and the light on the auto follow the time, and each window
 * shows how a photo moves from "window open" to "approved". It plays by itself once in view; dragging,
 * arrow keys or the time buttons take over.
 */
import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useInView } from "framer-motion";
import { IconCamera, IconCheck, IconClock } from "@/components/Icons";
import { Reveal, RevealHeading } from "@/components/Reveal";
import autoRear from "@/public/images/render/auto-clear.webp";
import s from "./CampaignDay.module.css";

const START = 5 * 60;
const END = 22 * 60;
const PLAY_MS = 16000; // a whole day in 16 seconds

const SLOTS = [
  { key: "morning", label: "Morning", from: 6 * 60, to: 11 * 60 },
  { key: "evening", label: "Evening", from: 12 * 60, to: 15 * 60 },
  { key: "night", label: "Night", from: 17 * 60, to: 21 * 60 },
] as const;

/** In the illustration, the rider takes the photo 40% into the window and our team approves it 75 min later. */
const shotAt = (sl: (typeof SLOTS)[number]) => sl.from + Math.round((sl.to - sl.from) * 0.4);
const approvedAt = (sl: (typeof SLOTS)[number]) => shotAt(sl) + 75;

type State = "upcoming" | "open" | "review" | "approved";
function slotState(sl: (typeof SLOTS)[number], t: number): State {
  if (t >= approvedAt(sl)) return "approved";
  if (t >= shotAt(sl)) return "review";
  if (t >= sl.from) return "open";
  return "upcoming";
}

const hhmm = (m: number) => {
  const h = Math.floor(m / 60);
  const mm = Math.floor(m % 60);
  return `${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
};

/* Sky colours through the day: [minute, top, bottom] */
const SKY: [number, string, string][] = [
  [5 * 60, "#141a36", "#343a66"],
  [6 * 60 + 15, "#f3a06c", "#fde3c4"],
  [8 * 60 + 30, "#5aaaf8", "#d3eaff"],
  [13 * 60, "#3a95f5", "#c4e3ff"],
  [16 * 60 + 30, "#6fa3e3", "#f7d4ae"],
  [18 * 60, "#f2865c", "#fbc47d"],
  [19 * 60, "#3a3872", "#c9776c"],
  [20 * 60, "#121a3a", "#2a3464"],
  [22 * 60, "#070b1c", "#141c3a"],
];
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, k: number) => {
  const x = hex(a);
  const y = hex(b);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(",")})`;
};
function sky(t: number) {
  for (let i = 0; i < SKY.length - 1; i++) {
    const [m0, a0, b0] = SKY[i];
    const [m1, a1, b1] = SKY[i + 1];
    if (t <= m1) {
      const k = Math.max(0, Math.min(1, (t - m0) / (m1 - m0)));
      return [mix(a0, a1, k), mix(b0, b1, k)];
    }
  }
  return [SKY[SKY.length - 1][1], SKY[SKY.length - 1][2]];
}
/** 0 at night, 1 at midday: light on the vehicle. */
const daylight = (t: number) => {
  const rise = 6 * 60;
  const set = 19 * 60;
  if (t <= rise - 30 || t >= set + 45) return 0;
  if (t < rise + 60) return (t - (rise - 30)) / 90;
  if (t > set - 60) return 1 - (t - (set - 60)) / 105;
  return 1;
};

const STATE_TEXT: Record<State, (sl: (typeof SLOTS)[number]) => string> = {
  upcoming: (sl) => `Opens at ${hhmm(sl.from)}`,
  open: (sl) => `Window open until ${hhmm(sl.to)}`,
  review: () => "Photo submitted · being reviewed",
  approved: () => "Approved by our team",
};

export default function CampaignDay() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.45 });
  const [t, setT] = useState(8 * 60 + 30);
  const [playing, setPlaying] = useState(true);
  const tRef = useRef(t);
  tRef.current = t;

  // Reduced motion: no autoplay, start on a morning photo.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(false);
    else setT(START);
  }, []);

  useEffect(() => {
    if (!playing || !inView) return;
    let raf = 0;
    let last = performance.now();
    let hold = 0;
    const step = (now: number) => {
      const dt = now - last;
      last = now;
      let next = tRef.current;
      if (next >= END) {
        hold += dt;
        if (hold > 2200) {
          hold = 0;
          next = START;
        }
      } else {
        next = Math.min(END, next + (dt / PLAY_MS) * (END - START));
      }
      setT(next);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, inView]);

  const [top, bottom] = sky(t);
  const light = daylight(t);
  const states = SLOTS.map((sl) => slotState(sl, t));
  const approved = states.filter((x) => x === "approved").length;
  const live = SLOTS.find((sl) => t >= sl.from && t < sl.to);
  // Sun from 06:00 to 19:00 on an arc; moon after dusk.
  const sunK = (t - 6 * 60) / (13 * 60);
  const moonK = (t - 19 * 60) / (3 * 60 + 30);
  const flash = SLOTS.some((sl) => t >= shotAt(sl) && t < shotAt(sl) + 12);

  const pct = (m: number) => `${((m - START) / (END - START)) * 100}%`;
  const take = (m: number) => {
    setPlaying(false);
    setT(m);
  };

  return (
    <section id="campaign-day" className={`section theme-dark ${s.day}`} aria-labelledby="day-title">
      <div className="container">
        <div className="section-head center">
          <Reveal>
            <p className="eyebrow">A campaign day</p>
          </Reveal>
          <RevealHeading
            id="day-title"
            className="display"
            lines={["Three photos.", <span key="b" className="blue-text">One verified day.</span>]}
          />
          <Reveal delay={0.1}>
            <p className="lead">
              Riders photograph the vehicle in each photo window with the in-app camera. Our team reviews every
              photo, and when all three are approved the day counts for the brand and the rider earns the daily rate.
            </p>
          </Reveal>
        </div>

        <div ref={ref} className={s.grid}>
          {/* The scene */}
          <div
            className={s.scene}
            style={{ "--sky-top": top, "--sky-bottom": bottom, "--light": light } as CSSProperties}
            aria-hidden="true"
          >
            {sunK > -0.05 && sunK < 1.05 ? (
              <span
                className={s.sun}
                style={{ left: `${8 + sunK * 84}%`, top: `${62 - Math.sin(Math.PI * Math.min(1, Math.max(0, sunK))) * 48}%` }}
              />
            ) : null}
            {moonK > 0 ? <span className={s.moon} style={{ left: `${14 + Math.min(1, moonK) * 40}%`, top: `${40 - Math.min(1, moonK) * 22}%` }} /> : null}
            <span className={s.stars} style={{ opacity: Math.max(0, 1 - light * 2.2) }} />
            <span className={s.city} />
            <span className={s.road} />
            <span className={s.lamp} style={{ opacity: 1 - light }} />
            <div className={s.vehicle}>
              <Image src={autoRear} alt="" sizes="(max-width: 899px) 50vw, 260px" />
            </div>
            <div className={`${s.finder} ${live ? s.finderOn : ""}`}>
              <i />
              <i />
              <i />
              <i />
              {live ? (
                <span className={s.finderTag}>
                  <IconCamera size={13} /> {live.label} photo
                </span>
              ) : null}
            </div>
            <span className={`${s.flash} ${flash ? s.flashOn : ""}`} />
            <span className={s.clock}>{hhmm(t)}</span>
          </div>

          {/* Timeline and slots */}
          <div className={s.panel}>
            <div className={s.trackWrap}>
              <div className={s.bands}>
                {SLOTS.map((sl) => (
                  <span
                    key={sl.key}
                    className={`${s.band} ${live?.key === sl.key ? s.bandLive : ""}`}
                    style={{ left: pct(sl.from), width: `calc(${pct(sl.to)} - ${pct(sl.from)})` }}
                  >
                    {sl.label}
                  </span>
                ))}
                <span className={s.progress} style={{ width: pct(t) }} />
              </div>
              <input
                className={s.range}
                type="range"
                min={START}
                max={END}
                step={5}
                value={Math.round(t / 5) * 5}
                aria-label="Time of day"
                aria-valuetext={hhmm(t)}
                onPointerDown={() => setPlaying(false)}
                onKeyDown={() => setPlaying(false)}
                onChange={(e) => take(Number(e.target.value))}
              />
              <div className={s.ticks} aria-hidden="true">
                {[6, 9, 12, 15, 18, 21].map((h) => (
                  <span key={h} style={{ left: pct(h * 60) }}>
                    {String(h).padStart(2, "0")}:00
                  </span>
                ))}
              </div>
            </div>

            <ol className={s.slots}>
              {SLOTS.map((sl, i) => {
                const st = states[i];
                return (
                  <li key={sl.key} className={s.slot} data-state={st}>
                    <button type="button" onClick={() => take(shotAt(sl) - 20)} aria-label={`Go to the ${sl.label} photo`}>
                      <span className={s.slotIcon}>
                        {st === "approved" ? <IconCheck size={16} /> : st === "upcoming" ? <IconClock size={16} /> : <IconCamera size={16} />}
                      </span>
                      <span className={s.slotText}>
                        <b>
                          {sl.label} photo <em>{hhmm(sl.from)}–{hhmm(sl.to)}</em>
                        </b>
                        <span>{STATE_TEXT[st](sl)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>

            <div className={s.result} data-done={approved === 3 || undefined} aria-live="polite">
              <div className={s.dots} aria-hidden="true">
                {SLOTS.map((sl, i) => (
                  <span key={sl.key} data-on={states[i] === "approved" || undefined} />
                ))}
              </div>
              <p>
                {approved === 3 ? (
                  <>
                    <b>Campaign day complete.</b> It counts for the brand and earns the rider the campaign&apos;s daily rate.
                  </>
                ) : (
                  <>
                    <b>{approved} of 3 photos approved.</b> The day counts once all three are approved.
                  </>
                )}
              </p>
            </div>

            <div className={s.foot}>
              <button type="button" className={s.play} onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>
                {playing ? "Pause" : "Play the day"}
              </button>
              <span>Default photo times. A brand can set its own for a campaign.</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
