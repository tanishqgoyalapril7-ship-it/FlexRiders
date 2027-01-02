"use client";

/**
 * Hero 3D showroom: an auto rickshaw (with a FlexRiders rear ad panel) or a bike on a turntable. It turns
 * slowly by itself, follows a drag, and turns a little further as the page scrolls. three.js is loaded only
 * after the page has painted, rendering pauses while the hero is off screen or the tab is hidden, and a photo
 * is shown instead where WebGL isn't available. Models: CC BY 4.0 (credited at the end of the Terms page and at /credits), compressed for
 * the web (meshopt geometry, WebP textures).
 */
import { useEffect, useRef, useState } from "react";
import type * as T3 from "three";
import s from "./Showroom3D.module.css";

type Kind = "auto" | "bike";

// sink: the auto model has a stray part at ground level, so its wheels sit this far above the floor; lowered to fix.
const MODELS: Record<Kind, { url: string; length: number; flip: boolean; label: string; sink: number }> = {
  auto: { url: "/models/auto.glb", length: 2.75, flip: false, label: "Auto rickshaw", sink: 0.405 },
  bike: { url: "/models/bike.glb", length: 2.6, flip: true, label: "Bike", sink: 0 },

};

type Api = { show: (kind: Kind) => void; brand: (b: Brand) => void; preload: (kind: Kind) => void };

