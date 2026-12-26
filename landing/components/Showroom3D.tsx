"use client";

/**
 * Hero 3D showroom: an auto rickshaw (with a FlexRiders rear ad panel) or a bike on a turntable. It turns
 * slowly by itself, follows a drag, and turns a little further as the page scrolls. three.js is loaded only
 * after the page has painted, rendering pauses while the hero is off screen or the tab is hidden, and a photo
 * is shown instead where WebGL isn't available. Models: CC BY 4.0 (credited in the footer), compressed for
 * the web (meshopt geometry, WebP textures).
 */
import { useEffect, useRef, useState } from "react";
import type * as T3 from "three";
import s from "./Showroom3D.module.css";

type Kind = "auto" | "bike";

const MODELS: Record<Kind, { url: string; length: number; flip: boolean; label: string }> = {
  auto: { url: "/models/auto.glb", length: 2.75, flip: false, label: "Auto rickshaw" },
  bike: { url: "/models/bike.glb", length: 2.6, flip: true, label: "Bike" },
};

type Api = { show: (kind: Kind) => void; brand: (b: Brand) => void };

function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Panel colours a visitor can try (gradient from, to). */
const PANEL_COLORS = [
  { name: "Blue", from: "#0450b4", to: "#2e9bfa" },
  { name: "Red", from: "#a50e16", to: "#f04438" },
  { name: "Black", from: "#0b0b0c", to: "#3a3b3f" },
  { name: "Green", from: "#0a5c33", to: "#1fb45a" },
  { name: "Orange", from: "#b93a06", to: "#fb923c" },
] as const;
type Brand = { name: string; color: number };

/** Splits a brand name into at most two lines and finds the largest font that fits the panel. */
function fitName(g: CanvasRenderingContext2D, name: string, maxW: number, maxH: number) {
  const words = name.split(/\s+/).filter(Boolean);
  const options: string[][] = [[name]];
  for (let i = 1; i < words.length; i++) options.push([words.slice(0, i).join(" "), words.slice(i).join(" ")]);
  let best = { lines: [name], size: 40 };
  for (const lines of options) {
    for (let size = 300; size >= 40; size -= 6) {
      g.font = `800 ${size}px -apple-system, 'Segoe UI', Roboto, Arial, sans-serif`;
      const w = Math.max(...lines.map((l) => g.measureText(l).width));
      if (w <= maxW && size * 1.05 * lines.length <= maxH) {
        if (size > best.size) best = { lines, size };
        break;
      }
    }
  }
  return best;
}

