"use client";

import { useCallback } from "react";

/**
 * 3D hover tilt for cards: the card leans toward the mouse with a soft light reflection that follows it.
 * Mouse only (touch scrolling stays untouched) and off when the visitor prefers reduced motion. Styling
 * lives in globals.css (.tilt); this only sets --rx/--ry (rotation) and --gx/--gy (reflection position).
 */
export function useTilt(max = 7) {
  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const el = e.currentTarget;
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      el.style.setProperty("--ry", `${(x - 0.5) * 2 * max}deg`);
      el.style.setProperty("--rx", `${(0.5 - y) * 2 * max}deg`);
      el.style.setProperty("--gx", `${x * 100}%`);
      el.style.setProperty("--gy", `${y * 100}%`);
      el.dataset.tilting = "true";
    },
    [max]
  );
  const onPointerLeave = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
    delete el.dataset.tilting;
  }, []);
  return { onPointerMove, onPointerLeave };
}