function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Panel colours a visitor can try (gradient from, to). */
/** Brand accents a visitor can try: the flex stripes and second line (from, to), and the jacket print. */
const PANEL_COLORS = [
  { name: "Blue", from: "#0058c8", to: "#1e88ff", print: "#e2b34f" },
  { name: "Red", from: "#b3121b", to: "#f04438", print: "#f04438" },
  { name: "White", from: "#9aa3b2", to: "#ffffff", print: "#ffffff" },
  { name: "Green", from: "#0a7a3f", to: "#22c55e", print: "#22c55e" },
  { name: "Orange", from: "#c2410c", to: "#fb923c", print: "#fb923c" },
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

const FONT = "-apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

/** Diagonal accent stripes across one corner of the flex (like a printed banner). dir 1: top-left, -1: bottom-right. */
function stripes(g: CanvasRenderingContext2D, w: number, h: number, dir: 1 | -1, from: string, to: string) {
  const bands: [number, number, string][] = [
    [120, 200, to],
    [228, 258, from],
    [282, 298, to],
  ];
  for (const [a, b, c] of bands) {
    const pts = [[a, 0], [b, 0], [0, b], [0, a]].map(([x, y]) => (dir === 1 ? [x, y] : [w - x, h - y]));
    g.fillStyle = c;
    g.beginPath();
    pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  }
}

/** The printed rear flex: dark banner, accent corner stripes, the brand name and eyelets (only the brand, no FlexRiders logo). */
function drawPanel(c: HTMLCanvasElement, brand: Brand) {
  c.width = 1600;
  c.height = 900;
  const g = c.getContext("2d")!;
  const col = PANEL_COLORS[brand.color] ?? PANEL_COLORS[0];
  const bg = g.createLinearGradient(0, 0, 1600, 900);
  bg.addColorStop(0, "#06090f");
  bg.addColorStop(1, "#111a2c");
  g.fillStyle = bg;
  g.fillRect(0, 0, 1600, 900);
  stripes(g, 1600, 900, 1, col.from, col.to);
  stripes(g, 1600, 900, -1, col.from, col.to);

  g.textBaseline = "alphabetic";
  const name = brand.name.trim();
  let lines: string[];
  let size: number;
  if (!name) {
    lines = ["Your", "Brand"];
    size = 250;
  } else {
    ({ lines, size } = fitName(g, name, 1150, 520));
  }
  g.font = `800 ${size}px ${FONT}`;
  const lh = size * 1.0;
  const top = 470 - (lh * lines.length) / 2 + size * 0.8;
  lines.forEach((l, i) => {
    g.fillStyle = i === 0 && lines.length > 1 ? "#ffffff" : lines.length > 1 ? col.to : "#ffffff";
    g.fillText(l, 170, top + i * lh);
  });
  // Brush underline in the accent colour
  const lastW = g.measureText(lines[lines.length - 1]).width;
  const uy = Math.min(820, top + (lines.length - 1) * lh + size * 0.2);
  g.strokeStyle = col.to;
  g.lineCap = "round";
  g.lineWidth = 16;
  g.beginPath();
  g.moveTo(150, uy + 18);
  g.quadraticCurveTo(170 + lastW * 0.5, uy - 14, 190 + lastW * 1.02, uy + 2);
  g.stroke();
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(230, uy + 38);
  g.quadraticCurveTo(170 + lastW * 0.55, uy + 14, 150 + lastW * 0.95, uy + 24);
  g.stroke();

  // Eyelets
  for (const [x, y] of [[40, 40], [1560, 40], [40, 860], [1560, 860], [800, 40], [800, 860]]) {
    g.fillStyle = "#c9ced6";
    g.beginPath();
    g.arc(x, y, 16, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#1a1f29";
    g.beginPath();
    g.arc(x, y, 8, 0, Math.PI * 2);
    g.fill();
  }
  return c;
}

/** Prepared once per rider: the jacket's own shading (folds), and the print layers on its chest and back. */
type Shirt = {
  canvas: HTMLCanvasElement;
  shade: Float32Array; // 0..1 per pixel, from the original texture
  w: number;
  h: number;
  print: HTMLCanvasElement; // chest: brand name on one side, round badge on the other
  back: HTMLCanvasElement; // back: the brand name, large
};

/** Repaints the rider's top as a black winter jacket and prints the brand on the chest and back. */
function paintShirt(sh: Shirt, brand: Brand) {
  const g = sh.canvas.getContext("2d")!;
  const col = PANEL_COLORS[brand.color] ?? PANEL_COLORS[0];
  const img = g.createImageData(sh.w, sh.h);
  const d = img.data;
  for (let i = 0, p = 0; i < sh.shade.length; i++, p += 4) {
    const k = sh.shade[i];
    // Near-black fabric; the original shading keeps the folds visible
    d[p] = 6 + 30 * k;
    d[p + 1] = 7 + 32 * k;
    d[p + 2] = 10 + 38 * k;
    d[p + 3] = 255;
  }
  g.putImageData(img, 0, 0);

  const name = brand.name.trim() || "Your Brand";
  // Chest: name on the left, badge on the right
  const pc = sh.print;
  const q = pc.getContext("2d")!;
  q.clearRect(0, 0, pc.width, pc.height);
  q.textAlign = "center";
  q.textBaseline = "middle";
  const chest = fitName(q, name, 440, 300);
  q.font = `italic 800 ${chest.size}px ${FONT}`;
  q.fillStyle = col.print;
  chest.lines.forEach((l, i) => q.fillText(l, 260, 360 + (i - (chest.lines.length - 1) / 2) * chest.size * 1.02));
  q.beginPath();
  q.arc(770, 360, 160, 0, Math.PI * 2);
  q.fillStyle = "#11151d";
  q.fill();
  q.lineWidth = 16;
  q.strokeStyle = col.print;
  q.stroke();
  q.lineWidth = 3;
  q.beginPath();
  q.arc(770, 360, 132, 0, Math.PI * 2);
  q.stroke();
  // Badge: the brand's initials (the jacket carries only the brand)
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "B";
  q.fillStyle = col.print;
  q.font = `800 ${initials.length > 1 ? 120 : 150}px ${FONT}`;
  q.fillText(initials, 770, 368);

  // Back: the brand name, large
  const bc = sh.back;
  const b = bc.getContext("2d")!;
  b.clearRect(0, 0, bc.width, bc.height);
  b.textAlign = "center";
  b.textBaseline = "middle";
  const big = fitName(b, name.toUpperCase(), bc.width * 0.9, bc.height * 0.8);
  b.font = `800 ${big.size}px ${FONT}`;
  b.fillStyle = col.print;
  big.lines.forEach((l, i) => b.fillText(l, bc.width / 2, bc.height / 2 + (i - (big.lines.length - 1) / 2) * big.size * 1.02));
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
      // Phones: a little lower pixel density (about 25% fewer pixels to shade each frame); desktops as before.
      const phone = window.matchMedia("(max-width: 767px), (pointer: coarse)").matches;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, phone ? 1.5 : 1.75));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.1;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      // Studio reflections: the neutral room plus bright softboxes (overhead, two side strips, a front fill)
      // so the glossy paint shows long, clean highlights like a showroom photo.
      const studio = new RoomEnvironment();
      const softbox = (w: number, h: number, power: number, x: number, y: number, z: number) => {
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(power), side: THREE.DoubleSide })
        );
        m.position.set(x, y, z);
        m.lookAt(0, 1, 0);
        studio.add(m);
      };
      softbox(9, 3, 9, 0, 12, 0);
      softbox(1.2, 9, 7, -9, 4, 3);
      softbox(1.2, 9, 7, 9, 4, -3);
      softbox(6, 2, 3, 0, 3, 11);
      scene.environment = pmrem.fromScene(studio, 0.02).texture;
      scene.environmentIntensity = 1;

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
      grad.addColorStop(0, "rgba(32, 160, 248,0.55)");
      grad.addColorStop(0.55, "rgba(0, 88, 200,0.18)");
      grad.addColorStop(1, "rgba(0, 88, 200,0)");
      gg.fillStyle = grad;
      gg.fillRect(0, 0, 256, 256);
      const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(4.8, 4.8),
        new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(glowCanvas), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.002;
      scene.add(glow);
      const ringMat = new THREE.MeshBasicMaterial({ color: "#20a0f8", transparent: true, opacity: 0.55, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.02, 2.04, 128), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.004;
      scene.add(ring);
      const ring2 = new THREE.Mesh(
        new THREE.RingGeometry(2.3, 2.31, 128),
        new THREE.MeshBasicMaterial({ color: "#20a0f8", transparent: true, opacity: 0.22, depthWrite: false })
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
      let shirt: Shirt | null = null;
      let shirtTex: T3.CanvasTexture | null = null;
      let printTex: T3.CanvasTexture | null = null;
      let brandNow: Brand = brandRef.current;
      const loaded: Partial<Record<Kind, { group: T3.Group; anchor: T3.Object3D | null }>> = {};

      /** Showroom finish: painted bodywork gets a clear lacquer coat, rims become polished metal, glass
       *  stays clear and tyres stay matte rubber. */
      const gloss = (src: T3.Material): T3.Material => {
        const std = src as T3.MeshStandardMaterial;
        if (!std.isMeshStandardMaterial) return src;
        const name = (std.name || "").toLowerCase();
        const mat = new THREE.MeshPhysicalMaterial();
        THREE.MeshStandardMaterial.prototype.copy.call(mat, std);
        if (/glass/.test(name) || (std as T3.MeshPhysicalMaterial).transmission) {
          return src;
        }
        if (/llanta|tyre|tire|rubber/.test(name)) {
          mat.roughness = Math.max(0.7, std.roughness);
          mat.metalness = 0;
          return mat;
        }
        if (/metal|rin|rim|chrome/.test(name)) {
          mat.metalness = 1;
          mat.roughness = 0.22;
          mat.color.lerp(new THREE.Color("#c9ced6"), 0.55);
          mat.envMapIntensity = 1.3;
          return mat;
        }
        if (!std.roughnessMap && std.roughness >= 0.8) {
          // Canopy vinyl and seat covers: a soft sheen, not lacquer
          mat.clearcoat = 0.35;
          mat.clearcoatRoughness = 0.3;
          mat.roughness = 0.6;
          return mat;
        }
        mat.clearcoat = 1;
        mat.clearcoatRoughness = 0.05;
        mat.roughness = std.roughnessMap ? Math.min(std.roughness, 0.55) : Math.min(std.roughness, 0.35);
        mat.envMapIntensity = 1.15;
        mat.specularIntensity = 1;
        return mat;
      };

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
        root.position.set(-c.x, -box.min.y - MODELS[k].sink, -c.z);
        root.traverse((o) => {
          const m = o as T3.Mesh;
          if (m.isMesh) {
            m.castShadow = true;
            m.receiveShadow = true;
            m.material = ([] as T3.Material[]).concat(m.material).map(gloss) as unknown as T3.Material;
            if (Array.isArray(m.material) && m.material.length === 1) m.material = m.material[0];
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
        const y = box.min.y + size.y * 0.62;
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
        const tex = new THREE.CanvasTexture(drawPanel(panelCanvas, brandNow));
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

      /**
       * A rider in a campaign T-shirt standing beside the bike. The model stands in an A-pose; the arms are
       * lowered, and the shirt texture is repainted so the brand reads on the chest and the back.
       */
      const addRider = async (bikeHolder: T3.Group) => {
        const gltf = await loader.loadAsync("/models/rider.glb");
        const root = gltf.scene;
        root.updateMatrixWorld(true);
        const bone = (n: string) => {
          let found: T3.Object3D | null = null;
          root.traverse((o) => {
            if (!found && o.name.replace(/_\d+$/, "") === n) found = o;
          });
          return found as T3.Object3D | null;
        };
        const raw = new THREE.Box3().setFromObject(root);
        const tall = raw.max.y - raw.min.y || 1;

        // Shirt: find the mesh, measure chest/back in rest pose and map them into texture space
        let top: T3.SkinnedMesh | null = null;
        root.traverse((o) => {
          const m = o as T3.SkinnedMesh;
          if (m.isMesh && (m.material as T3.MeshStandardMaterial)?.name?.includes("Outfit_Top")) top = m;
        });
        if (top) {
          const mesh = top as T3.SkinnedMesh;
          const mat = mesh.material as T3.MeshStandardMaterial;
          const src = mat.map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
          if (src) {
            const w = Math.min(1024, src.width);
            const h = Math.min(1024, src.height);
            const c = document.createElement("canvas");
            c.width = w;
            c.height = h;
            const g = c.getContext("2d")!;
            g.drawImage(src, 0, 0, w, h);
            const px = g.getImageData(0, 0, w, h).data;
            const shade = new Float32Array(w * h);
            let lo = 1;
            let hi = 0;
            for (let i = 0; i < shade.length; i++) {
              const l = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
              shade[i] = l;
              lo = Math.min(lo, l);
              hi = Math.max(hi, l);
            }
            for (let i = 0; i < shade.length; i++) shade[i] = 0.25 + 0.75 * ((shade[i] - lo) / (hi - lo || 1));
            // Measure the chest in the rest pose (skinned positions): its height, front and back
            const pos = mesh.geometry.getAttribute("position");
            const P = new THREE.Vector3();
            let front = -Infinity;
            let back = Infinity;
            let half = 0;
            const yc = raw.min.y + tall * 0.69;
            for (let i = 0; i < pos.count; i++) {
              mesh.getVertexPosition(i, P).applyMatrix4(mesh.matrixWorld);
              if (Math.abs(P.y - yc) > tall * 0.03) continue;
              if (Math.abs(P.x) < 0.05) {
                front = Math.max(front, P.z);
                back = Math.min(back, P.z);
              }
              if (Math.abs(P.z - (front + back) / 2) < 0.06) half = Math.max(half, Math.abs(P.x));
            }
            const print = document.createElement("canvas");
            print.width = 1024;
            print.height = 760;
            const backPrint = document.createElement("canvas");
            backPrint.width = 1024;
            backPrint.height = 760;
            shirt = { canvas: c, shade, w, h, print, back: backPrint };
            paintShirt(shirt, brandNow);
            if (Number.isFinite(front) && Number.isFinite(back)) {
              // A thin curved layer just over the fabric, front and back
              const ptex = new THREE.CanvasTexture(print);
              ptex.colorSpace = THREE.SRGBColorSpace;
              ptex.anisotropy = renderer.capabilities.getMaxAnisotropy();
              printTex = ptex;
              const r = Math.max(0.12, half || 0.16);
              const arc = Math.min(1.5, 0.3 / r); // about 30 cm of fabric
              const pmat = new THREE.MeshStandardMaterial({
                map: ptex,
                transparent: true,
                roughness: 0.85,
                polygonOffset: true,
                polygonOffsetFactor: -4,
              });
              const make = (z: number, flip: boolean) => {
                const geo = new THREE.CylinderGeometry(r, r, (0.3 * 760) / 1024, 24, 1, true, -arc / 2, arc);
                const m = new THREE.Mesh(geo, pmat);
                m.rotation.y = flip ? Math.PI : 0;
                m.position.set(0, yc, flip ? z + r - 0.012 : z - r + 0.012);
                root.add(m);
              };
              make(front, false);
              make(back, true);
            }
            const tex = new THREE.CanvasTexture(c);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.flipY = false;
            tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
            mat.map = tex;
            mat.color.set("#ffffff");
            mat.needsUpdate = true;
            shirtTex = tex;
          }
        }

        // Relaxed arms: rotate each upper arm down about the body's forward axis
        const lower = (n: string, angle: number) => {
          const b = bone(n);
          if (!b || !b.parent) return;
          const pq = b.parent.getWorldQuaternion(new THREE.Quaternion());
          const delta = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle);
          b.quaternion.premultiply(pq.clone().invert().multiply(delta).multiply(pq));
          b.updateMatrixWorld(true);
        };
        lower("LeftArm", -0.5);
        lower("RightArm", 0.5);

        // Scale to the bike (a 125cc bike is about 1.95 m long), stand beside it, turned towards the viewer
        const scale = (MODELS.bike.length / 1.95) * (1.72 / tall);
        root.scale.setScalar(scale);
        const person = new THREE.Group();
        person.add(root);
        root.position.y = -raw.min.y * scale;
        person.position.set(0.78, 0, 0.15);
        person.rotation.y = 0.85;
        root.traverse((o) => {
          const m = o as T3.Mesh;
          if (m.isMesh) {
            m.castShadow = true;
            m.receiveShadow = true;
            m.frustumCulled = false; // skinned bounds don't follow the lowered arms
          }
        });
        bikeHolder.add(person);
        bikeHolder.updateMatrixWorld(true);
        // No label here: the print on the rider is the message, and a tag would cover it
        return null;
      };

      // One load per model, even when the prefetch and a click ask at the same time
      const loading: Partial<Record<Kind, Promise<{ group: T3.Group; anchor: T3.Object3D | null }>>> = {};
      const load = (k: Kind) =>
        (loading[k] ??= (async () => {
          const gltf = await loader.loadAsync(MODELS[k].url);
          const group = normalise(gltf.scene, k);
          const anchor = k === "auto" ? addPanel(group) : await addRider(group).catch(() => null);
          loaded[k] = { group, anchor };
          return loaded[k]!;
        })().catch((e) => {
          delete loading[k];
          throw e;
        }));

      // Motion state
      let current: { group: T3.Group; anchor: T3.Object3D | null } | null = null;
      let shownAt = 0;
      let yaw = 3.05; // Rear three-quarter view first: the ad panel faces the visitor
      const PANEL_YAW = 3.05;
      const RIDER_YAW = -0.25; // rider's chest towards the camera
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
        resize();
        if (hotspot.current) hotspot.current.dataset.kind = k;
      };

      const resize = () => {
        const w = el.clientWidth;
        const h = el.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // Wide enough to keep the whole vehicle and turntable in view on narrow screens.
        const base = want === "bike" ? 9.4 : 8.3; // the bike scene has a standing rider: a little more room
        const dist = camera.aspect < 1 ? base / camera.aspect ** 0.35 : base;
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
      let lastDraw = 0;
      const frame = (now: number) => {
        raf = 0;
        if (disposed || !visible || document.hidden) return;
        // While the vehicle is only turning slowly by itself, 30 frames a second look the same and cost
        // half the work; dragging, the brand preview and the entrance animation stay at full rate.
        const idling = !dragging && now >= focusUntil && now - shownAt > 900;
        if (idling && now - lastDraw < 1000 / 30 - 2) {
          raf = requestAnimationFrame(frame);
          return;
        }
        lastDraw = now;
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (!dragging && now < focusUntil) {
          // Ease to the nearest turn where the panel faces the camera, and hold there
          const goal = (want === "bike" ? RIDER_YAW : PANEL_YAW) - scrollYaw;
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
        // The bike (with its rider) is only fetched when a visitor shows interest in it: most never switch.
        preload: (k) => void load(k).catch(() => {}),
        brand: (b) => {
          brandNow = b;
          if (panelTex) {
            drawPanel(panelCanvas, b);
            panelTex.needsUpdate = true;
          }
          if (shirt && shirtTex) {
            paintShirt(shirt, b);
            shirtTex.needsUpdate = true;
            if (printTex) printTex.needsUpdate = true;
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
              <button
                key={k}
                type="button"
                className={kind === k ? s.on : ""}
                aria-pressed={kind === k}
                onClick={() => choose(k)}
                onPointerEnter={() => api.current?.preload(k)}
                onFocus={() => api.current?.preload(k)}
                onTouchStart={() => api.current?.preload(k)}
              >
                {MODELS[k].label}
              </button>
            ))}
          </div>
          <span className={s.hint}>Drag to rotate</span>
        </div>
      ) : null}
      {!failed ? (
        <form className={s.studio} onSubmit={(e) => e.preventDefault()} aria-label="Try your brand on the auto panel and the rider's jacket">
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