/** The printed rear panel: what a brand's flex looks like on the vehicle. Redrawn as a visitor types. */
function drawPanel(c: HTMLCanvasElement, mark: HTMLImageElement | null, brand: Brand) {
  c.width = 1600;
  c.height = 900;
  const g = c.getContext("2d")!;
  const col = PANEL_COLORS[brand.color] ?? PANEL_COLORS[0];
  const bg = g.createLinearGradient(0, 0, 1600, 900);
  bg.addColorStop(0, col.from);
  bg.addColorStop(1, col.to);
  g.fillStyle = bg;
  g.fillRect(0, 0, 1600, 900);
  g.globalAlpha = 0.12;
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.arc(1420, 120, 420, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 1;
  g.fillStyle = "#ffffff";
  g.textBaseline = "alphabetic";
  const name = brand.name.trim().toUpperCase();
  if (!name) {
    g.font = "800 230px -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
    g.fillText("YOUR", 110, 380);
    g.fillText("BRAND", 110, 600);
    g.font = "700 92px -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
    g.fillStyle = "rgba(255,255,255,0.86)";
    g.fillText("HERE", 120, 735);
  } else {
    const { lines, size } = fitName(g, name, 1380, 560);
    g.font = `800 ${size}px -apple-system, 'Segoe UI', Roboto, Arial, sans-serif`;
    const lh = size * 1.02;
    const top = 420 - (lh * lines.length) / 2 + size * 0.78;
    lines.forEach((l, i) => g.fillText(l, 110, top + i * lh));
  }
  if (mark) g.drawImage(mark, 1240, 640, 230, 230 * (mark.height / mark.width || 1));
  g.strokeStyle = "rgba(255,255,255,0.9)";
  g.lineWidth = 14;
  g.strokeRect(30, 30, 1540, 840);
  return c;
}

export default function Showroom3D() {
  const host = useRef<HTMLDivElement>(null);
  const hotspot = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const [kind, setKind] = useState<Kind>("auto");
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [brand, setBrand] = useState<Brand>({ name: "", color: 0 });
  const brandRef = useRef(brand);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    if (!webglAvailable()) {
      setFailed(true);
      return;
    }
    let disposed = false;
    let cleanup = () => {};

    const start = async () => {
      const THREE = await import("three");
      const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
      const { MeshoptDecoder } = await import("three/examples/jsm/libs/meshopt_decoder.module.js");
      const { RoomEnvironment } = await import("three/examples/jsm/environments/RoomEnvironment.js");
      if (disposed) return;

      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.85;

      const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
      const target = new THREE.Vector3(0, 0.62, 0);

      const key = new THREE.DirectionalLight("#ffffff", 2.2);
      key.position.set(3.5, 6, 4);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.left = key.shadow.camera.bottom = -3;
      key.shadow.camera.right = key.shadow.camera.top = 3;
      key.shadow.radius = 6;
      key.shadow.bias = -0.0005;
      scene.add(key);
      const rim = new THREE.DirectionalLight("#4aa8ff", 2.4);
      rim.position.set(-4, 2.5, -4);
      scene.add(rim);

      // Turntable: soft shadow, a blue glow and two thin rings
      const floor = new THREE.Mesh(new THREE.CircleGeometry(2.6, 64), new THREE.ShadowMaterial({ opacity: 0.45 }));
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      scene.add(floor);
      const glowCanvas = document.createElement("canvas");
      glowCanvas.width = glowCanvas.height = 256;
      const gg = glowCanvas.getContext("2d")!;
      const grad = gg.createRadialGradient(128, 128, 0, 128, 128, 128);
      grad.addColorStop(0, "rgba(46,155,250,0.55)");
      grad.addColorStop(0.55, "rgba(0,104,216,0.18)");
      grad.addColorStop(1, "rgba(0,104,216,0)");
      gg.fillStyle = grad;
      gg.fillRect(0, 0, 256, 256);
      const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(4.8, 4.8),
        new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(glowCanvas), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.002;
      scene.add(glow);
      const ringMat = new THREE.MeshBasicMaterial({ color: "#2e9bfa", transparent: true, opacity: 0.55, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.02, 2.04, 128), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.004;
      scene.add(ring);
      const ring2 = new THREE.Mesh(
        new THREE.RingGeometry(2.3, 2.31, 128),
        new THREE.MeshBasicMaterial({ color: "#2e9bfa", transparent: true, opacity: 0.22, depthWrite: false })
      );
      ring2.rotation.x = -Math.PI / 2;
      ring2.position.y = 0.004;
      scene.add(ring2);

      const turntable = new THREE.Group();
      scene.add(turntable);

      // Models
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const panelCanvas = document.createElement("canvas");
      let panelTex: T3.CanvasTexture | null = null;
      let brandNow: Brand = brandRef.current;
      const mark = await new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = "/images/fr-mark-light.png";
      });
      const loaded: Partial<Record<Kind, { group: T3.Group; anchor: T3.Object3D | null }>> = {};

      const normalise = (root: T3.Object3D, k: Kind) => {
        const holder = new THREE.Group();
        holder.add(root);
        root.rotation.set(0, MODELS[k].flip ? Math.PI : 0, 0);
        root.updateMatrixWorld(true);
        let box = new THREE.Box3().setFromObject(root);
        const size = box.getSize(new THREE.Vector3());
        root.scale.setScalar(MODELS[k].length / (Math.max(size.x, size.z) || 1));
        root.updateMatrixWorld(true);
        box = new THREE.Box3().setFromObject(root);
        const c = box.getCenter(new THREE.Vector3());
        root.position.set(-c.x, -box.min.y, -c.z);
        root.traverse((o) => {
          const m = o as T3.Mesh;
          if (m.isMesh) {
            m.castShadow = true;
            m.receiveShadow = true;
          }
        });
        holder.updateMatrixWorld(true);
        return holder;
      };

      /** Mounts the printed panel on the auto's rear canopy (found by casting rays from behind). */
      const addPanel = (holder: T3.Group) => {
        const box = new THREE.Box3().setFromObject(holder);
        const size = box.getSize(new THREE.Vector3());
        const width = size.x * 0.8;
        const height = width / 1.78;
        const y = size.y * 0.62;
        const meshes: T3.Object3D[] = [];
        holder.traverse((o) => (o as T3.Mesh).isMesh && meshes.push(o));
        const ray = new THREE.Raycaster();
        let rear = Infinity;
        for (const fx of [-0.45, 0, 0.45]) {
          for (const fy of [-0.4, 0, 0.4]) {
            ray.set(new THREE.Vector3(fx * width, y + fy * height, box.min.z - 2), new THREE.Vector3(0, 0, 1));
            const h = ray.intersectObjects(meshes, false)[0];
            if (h) rear = Math.min(rear, h.point.z);
          }
        }
        const tex = new THREE.CanvasTexture(drawPanel(panelCanvas, mark, brandNow));
        panelTex = tex;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        const panel = new THREE.Group();
        const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, height + 0.03, 0.015), new THREE.MeshStandardMaterial({ color: "#16181c", roughness: 0.6, metalness: 0.3 }));
        frame.position.z = -0.009;
        const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 }));
        panel.add(frame, face);
        panel.position.set(0, y, (Number.isFinite(rear) ? rear : box.min.z) - 0.012);
        panel.rotation.y = Math.PI;
        holder.add(panel);
        const anchor = new THREE.Object3D();
        anchor.position.set(0, height * 0.5 + 0.06, -0.02);
        panel.add(anchor);
        return anchor;
      };

      const load = async (k: Kind) => {
        if (loaded[k]) return loaded[k]!;
        const gltf = await loader.loadAsync(MODELS[k].url);
        const group = normalise(gltf.scene, k);
        const anchor = k === "auto" ? addPanel(group) : null;
        loaded[k] = { group, anchor };
        return loaded[k]!;
      };

      // Motion state
      let current: { group: T3.Group; anchor: T3.Object3D | null } | null = null;
      let shownAt = 0;
      let yaw = 3.05; // Rear three-quarter view first: the ad panel faces the visitor
      const PANEL_YAW = 3.05;
      let focusUntil = 0; // while a visitor edits the panel, turn it towards them
      let spin = reduced ? 0 : 0.18; // rad/s
      let velocity = 0;
      let dragging = false;
      let lastX = 0;
      let scrollYaw = 0;
      let visible = true;
      let raf = 0;
      let last = performance.now();
      let want: Kind = "auto";

      const show = async (k: Kind) => {
        want = k;
        const next = await load(k);
        if (disposed || want !== k) return;
        if (current) turntable.remove(current.group);
        current = next;
        turntable.add(next.group);
        shownAt = performance.now();
        if (hotspot.current) hotspot.current.dataset.kind = k;
      };

      const resize = () => {
        const w = el.clientWidth;
        const h = el.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // Wide enough to keep the whole vehicle and turntable in view on narrow screens.
        const dist = camera.aspect < 1 ? 8.3 / camera.aspect ** 0.35 : 8.3;
        camera.position.set(dist * 0.55, 2.35, dist * 0.84);
        camera.lookAt(target);
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      resize();

      const v = new THREE.Vector3();
      const normal = new THREE.Vector3();
      const toCamera = new THREE.Vector3();
      const frame = (now: number) => {
        raf = 0;
        if (disposed || !visible || document.hidden) return;
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (!dragging && now < focusUntil) {
          // Ease to the nearest turn where the panel faces the camera, and hold there
          const goal = PANEL_YAW - scrollYaw;
          const diff = Math.atan2(Math.sin(goal - yaw), Math.cos(goal - yaw));
          yaw += diff * Math.min(1, dt * 5);
          velocity = 0;
        } else if (!dragging) {
          velocity *= Math.pow(0.04, dt);
          yaw += spin * dt + velocity * dt;
        }
        turntable.rotation.y = yaw + scrollYaw;
        if (current) {
          const t = reduced ? 1 : Math.min(1, (now - shownAt) / 900);
          const e = 1 - Math.pow(1 - t, 3);
          current.group.scale.setScalar(0.86 + 0.14 * e);
          current.group.position.y = (1 - e) * -0.25 + (reduced ? 0 : Math.sin(now / 900) * 0.012);
        }
        ring.scale.setScalar(1 + (reduced ? 0 : Math.sin(now / 700) * 0.01));
        ringMat.opacity = 0.45 + (reduced ? 0 : Math.sin(now / 700) * 0.12);
        renderer.render(scene, camera);

        // Label on the rear panel, only while the panel faces the camera
        const spot = hotspot.current;
        if (spot) {
          const a = current?.anchor;
          if (a) {
            a.getWorldPosition(v);
            a.parent!.getWorldDirection(normal); // panel faces -Z of the vehicle (rotated), i.e. its world dir
            toCamera.copy(camera.position).sub(v).normalize();
            const facing = normal.dot(toCamera) > 0.25;
            v.project(camera);
            spot.style.transform = `translate(${((v.x + 1) / 2) * el.clientWidth}px, ${((1 - v.y) / 2) * el.clientHeight}px)`;
            spot.style.opacity = facing ? "1" : "0";
          } else {
            spot.style.opacity = "0";
          }
        }
        raf = requestAnimationFrame(frame);
      };
      const kick = () => {
        if (!raf && visible && !document.hidden && !disposed) {
          last = performance.now();
          raf = requestAnimationFrame(frame);
        }
      };

      const io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        kick();
      });
      io.observe(el);
      const onVisibility = () => kick();
      document.addEventListener("visibilitychange", onVisibility);
      const onScroll = () => {
        scrollYaw = Math.min(window.scrollY, 900) * 0.0022;
      };
      window.addEventListener("scroll", onScroll, { passive: true });

      const canvas = renderer.domElement;
      const onDown = (e: PointerEvent) => {
        dragging = true;
        lastX = e.clientX;
        velocity = 0;
        canvas.setPointerCapture(e.pointerId);
      };
      const onMove = (e: PointerEvent) => {
        if (!dragging) return;
        const dx = (e.clientX - lastX) / Math.max(1, el.clientWidth);
        lastX = e.clientX;
        yaw += dx * 4.2;
        velocity = dx * 4.2 * 60;
      };
      const onUp = () => {
        dragging = false;
      };
      canvas.addEventListener("pointerdown", onDown);
      canvas.addEventListener("pointermove", onMove);
      canvas.addEventListener("pointerup", onUp);
      canvas.addEventListener("pointercancel", onUp);

      api.current = {
        show: (k) => void show(k).catch(() => setFailed(true)),
        brand: (b) => {
          brandNow = b;
          if (panelTex) {
            drawPanel(panelCanvas, mark, b);
            panelTex.needsUpdate = true;
          }
          focusUntil = performance.now() + 4000;
          kick();
        },
      };
      try {
        await show("auto");
      } catch {
        setFailed(true);
        return;
      }
      if (disposed) return;
      setReady(true);
      kick();
      // Fetch the bike once the first model is up, so switching is instant.
      window.setTimeout(() => void load("bike").catch(() => {}), 1500);

      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        io.disconnect();
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("scroll", onScroll);
        scene.traverse((o) => {
          const m = o as T3.Mesh;
          if (m.isMesh) {
            m.geometry.dispose();
            ([] as T3.Material[]).concat(m.material).forEach((mat) => {
              const tex = (mat as T3.MeshStandardMaterial).map;
              if (tex) tex.dispose();
              mat.dispose();
            });
          }
        });
        pmrem.dispose();
        renderer.dispose();
        canvas.remove();
        spin = 0;
      };
    };

    // Start after the page has painted so the 3D code never delays the headline.
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    const handle = idle ? idle(() => void start()) : window.setTimeout(() => void start(), 200);
    return () => {
      disposed = true;
      if (!idle) window.clearTimeout(handle);
      cleanup();
    };
  }, []);

  const choose = (k: Kind) => {
    setKind(k);
    api.current?.show(k);
  };

  const editBrand = (next: Brand) => {
    setBrand(next);
    brandRef.current = next;
    if (kind !== "auto") choose("auto");
    api.current?.brand(next);
  };

  return (
    <div className={s.wrap}>
      <div
        ref={host}
        className={`${s.stage} ${ready ? s.ready : ""}`}
        role="img"
        aria-label={`3D view of ${kind === "auto" ? "an auto rickshaw with a brand panel on the back" : "a bike"} on a turntable. Drag to turn it.`}
      >
        {!ready && !failed ? <div className={s.loader} aria-hidden="true" /> : null}
        {failed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className={s.fallback} src="/images/auto-advertising.webp" alt="Auto rickshaw carrying a brand panel" />
        ) : null}
        <div ref={hotspot} className={s.hotspot} aria-hidden="true">
          <span className={s.pulse} />
          <span className={s.tag}>Your ad, seen by traffic behind</span>
        </div>
      </div>
      {!failed ? (
        <div className={s.controls}>
          <div className={s.toggle} role="group" aria-label="Vehicle">
            {(Object.keys(MODELS) as Kind[]).map((k) => (
              <button key={k} type="button" className={kind === k ? s.on : ""} aria-pressed={kind === k} onClick={() => choose(k)}>
                {MODELS[k].label}
              </button>
            ))}
          </div>
          <span className={s.hint}>Drag to rotate</span>
        </div>
      ) : null}
      {!failed ? (
        <form className={s.studio} onSubmit={(e) => e.preventDefault()} aria-label="Try your brand on the auto panel">
          <label className={s.field}>
            <span className={s.fieldLabel}>Try your brand</span>
            <input
              type="text"
              value={brand.name}
              maxLength={24}
              placeholder="Type your brand name"
              autoComplete="organization"
              onChange={(e) => editBrand({ ...brand, name: e.target.value })}
              onFocus={() => editBrand(brand)}
            />
          </label>
          <div className={s.swatches} role="radiogroup" aria-label="Panel colour">
            {PANEL_COLORS.map((c, i) => (
              <button
                key={c.name}
                type="button"
                role="radio"
                aria-checked={brand.color === i}
                aria-label={c.name}
                title={c.name}
                className={s.swatch}
                style={{ background: `linear-gradient(135deg, ${c.from}, ${c.to})` }}
                onClick={() => editBrand({ ...brand, color: i })}
              />
            ))}
          </div>
        </form>
      ) : null}
    </div>
  );
}
