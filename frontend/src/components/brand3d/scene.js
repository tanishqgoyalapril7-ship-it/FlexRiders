/**
 * 3D Brand Studio (admin only): a rider wearing the brand's T-shirt and a vehicle with the brand's rear flex.
 * Real GLB models (uploaded by an admin) are used when present: the logo is projected onto the real T-shirt
 * surface as a decal, and a printed flex is mounted on the vehicle's rear. Without them, built-in models made
 * from code are shown. Studio lighting comes from a CC0 HDRI. Units are metres; models face +Z.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createRoad } from './road';

const Y = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------- materials

const mat = (color, roughness = 0.6, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

function materials() {
  return {
    skin: mat('#8d5a3b', 0.55),
    hair: mat('#1b1410', 0.8),
    denim: mat('#26344d', 0.85),
    shoe: mat('#1d1d1f', 0.7),
    sole: mat('#e8e6e1', 0.8),
    helmet: mat('#111317', 0.25, 0.1),
    visor: mat('#0b0d12', 0.05, 0.4, { transparent: true, opacity: 0.85 }),
    bikeBody: mat('#14161a', 0.35, 0.3),
    bikeAccent: mat('#c81d25', 0.35, 0.2),
    chrome: mat('#d7dbe0', 0.15, 1),
    darkMetal: mat('#3a3d42', 0.45, 0.8),
    tyre: mat('#151515', 0.9),
    rim: mat('#2b2e33', 0.3, 0.9),
    seat: mat('#1a1a1a', 0.9),
    lightLens: mat('#fff8e7', 0.1, 0, { emissive: '#fff3c4', emissiveIntensity: 0.6 }),
    tailLens: mat('#b3121b', 0.2, 0, { emissive: '#7a0a10', emissiveIntensity: 0.6 }),
    autoGreen: mat('#1f8a3b', 0.4, 0.15),
    autoYellow: mat('#f2c230', 0.45, 0.05),
    canopy: mat('#151515', 0.95),
    glass: mat('#bcd6e6', 0.05, 0, { transparent: true, opacity: 0.35 }),
    plate: mat('#f7f7f2', 0.6),
    floor: mat('#2a2a2a', 0.8),
  };
}

// ---------------------------------------------------------------- geometry helpers

function add(parent, geometry, material, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  mesh.scale.set(...scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** A rounded limb (capsule) from point a to point b. */
function limb(parent, a, b, radius, material) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const dir = to.clone().sub(from);
  const length = Math.max(dir.length() - radius * 2, 0.001);
  const mesh = add(parent, new THREE.CapsuleGeometry(radius, length, 6, 16), material);
  mesh.position.copy(from.clone().add(to).multiplyScalar(0.5));
  mesh.quaternion.setFromUnitVectors(Y, dir.normalize());
  return mesh;
}

/** A wheel lying in the YZ plane (rolling along Z). */
function wheel(parent, m, radius, width, position) {
  const g = new THREE.Group();
  g.name = 'wheel';
  g.position.set(...position);
  add(g, new THREE.TorusGeometry(radius - width * 0.45, width * 0.5, 18, 48), m.tyre, [0, 0, 0], [0, Math.PI / 2, 0]);
  add(g, new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width * 0.7, 32), m.rim, [0, 0, 0], [0, 0, Math.PI / 2]);
  add(g, new THREE.CylinderGeometry(radius * 0.18, radius * 0.18, width * 1.05, 20), m.chrome, [0, 0, 0], [0, 0, Math.PI / 2]);
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    add(g, new THREE.BoxGeometry(width * 0.25, radius * 0.5, radius * 0.08), m.darkMetal,
      [0, Math.cos(a) * radius * 0.38, Math.sin(a) * radius * 0.38], [a, 0, 0]);
  }
  parent.add(g);
  return g;
}

// ---------------------------------------------------------------- brand textures

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function fit(img, maxW, maxH) {
  const s = Math.min(maxW / img.width, maxH / img.height);
  return [img.width * s, img.height * s];
}

function fitText(ctx, text, weight, maxW, startSize) {
  let size = startSize;
  ctx.font = `${weight} ${size}px Inter, Arial, sans-serif`;
  while (ctx.measureText(text).width > maxW && size > 10) {
    size -= 2;
    ctx.font = `${weight} ${size}px Inter, Arial, sans-serif`;
  }
  return size;
}

/** Logo (if any) with the wordmark under it, centred in a box. Without a logo, the wordmark alone. */
function drawMark(ctx, img, wordmark, cx, cy, maxW, maxH, color) {
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const text = (wordmark || '').trim();
  if (img && text) {
    const [w, h] = fit(img, maxW, maxH * 0.68);
    ctx.drawImage(img, cx - w / 2, cy - maxH / 2, w, h);
    const size = fitText(ctx, text, 800, maxW, maxH * 0.22);
    ctx.fillText(text, cx, cy - maxH / 2 + h + size * 0.85);
  } else if (img) {
    const [w, h] = fit(img, maxW, maxH);
    ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  } else {
    fitText(ctx, text || 'YOUR BRAND', 800, maxW, maxH * 0.5);
    ctx.fillText(text || 'YOUR BRAND', cx, cy);
  }
}

const contrast = (hex) => {
  const c = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#111111' : '#ffffff';
};

const canvasTexture = (canvas, srgb = true) => {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
};

/** Cotton jersey knit as a tiling normal map: fine vertical rows of loops, so light catches like fabric. */
function fabricNormal() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const loop = Math.sin((x / size) * Math.PI * 2 * 48) * 0.5 + Math.sin((y / size) * Math.PI * 2 * 64 + (x % 16 < 8 ? 0 : Math.PI)) * 0.25;
      const noise = (Math.random() - 0.5) * 0.25;
      const i = (y * size + x) * 4;
      img.data[i] = 128 + (loop + noise) * 40;
      img.data[i + 1] = 128 + (Math.cos((y / size) * Math.PI * 2 * 64) * 0.3 + noise) * 40;
      img.data[i + 2] = 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = canvasTexture(canvas, false);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 4);
  return tex;
}

/** T-shirt wrap for the built-in rider: u=0 is the chest (+Z), u=0.5 the back. Hem and side-seam stitching. */
async function shirtTexture(brand) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = brand.shirtColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, 'rgba(255,255,255,0.05)');
  grad.addColorStop(1, 'rgba(0,0,0,0.14)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Stitching: double hem at the bottom and the two side seams
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]);
  for (const y of [960, 985]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(2048, y);
    ctx.stroke();
  }
  for (const x of [512, 1536]) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 1024);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const img = await loadImage(brand.logo);
  const ink = contrast(brand.shirtColor);
  const show = brand.prints || {};
  if (show.back !== false) drawMark(ctx, img, brand.wordmark, 1024, 430, 640, 470, ink); // Back
  // u=0 is the chest centre; the wearer's left (+X) is just after it, the right just before u=1.
  if (show.chestLeft !== false) drawMark(ctx, img, '', 210, 300, 170, 120, ink);
  if (show.chestRight) drawMark(ctx, img, '', 1840, 300, 170, 120, ink);
  return canvasTexture(canvas);
}

/** A print on a transparent background, for decals on a real T-shirt model. */
async function printTexture(brand, withWordmark) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  const img = await loadImage(brand.logo);
  drawMark(ctx, img, withWordmark ? brand.wordmark : '', 512, 512, 960, 960, brand.printColor || contrast(brand.shirtColor));
  return canvasTexture(canvas);
}

/** The rear flex: logo, wordmark and an optional line on the flex colour, with tie-on eyelets. */
async function flexTexture(brand, aspect = 900 / 1600) {
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = Math.round(1600 * Math.min(Math.max(aspect, 0.25), 1.2));
  const H = canvas.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = brand.flexColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const ink = contrast(brand.flexColor);
  const img = await loadImage(brand.flexLogo || brand.logo);
  const line = (brand.tagline || '').trim();
  drawMark(ctx, img, brand.wordmark, 800, line ? H * 0.42 : H * 0.5, 1300, line ? H * 0.66 : H * 0.8, ink);
  if (line) {
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitText(ctx, line, 700, 1420, Math.min(84, H * 0.1));
    ctx.fillText(line, 800, H * 0.88);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (const [x, y] of [[40, 40], [1560, 40], [40, H - 40], [1560, H - 40], [800, 40], [800, H - 40]]) {
    ctx.beginPath();
    ctx.arc(x, y, 14, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvasTexture(canvas);
}

// ---------------------------------------------------------------- rider on a motorbike

function buildBike(m) {
  const bike = new THREE.Group();
  wheel(bike, m, 0.33, 0.11, [0, 0.33, 0.7]);
  wheel(bike, m, 0.33, 0.13, [0, 0.33, -0.68]);
  // Front fork and mudguard
  for (const x of [-0.07, 0.07]) limb(bike, [x, 0.33, 0.7], [x, 1.0, 0.5], 0.022, m.chrome);
  add(bike, new THREE.TorusGeometry(0.36, 0.03, 8, 24, Math.PI * 0.55), m.bikeAccent, [0, 0.33, 0.7], [0, Math.PI / 2, Math.PI * 0.32], [1, 1, 2.2]);
  // Handlebar, mirrors, headlight
  limb(bike, [-0.36, 1.08, 0.48], [0.36, 1.08, 0.48], 0.016, m.darkMetal);
  for (const x of [-0.33, 0.33]) {
    limb(bike, [x, 1.08, 0.48], [x * 1.1, 1.08, 0.48], 0.03, m.seat);
    limb(bike, [x * 0.8, 1.09, 0.47], [x * 0.95, 1.28, 0.44], 0.008, m.darkMetal);
    add(bike, new THREE.SphereGeometry(0.05, 16, 12), m.chrome, [x * 0.97, 1.3, 0.44], [0, 0, 0], [1, 0.75, 0.3]);
  }
  add(bike, new RoundedBoxGeometry(0.24, 0.22, 0.14, 4, 0.05), m.bikeBody, [0, 0.98, 0.58]);
  add(bike, new THREE.CylinderGeometry(0.085, 0.085, 0.04, 28), m.lightLens, [0, 0.98, 0.66], [Math.PI / 2, 0, 0]);
  add(bike, new RoundedBoxGeometry(0.2, 0.06, 0.03, 2, 0.01), m.darkMetal, [0, 1.12, 0.56], [-0.4, 0, 0]);
  // Tank, side panels, seat, tail
  add(bike, new THREE.SphereGeometry(0.2, 32, 24), m.bikeAccent, [0, 0.9, 0.22], [0.1, 0, 0], [1.0, 0.62, 1.45]);
  add(bike, new RoundedBoxGeometry(0.3, 0.16, 0.5, 4, 0.05), m.bikeBody, [0, 0.74, -0.18]);
  add(bike, new RoundedBoxGeometry(0.28, 0.07, 0.62, 4, 0.03), m.seat, [0, 0.86, -0.22]);
  add(bike, new RoundedBoxGeometry(0.22, 0.1, 0.3, 4, 0.04), m.bikeAccent, [0, 0.85, -0.6], [0.15, 0, 0]);
  add(bike, new RoundedBoxGeometry(0.14, 0.05, 0.03, 2, 0.01), m.tailLens, [0, 0.84, -0.76]);
  add(bike, new RoundedBoxGeometry(0.16, 0.09, 0.012, 2, 0.004), m.plate, [0, 0.66, -0.8], [0.2, 0, 0]);
  // Rear mudguard
  add(bike, new THREE.TorusGeometry(0.37, 0.025, 8, 24, Math.PI * 0.5), m.bikeBody, [0, 0.33, -0.68], [0, Math.PI / 2, Math.PI * 0.55], [1, 1, 2.6]);
  // Frame, engine, exhaust, swingarm, pegs
  limb(bike, [0, 0.98, 0.48], [0, 0.55, 0.12], 0.035, m.darkMetal);
  limb(bike, [0, 0.82, 0.38], [0, 0.78, -0.4], 0.03, m.darkMetal);
  add(bike, new RoundedBoxGeometry(0.26, 0.28, 0.36, 4, 0.04), m.darkMetal, [0, 0.52, 0.05]);
  for (let i = 0; i < 4; i += 1) add(bike, new THREE.BoxGeometry(0.3, 0.012, 0.3), m.chrome, [0, 0.6 + i * 0.035, 0.05]);
  limb(bike, [0.12, 0.42, 0.12], [0.16, 0.42, -0.35], 0.03, m.chrome);
  limb(bike, [0.16, 0.42, -0.35], [0.17, 0.5, -0.72], 0.05, m.chrome);
  for (const x of [-0.09, 0.09]) limb(bike, [x, 0.5, 0.0], [x, 0.33, -0.68], 0.022, m.darkMetal);
  for (const x of [-0.18, 0.18]) limb(bike, [x * 0.6, 0.45, 0.12], [x, 0.45, 0.12], 0.015, m.chrome);
  return bike;
}

function buildRider(m, shirt) {
  const rider = new THREE.Group();
  const hip = new THREE.Vector3(0, 0.98, -0.18);
  const lean = 0.32; // Forward lean (radians)
  // Torso: a tapered cylinder wearing the T-shirt texture
  const torsoPivot = new THREE.Group();
  torsoPivot.position.copy(hip);
  torsoPivot.rotation.x = lean;
  rider.add(torsoPivot);
  const torso = add(torsoPivot, new THREE.CylinderGeometry(0.205, 0.175, 0.56, 64, 4), shirt, [0, 0.3, 0], [0, 0, 0], [1.12, 1, 0.72]);
  torso.name = 'shirt';
  add(torsoPivot, new THREE.SphereGeometry(0.205, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), shirt, [0, 0.58, 0], [0, 0, 0], [1.12, 0.45, 0.72]); // Shoulders
  add(torsoPivot, new THREE.CylinderGeometry(0.18, 0.18, 0.14, 48), m.denim, [0, 0.02, 0], [0, 0, 0], [1.12, 1, 0.75]); // Waist
  // World positions on the leaning torso
  const onTorso = (x, y, z) => new THREE.Vector3(x, y * Math.cos(lean) - z * Math.sin(lean), y * Math.sin(lean) + z * Math.cos(lean)).add(hip);
  const neck = onTorso(0, 0.66, 0);
  const head = onTorso(0, 0.8, 0.03);
  limb(rider, neck.toArray(), onTorso(0, 0.72, 0.01).toArray(), 0.055, m.skin);
  // Helmet with visor (the face isn't visible, like a real rider)
  add(rider, new THREE.SphereGeometry(0.15, 40, 30), m.helmet, head.toArray(), [0, 0, 0], [0.95, 1.03, 1.08]);
  add(rider, new THREE.SphereGeometry(0.152, 40, 20, -Math.PI * 0.32, Math.PI * 0.64, Math.PI * 0.32, Math.PI * 0.3), m.visor,
    head.toArray(), [0, 0, 0], [0.96, 1.04, 1.1]);
  add(rider, new THREE.TorusGeometry(0.14, 0.012, 8, 40, Math.PI), m.bikeAccent, head.toArray(), [0, Math.PI / 2, 0], [1, 1.04, 1.08]);
  // Arms: short sleeve in the shirt, forearm skin, gloves on the grips
  for (const side of [-1, 1]) {
    const shoulder = onTorso(side * 0.235, 0.55, 0);
    const elbow = new THREE.Vector3(side * 0.31, 1.2, 0.2);
    const grip = new THREE.Vector3(side * 0.33, 1.08, 0.48);
    const sleeveEnd = shoulder.clone().lerp(elbow, 0.55);
    limb(rider, shoulder.toArray(), sleeveEnd.toArray(), 0.064, shirt);
    limb(rider, sleeveEnd.toArray(), elbow.toArray(), 0.045, m.skin);
    limb(rider, elbow.toArray(), grip.toArray(), 0.04, m.skin);
    add(rider, new THREE.SphereGeometry(0.045, 16, 12), m.shoe, grip.toArray(), [0, 0, 0], [1.1, 0.9, 1.2]);
    // Legs: thigh along the tank, shin down to the peg, shoe
    const hipJoint = new THREE.Vector3(side * 0.11, 0.95, -0.16);
    const knee = new THREE.Vector3(side * 0.2, 0.88, 0.24);
    const ankle = new THREE.Vector3(side * 0.2, 0.47, 0.1);
    limb(rider, hipJoint.toArray(), knee.toArray(), 0.075, m.denim);
    limb(rider, knee.toArray(), ankle.toArray(), 0.058, m.denim);
    add(rider, new RoundedBoxGeometry(0.1, 0.08, 0.24, 3, 0.03), m.shoe, [side * 0.2, 0.44, 0.16]);
    add(rider, new RoundedBoxGeometry(0.105, 0.02, 0.25, 2, 0.008), m.sole, [side * 0.2, 0.4, 0.16]);
  }
  return rider;
}

// ---------------------------------------------------------------- auto-rickshaw

function buildAuto(m, flex) {
  const auto = new THREE.Group();
  // Wheels: one in front, two at the back
  wheel(auto, m, 0.23, 0.13, [0, 0.23, 1.0]);
  wheel(auto, m, 0.23, 0.14, [-0.62, 0.23, -0.62]);
  wheel(auto, m, 0.23, 0.14, [0.62, 0.23, -0.62]);
  // Floor and lower body (green), rear wheel arches
  add(auto, new RoundedBoxGeometry(1.24, 0.1, 2.0, 4, 0.04), m.floor, [0, 0.4, -0.12]);
  add(auto, new RoundedBoxGeometry(1.3, 0.48, 1.12, 6, 0.1), m.autoGreen, [0, 0.66, -0.56]);
  for (const x of [-0.62, 0.62]) add(auto, new THREE.TorusGeometry(0.28, 0.05, 10, 24, Math.PI), m.autoGreen, [x, 0.25, -0.62], [0, Math.PI / 2, 0]);
  // Front cowl (driver's cabin), nose and mudguard
  add(auto, new RoundedBoxGeometry(1.0, 0.5, 0.62, 6, 0.12), m.autoGreen, [0, 0.66, 0.42]);
  add(auto, new RoundedBoxGeometry(0.62, 0.7, 0.32, 6, 0.14), m.autoGreen, [0, 0.82, 0.78], [-0.18, 0, 0]);
  add(auto, new RoundedBoxGeometry(0.5, 0.06, 0.12, 3, 0.02), m.autoYellow, [0, 0.64, 0.96], [-0.18, 0, 0]);
  add(auto, new THREE.TorusGeometry(0.29, 0.04, 8, 24, Math.PI * 0.7), m.autoGreen, [0, 0.23, 1.0], [0, Math.PI / 2, Math.PI * 0.15], [1, 1, 2.2]);
  add(auto, new THREE.CylinderGeometry(0.075, 0.075, 0.05, 28), m.lightLens, [0, 1.0, 0.95], [Math.PI / 2 - 0.18, 0, 0]);
  for (const x of [-0.24, 0.24]) add(auto, new THREE.SphereGeometry(0.035, 16, 12), mat('#ffb000', 0.2, 0, { emissive: '#a86c00', emissiveIntensity: 0.6 }), [x, 1.02, 0.9]);
  // Windshield and its frame, handlebar, driver seat
  const glass = add(auto, new THREE.PlaneGeometry(0.98, 0.62), m.glass, [0, 1.36, 0.82], [-0.12, 0, 0]);
  glass.castShadow = false;
  for (const x of [-0.5, 0.5]) limb(auto, [x, 0.9, 0.86], [x * 1.02, 1.72, 0.74], 0.022, m.darkMetal);
  limb(auto, [-0.5, 1.68, 0.76], [0.5, 1.68, 0.76], 0.02, m.darkMetal);
  limb(auto, [-0.32, 1.05, 0.55], [0.32, 1.05, 0.55], 0.016, m.chrome);
  add(auto, new RoundedBoxGeometry(0.5, 0.1, 0.32, 3, 0.04), m.seat, [0, 0.95, 0.22]);
  // Passenger bench and backrest
  add(auto, new RoundedBoxGeometry(1.12, 0.12, 0.44, 3, 0.05), m.seat, [0, 0.96, -0.62]);
  add(auto, new RoundedBoxGeometry(1.12, 0.4, 0.1, 3, 0.04), m.seat, [0, 1.18, -0.88]);
  // Canopy: frame posts, curved roof, yellow trim
  for (const [x, z] of [[-0.64, -1.08], [0.64, -1.08], [-0.6, 0.15], [0.6, 0.15]]) limb(auto, [x, 0.9, z], [x, 1.72, z], 0.02, m.darkMetal);
  const roofGeo = new THREE.CylinderGeometry(1.1, 1.1, 1.98, 48, 1, true, -0.62, 1.24);
  const roof = add(auto, roofGeo, m.canopy, [0, 0.66, -0.17], [-Math.PI / 2, 0, 0]);
  roof.material = m.canopy.clone();
  roof.material.side = THREE.DoubleSide;
  add(auto, new RoundedBoxGeometry(1.34, 0.06, 0.06, 2, 0.02), m.autoYellow, [0, 1.72, 0.8]);
  for (const x of [-0.65, 0.65]) add(auto, new RoundedBoxGeometry(0.04, 0.06, 1.92, 2, 0.02), m.autoYellow, [x, 1.6, -0.17]);
  // Rear canopy panel with the brand flex, tail lights and number plate
  // Back cloth panel: flat bottom, arched top that follows the roof's curve.
  const arch = new THREE.Shape();
  const R = 1.1;
  const cy = 0.66;
  const half = R * Math.sin(0.62);
  arch.moveTo(-half, 0.9);
  arch.lineTo(-half, cy + R * Math.cos(0.62));
  for (let i = 0; i <= 24; i += 1) {
    const a = -0.62 + (1.24 * i) / 24;
    arch.lineTo(R * Math.sin(a), cy + R * Math.cos(a));
  }
  arch.lineTo(half, 0.9);
  arch.lineTo(-half, 0.9);
  const panel = add(auto, new THREE.ExtrudeGeometry(arch, { depth: 0.04, bevelEnabled: false }), m.canopy, [0, 0, -1.16]);
  panel.material = m.canopy.clone();
  panel.material.side = THREE.DoubleSide;
  const flexMesh = add(auto, new THREE.PlaneGeometry(1.14, 0.64), flex, [0, 1.27, -1.17], [0, Math.PI, 0]);
  flexMesh.name = 'flex';
  for (const x of [-0.56, 0.56]) add(auto, new RoundedBoxGeometry(0.12, 0.07, 0.03, 2, 0.01), m.tailLens, [x, 0.74, -1.13]);
  add(auto, new RoundedBoxGeometry(0.34, 0.12, 0.02, 2, 0.01), m.autoYellow, [0, 0.62, -1.13]);
  add(auto, new RoundedBoxGeometry(1.32, 0.06, 0.08, 2, 0.02), m.chrome, [0, 0.44, -1.13]);
  return auto;
}

// ---------------------------------------------------------------- real (GLB) models

export const DEFAULT_PLACEMENT = {
  // The person: which prints, print sizes, and the riding pose when a bike is loaded (metres / degrees).
  rider: {
    facing: 'front', rotate_y: 0,
    back_logo: true, chest_left: true, chest_right: false,
    back_height: 0.7, back_size: 0.2, chest_height: 0.73, chest_size: 0.055, chest_side: 0.05,
    seat_forward: -0.18, seat_lift: 0.0, grip_forward: 0.3, grip_height: 1.1, grip_width: 0.68, tint_top: true,
    peg_forward: 0.02, peg_height: 0.34, lean: 22,
  },
  bike: { facing: 'back', rotate_y: 0 },
  vehicle: {
    facing: 'front', rotate_y: 0,
    flex_back: true, flex_left: true, flex_right: true,
    flex_height: 0.62, flex_width: 0.8, flex_aspect: 1.78, flex_inset: 0,
    side_length: 0.25, side_height: 0.2, side_z: 0.25, side_y: 0.7,
  },
};
const TARGET = { rider: { height: 1.74 }, bike: { length: 2.05 }, vehicle: { length: 2.75 } };

/** Puts a model the right way round (front = +Z), at real size, on the floor at the centre. */
function normalise(root, kind, placement) {
  const holder = new THREE.Group();
  holder.add(root);
  root.position.set(0, 0, 0);
  root.rotation.set(0, THREE.MathUtils.degToRad(placement.rotate_y || 0) + (placement.facing === 'back' ? Math.PI : 0), 0);
  root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const goal = TARGET[kind];
  const auto = goal.height ? goal.height / (size.y || 1) : goal.length / (Math.max(size.x, size.z) || 1);
  root.scale.setScalar(placement.scale || auto);
  root.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(root);
  const centre = box.getCenter(new THREE.Vector3());
  root.position.set(-centre.x, -box.min.y, -centre.z);
  holder.updateMatrixWorld(true);
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
    }
  });
  return holder;
}

function meshesOf(root, filter) {
  const list = [];
  root.traverse((o) => o.isMesh && o.visible && (!filter || filter(o)) && list.push(o));
  return list;
}

/** First surface hit by a ray, with its world-space normal. */
function hit(meshes, origin, dir) {
  const ray = new THREE.Raycaster(origin, dir.clone().normalize());
  const found = ray.intersectObjects(meshes, false)[0];
  if (!found) return null;
  const normal = found.face ? found.face.normal.clone().transformDirection(found.object.matrixWorld) : dir.clone().negate();
  if (normal.dot(dir) > 0) normal.negate();
  return { point: found.point, normal, mesh: found.object };
}

/** A logo printed onto the real T-shirt surface (projected decal, follows the fabric's folds). */
function decal(hitInfo, texture, width) {
  const helper = new THREE.Object3D();
  helper.position.copy(hitInfo.point);
  helper.lookAt(hitInfo.point.clone().add(hitInfo.normal));
  const geometry = new DecalGeometry(hitInfo.mesh, hitInfo.point, helper.rotation, new THREE.Vector3(width, width, width * 0.6));
  const material = new THREE.MeshStandardMaterial({
    map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.8,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

/** Bikes whose wheels aren't named: find the two tyres by shape (thin across, round in side view) and group
 *  every small part around each one (rim, spokes, disc, hub) under a pivot at the wheel centre, so it can spin. */
function groupWheels(root) {
  root.updateMatrixWorld(true);
  const all = new THREE.Box3().setFromObject(root);
  const S = all.getSize(new THREE.Vector3());
  const lengthAxis = S.z >= S.x ? 'z' : 'x';
  const axle = lengthAxis === 'z' ? 'x' : 'z';
  const length = S[lengthAxis];
  const parts = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const box = new THREE.Box3().setFromObject(o);
    parts.push({ o, box, c: box.getCenter(new THREE.Vector3()), s: box.getSize(new THREE.Vector3()) });
  });
  const tyres = parts
    .filter((p) => {
      const d = Math.max(p.s.y, p.s[lengthAxis]);
      return p.s[axle] < 0.3 * d && p.s.y / p.s[lengthAxis] > 0.8 && p.s.y / p.s[lengthAxis] < 1.25 && d > 0.2 * length && d < 0.5 * length;
    })
    .sort((a, b) => b.s.y - a.s.y);
  const wheels = [];
  for (const t of tyres) {
    if (wheels.every((w) => Math.abs(w.c[lengthAxis] - t.c[lengthAxis]) > 0.3 * length)) wheels.push(t);
    if (wheels.length === 2) break;
  }
  for (const w of wheels) {
    const r = w.s.y / 2;
    const pivot = new THREE.Group();
    pivot.name = 'wheel';
    pivot.userData.axle = axle;
    pivot.position.copy(w.c);
    root.add(pivot);
    pivot.updateMatrixWorld(true);
    for (const p of parts) {
      const near = Math.hypot(p.c.y - w.c.y, p.c[lengthAxis] - w.c[lengthAxis]) < 0.35 * r;
      const small = Math.max(p.s.y, p.s[lengthAxis]) <= 2.15 * r && p.s[axle] < 1.2 * r;
      if (p.o.parent && near && small && !(p.box.containsBox(w.box) && p !== w)) pivot.attach(p.o);
    }
  }
  return wheels.length;
}

// ---------------------------------------------------------------- posing a rigged person on the bike

/** Bones by their plain name ("Hips_66" -> "Hips"). */
function bonesOf(root) {
  const map = {};
  root.traverse((o) => {
    if (o.isBone) map[o.name.replace(/_\d+$/, '').replace(/^mixamorig:?/, '')] = o;
  });
  return map;
}

const wpos = (o) => o.getWorldPosition(new THREE.Vector3());

/** Rotate `bone` so the direction from it to `tip` points along `dir` (world space). */
function aim(bone, tip, dir) {
  bone.updateWorldMatrix(true, true);
  const from = wpos(tip).sub(wpos(bone)).normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(from, dir.clone().normalize());
  const world = bone.getWorldQuaternion(new THREE.Quaternion());
  const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parent.invert().multiply(turn.multiply(world)));
  bone.updateWorldMatrix(false, true);
}

/** Two-bone IK: upper bone -> middle joint -> end reaches `target`, bending toward `pole`. */
function reach(upper, middle, end, target, pole) {
  upper.updateWorldMatrix(true, true);
  const a = wpos(middle).distanceTo(wpos(upper));
  const b = wpos(end).distanceTo(wpos(middle));
  const root = wpos(upper);
  const toTarget = target.clone().sub(root);
  const d = Math.min(toTarget.length(), a + b - 1e-4);
  const dir = toTarget.normalize();
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(a * a - x * x, 0));
  const side = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  const joint = root.clone().add(dir.clone().multiplyScalar(x)).add(side.multiplyScalar(h));
  aim(upper, middle, joint.clone().sub(root));
  aim(middle, end, root.clone().add(dir.multiplyScalar(d)).sub(wpos(middle)));
}

/** Pose: seated on the bike (hands on the grips, feet on the pegs), or standing with arms down. */
function pose(person, bones, p, bike) {
  const B = bones;
  if (!B.Hips || !B.LeftArm || !B.LeftUpLeg) return false;
  const leftSign = Math.sign(wpos(B.LeftArm).x - wpos(B.Hips).x) || 1; // The wearer's left (+X when facing +Z)
  if (!bike) {
    for (const [s, sign] of [['Left', leftSign], ['Right', -leftSign]]) {
      aim(B[`${s}Arm`], B[`${s}ForeArm`], new THREE.Vector3(sign * 0.18, -1, 0.02));
      aim(B[`${s}ForeArm`], B[`${s}Hand`], new THREE.Vector3(sign * 0.05, -1, 0.12));
    }
    return true;
  }
  // Seat height from the bike itself
  const parts = meshesOf(bike);
  const seat = hit(parts, new THREE.Vector3(0, 4, p.seat_forward), new THREE.Vector3(0, -1, 0));
  const seatY = seat ? seat.point.y : 0.85;
  const hips = new THREE.Vector3(0, seatY + 0.1 + p.seat_lift, p.seat_forward);
  person.position.add(hips.clone().sub(wpos(B.Hips)));
  person.updateMatrixWorld(true);
  const lean = THREE.MathUtils.degToRad(p.lean);
  if (B.Spine && B.Neck) aim(B.Spine, B.Neck, new THREE.Vector3(0, Math.cos(lean), Math.sin(lean)));
  if (B.Neck && B.Head) aim(B.Neck, B.Head, new THREE.Vector3(0, Math.cos(lean * 0.25), Math.sin(lean * 0.25)));
  for (const [s, sign] of [['Left', leftSign], ['Right', -leftSign]]) {
    const ankle = new THREE.Vector3(sign * 0.2, p.peg_height + 0.07, p.peg_forward - 0.06);
    reach(B[`${s}UpLeg`], B[`${s}Leg`], B[`${s}Foot`], ankle, new THREE.Vector3(sign * 0.3, 0.5, 1));
    if (B[`${s}ToeBase`]) aim(B[`${s}Foot`], B[`${s}ToeBase`], new THREE.Vector3(0, -0.25, 1));
    const wrist = new THREE.Vector3(sign * p.grip_width * 0.5, p.grip_height, p.grip_forward - 0.05);
    reach(B[`${s}Arm`], B[`${s}ForeArm`], B[`${s}Hand`], wrist, new THREE.Vector3(sign * 1, -0.7, -0.4));
    const finger = B[`${s}HandMiddle1`];
    if (finger) aim(B[`${s}Hand`], finger, new THREE.Vector3(sign * 0.15, -0.35, 1));
  }
  return true;
}

/** Freeze a posed (skinned) person into ordinary meshes, so prints can be projected onto the T-shirt. */
function bake(root) {
  root.updateMatrixWorld(true);
  const skinned = [];
  root.traverse((o) => o.isSkinnedMesh && skinned.push(o));
  for (const mesh of skinned) {
    mesh.skeleton.update();
    const src = mesh.geometry;
    const geo = new THREE.BufferGeometry();
    for (const name of Object.keys(src.attributes)) {
      if (name !== 'skinIndex' && name !== 'skinWeight') geo.setAttribute(name, src.attributes[name].clone());
    }
    if (src.index) geo.setIndex(src.index.clone());
    const pos = geo.attributes.position;
    const nrm = geo.attributes.normal;
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 1) {
      v.fromBufferAttribute(src.attributes.position, i);
      if (nrm) n.fromBufferAttribute(src.attributes.normal, i).multiplyScalar(0.01).add(v);
      mesh.applyBoneTransform(i, v);
      pos.setXYZ(i, v.x, v.y, v.z);
      if (nrm) {
        tmp.copy(n);
        mesh.applyBoneTransform(i, tmp);
        tmp.sub(v).normalize();
        nrm.setXYZ(i, tmp.x, tmp.y, tmp.z);
      }
    }
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const still = new THREE.Mesh(geo, mesh.material);
    still.name = mesh.name;
    still.position.copy(mesh.position);
    still.quaternion.copy(mesh.quaternion);
    still.scale.copy(mesh.scale);
    still.castShadow = still.receiveShadow = true;
    mesh.parent.add(still);
    mesh.parent.remove(mesh);
  }
  root.updateMatrixWorld(true);
}

/** A rigged person who can sit on a vehicle and get off it. Bones are reset to the rest pose every frame and
 *  posed from targets (hips, lean, ankles, wrists) with two-bone IK, so any key pose can blend into the next. */
const smooth = (x) => x * x * (3 - 2 * x);

function createActor(source, p) {
  const person = cloneSkinned(source);
  const holder = normalise(person, 'rider', p);
  const bones = bonesOf(person);
  if (!bones.Hips || !bones.LeftArm || !bones.LeftUpLeg || !bones.LeftFoot) return { holder, person, bones, keys: null, prints: [] };
  const rest = [];
  person.traverse((o) => o.isBone && rest.push([o, o.quaternion.clone()]));
  holder.updateMatrixWorld(true);
  return {
    holder, person, bones, rest, prints: [], keys: null,
    base: person.position.clone(),
    leftSign: Math.sign(wpos(bones.LeftArm).x - wpos(bones.Hips).x) || 1,
    standY: wpos(bones.Hips).y,
    footY: wpos(bones.LeftFoot).y,
  };
}

/** Pose the actor from one (blended) frame of targets, all in the holder's parent space. */
function applyFrame(actor, f) {
  const B = actor.bones;
  for (const [bone, q] of actor.rest) bone.quaternion.copy(q);
  actor.person.position.copy(actor.base);
  actor.holder.updateMatrixWorld(true);
  const toWorld = (v) => actor.holder.parent ? actor.holder.parent.localToWorld(v.clone()) : v.clone();
  actor.person.position.add(toWorld(f.hips).sub(wpos(B.Hips)));
  actor.person.updateMatrixWorld(true);
  const lean = THREE.MathUtils.degToRad(f.lean);
  if (B.Spine && B.Neck) aim(B.Spine, B.Neck, new THREE.Vector3(0, Math.cos(lean), Math.sin(lean)));
  if (B.Neck && B.Head) aim(B.Neck, B.Head, new THREE.Vector3(0, Math.cos(lean * 0.25), Math.sin(lean * 0.25)));
  const L = actor.leftSign;
  for (const [s, sign, ankle, hand] of [['Left', L, f.aL, f.hL], ['Right', -L, f.aR, f.hR]]) {
    reach(B[`${s}UpLeg`], B[`${s}Leg`], B[`${s}Foot`], toWorld(ankle), new THREE.Vector3(sign * 0.25, 0.3, 1));
    if (B[`${s}ToeBase`]) aim(B[`${s}Foot`], B[`${s}ToeBase`], new THREE.Vector3(0, -0.2, 1));
    reach(B[`${s}Arm`], B[`${s}ForeArm`], B[`${s}Hand`], toWorld(hand), new THREE.Vector3(sign * 1, -0.7, -0.4));
    const finger = B[`${s}HandMiddle1`];
    if (finger) aim(B[`${s}Hand`], finger, new THREE.Vector3(sign * 0.1, -0.5, 0.8));
  }
}

/** Blend the key poses at time t (seconds). */
function frameAt(keys, t) {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1].t) i += 1;
  const a = keys[i];
  const b = keys[Math.min(i + 1, keys.length - 1)];
  const k = b.t === a.t ? 0 : smooth(THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1));
  const out = { lean: a.f.lean + (b.f.lean - a.f.lean) * k };
  for (const n of ['hips', 'aL', 'aR', 'hL', 'hR']) out[n] = a.f[n].clone().lerp(b.f[n], k);
  return out;
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const handDown = (hips, sign) => hips.clone().add(V(sign * 0.22, -0.02, 0.05));

/** Key poses for riding the bike and getting off on its left side, holding the handlebar. */
function bikeKeys(actor, bike, p) {
  const seat = hit(meshesOf(bike), V(0, 4, p.seat_forward), V(0, -1, 0));
  const seatY = seat ? seat.point.y : 0.85;
  const L = actor.leftSign;
  const sf = p.seat_forward;
  const H = actor.standY;
  const fy = actor.footY;
  const S = V(0, seatY + 0.1 + p.seat_lift, sf);
  const peg = (s) => V(s * 0.2, p.peg_height + 0.07, p.peg_forward - 0.06);
  const grip = (s) => V(s * p.grip_width * 0.5, p.grip_height, p.grip_forward - 0.05);
  const h2 = V(L * 0.14, seatY + 0.2, sf - 0.02);
  const h3 = V(L * 0.42, H * 0.92, sf);
  const h4 = V(L * 0.74, H * 0.99, sf + 0.08);
  return [
    { t: 0, f: { hips: S, lean: p.lean, aL: peg(L), aR: peg(-L), hL: grip(L), hR: grip(-L) } },
    { t: 1.0, f: { hips: S, lean: 14, aL: V(L * 0.36, fy, sf + 0.2), aR: peg(-L), hL: grip(L), hR: grip(-L) } },
    { t: 1.8, f: { hips: h2, lean: 18, aL: V(L * 0.38, fy, sf + 0.15), aR: V(-L * 0.02, seatY + 0.28, sf - 0.55), hL: grip(L), hR: grip(-L) } },
    { t: 2.6, f: { hips: h3, lean: 8, aL: V(L * 0.45, fy, sf + 0.1), aR: V(L * 0.62, fy + 0.18, sf - 0.3), hL: grip(L), hR: handDown(h3, -L) } },
    { t: 3.4, f: { hips: h4, lean: 3, aL: V(L * 0.64, fy, sf + 0.18), aR: V(L * 0.86, fy, sf), hL: grip(L), hR: handDown(h4, -L) } },
  ];
}

/** Key poses for driving the auto and stepping out on the kerb (left) side. */
function autoKeys(actor, auto) {
  const box = new THREE.Box3().setFromObject(auto);
  const size = box.getSize(new THREE.Vector3());
  const parts = meshesOf(auto);
  const sz = box.min.z + size.z * 0.58;
  const seat = hit(parts, V(0, 4, sz), V(0, -1, 0));
  const seatY = THREE.MathUtils.clamp(seat ? seat.point.y : 0.75, 0.55, 0.78);
  const floor = hit(parts, V(0.18, seatY - 0.05, sz + 0.4), V(0, -1, 0));
  const floorY = THREE.MathUtils.clamp(floor ? floor.point.y : 0.4, 0.3, seatY - 0.3);
  const L = actor.leftSign;
  const H = actor.standY;
  const fy = actor.footY;
  const S = V(0, seatY + 0.1, sz);
  const bar = (s) => V(s * 0.3, seatY + 0.36, sz + 0.36);
  const feet = (s) => V(s * 0.16, floorY + 0.08, sz + 0.3);
  const h2 = V(L * 0.25, seatY + 0.12, sz + 0.02);
  const h3 = V(L * 0.62, H * 0.86, sz + 0.05);
  const h4 = V(L * 1.0, H * 0.98, sz);
  return [
    { t: 0, f: { hips: S, lean: 6, aL: feet(L), aR: feet(-L), hL: bar(L), hR: bar(-L) } },
    { t: 1.0, f: { hips: S, lean: 6, aL: feet(L), aR: feet(-L), hL: bar(L), hR: bar(-L) } },
    { t: 1.8, f: { hips: h2, lean: 20, aL: V(L * 0.78, fy, sz + 0.2), aR: feet(L * 0.2), hL: handDown(h2, L), hR: bar(-L) } },
    { t: 2.6, f: { hips: h3, lean: 24, aL: V(L * 0.85, fy, sz + 0.15), aR: V(L * 0.48, floorY + 0.1, sz + 0.25), hL: handDown(h3, L), hR: handDown(h3, -L) } },
    { t: 3.4, f: { hips: h4, lean: 3, aL: V(L * 1.12, fy, sz + 0.02), aR: V(L * 0.88, fy, sz - 0.02), hL: handDown(h4, L), hR: handDown(h4, -L) } },
  ];
}

const ACT_END = 3.4;
const STOP_AT = 1.0;

const isTop = (o) => /outfit_top|shirt|top|torso|upper/i.test(`${o.name} ${[].concat(o.material).map((x) => x && x.name).join(' ')}`);

// ---------------------------------------------------------------- scene

export function createBrandScene(container, { assetBase = '/' } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e8ebef');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  // Real studio lighting (CC0 HDRI from Poly Haven) for reflections on paint, chrome, glass and skin.
  new RGBELoader().load(`${assetBase}studio/studio_small_09_1k.hdr`, (hdr) => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const env = pmrem.fromEquirectangular(hdr).texture;
    if (scene.environment) scene.environment.dispose();
    scene.environment = env;
    scene.environmentIntensity = 0.9;
    hdr.dispose();
  });

  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 100);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.6;
  controls.maxDistance = 9;
  controls.maxPolarAngle = Math.PI / 2 - 0.03; // Never below the floor
  controls.autoRotateSpeed = 1.4;

  const key = new THREE.DirectionalLight('#ffffff', 1.6);
  key.position.set(3, 6, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 20 });
  key.shadow.bias = -0.0004;
  key.shadow.radius = 4;
  scene.add(key, new THREE.HemisphereLight('#ffffff', '#c9ced6', 0.35));
  const rim = new THREE.DirectionalLight('#dfe8ff', 0.7);
  rim.position.set(-4, 3, -5);
  scene.add(rim);

  // Studio floor that fades into the background (an infinite white-grey cyclorama look)
  const floorTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d');
    const r = g.createRadialGradient(256, 256, 0, 256, 256, 256);
    r.addColorStop(0, '#f4f6f8');
    r.addColorStop(0.7, '#eceff3');
    r.addColorStop(1, '#e8ebef');
    g.fillStyle = r;
    g.fillRect(0, 0, 512, 512);
    return canvasTexture(c);
  })();
  const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 64), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Road mode: an outdoor sky (CC0 HDRI) and a city street that moves past.
  const road = createRoad();
  road.group.visible = false;
  scene.add(road.group);
  const studioEnv = { background: scene.background };
  let skyEnv = null;
  let skyLoading = null;
  let where = 'studio';
  let driving = true;
  const SPEED = 8; // m/s, about 29 km/h
  const clock = new THREE.Clock();

  const m = materials();
  const fabric = fabricNormal();
  const shirt = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, normalMap: fabric, normalScale: new THREE.Vector2(0.35, 0.35) });
  const flex = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.45 });
  const builtIn = {
    rider: (() => {
      const g = new THREE.Group();
      g.add(buildBike(m), buildRider(m, shirt));
      return g;
    })(),
    vehicle: buildAuto(m, flex),
  };
  const builtInFlex = builtIn.vehicle.getObjectByName('flex');
  const stage = { rider: new THREE.Group(), vehicle: new THREE.Group() };
  stage.rider.add(builtIn.rider);
  stage.vehicle.add(builtIn.vehicle);
  scene.add(stage.rider, stage.vehicle);

  // Real models: rider = the person, bike = the motorbike they sit on, vehicle = the auto.
  const real = { rider: null, bike: null, vehicle: null }; // { source, placement, credit }
  const shown = { rider: null, bike: null, vehicle: null }; // Holder groups currently in the scene
  const extras = { rider: new THREE.Group(), vehicle: new THREE.Group() }; // Decals / mounted flexes
  stage.rider.add(extras.rider);
  stage.vehicle.add(extras.vehicle);
  let brand = null;
  let mode = 'rider';
  // Settings apply to the built-in models too (which prints / flexes are shown).
  const settings = { rider: {}, bike: {}, vehicle: {} };
  const placementOf = (kind) => ({ ...DEFAULT_PLACEMENT[kind], ...settings[kind] });

  const disposeTree = (root) =>
    root.traverse((o) => {
      if (o.geometry && o.userData.ownGeometry !== false) o.geometry.dispose();
    });
  const clearExtras = (kind) => {
    extras[kind].traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material !== flex) [].concat(o.material).forEach((x) => { if (x.map) x.map.dispose(); x.dispose(); });
    });
    extras[kind].clear();
  };

  // The person, as a posable actor on each stage (on the bike; driving the auto).
  const actors = { rider: null, vehicle: null };
  let actT = 0; // 0 = riding, ACT_END = got off
  let actDir = 0; // +1 getting off, -1 getting on
  const dropActor = (stageName) => {
    const a = actors[stageName];
    if (!a) return;
    clearPrints(a);
    stage[stageName].remove(a.holder);
    actors[stageName] = null;
  };
  const clearPrints = (a) => {
    for (const d of a.prints) {
      if (d.parent) d.parent.remove(d);
      d.geometry.dispose();
      if (d.material.map) d.material.map.dispose();
      d.material.dispose();
    }
    a.prints = [];
  };
  function placeActor(stageName, vehicle, keysOf) {
    dropActor(stageName);
    if (!real.rider) return;
    const p = placementOf('rider');
    const a = createActor(real.rider.source, p);
    stage[stageName].add(a.holder);
    stage[stageName].updateMatrixWorld(true);
    if (a.rest && vehicle) {
      a.keys = keysOf(a, vehicle, p);
      applyFrame(a, frameAt(a.keys, actT));
    } else if (a.rest) {
      // Standing on its own, arms down
      const hips = wpos(a.bones.Hips);
      const L = a.leftSign;
      applyFrame(a, { hips, lean: 0, aL: V(L * 0.12, a.footY, hips.z), aR: V(-L * 0.12, a.footY, hips.z), hL: handDown(hips, L), hR: handDown(hips, -L) });
    }
    actors[stageName] = a;
  }

  /** Rebuild the rider stage: the bike, and the person on it (or standing). */
  function composeRider() {
    if (shown.bike) {
      stage.rider.remove(shown.bike);
      shown.bike = null;
    }
    if (real.bike) {
      shown.bike = normalise(real.bike.source, 'bike', placementOf('bike'));
      stage.rider.add(shown.bike);
    }
    placeActor('rider', shown.bike, bikeKeys);
    builtIn.rider.visible = !real.rider;
  }

  function composeVehicle() {
    if (shown.vehicle) {
      stage.vehicle.remove(shown.vehicle);
      shown.vehicle = null;
    }
    if (real.vehicle) {
      shown.vehicle = normalise(real.vehicle.source, 'vehicle', placementOf('vehicle'));
      stage.vehicle.add(shown.vehicle);
      placeActor('vehicle', shown.vehicle, (a, v) => autoKeys(a, v));
    } else dropActor('vehicle');
    builtIn.vehicle.visible = !real.vehicle;
  }

  /** Other traffic on the road: copies of our own auto and bike. */
  function updateTraffic() {
    const makers = {};
    // Each copy gets its own seated driver (a copy of the person), posed once.
    const withDriver = (vehicle, keysOf) => {
      const group = new THREE.Group();
      group.add(vehicle);
      if (real.rider) {
        const p = placementOf('rider');
        const a = createActor(real.rider.source, p);
        group.add(a.holder);
        group.updateMatrixWorld(true);
        if (a.rest) applyFrame(a, frameAt(keysOf(a, vehicle, p), 0));
      }
      return group;
    };
    if (real.vehicle) {
      makers.auto = () => withDriver(normalise(real.vehicle.source.clone(true), 'vehicle', { ...DEFAULT_PLACEMENT.vehicle, facing: placementOf('vehicle').facing, rotate_y: placementOf('vehicle').rotate_y }), (a, v) => autoKeys(a, v));
    }
    if (real.bike) {
      makers.bike = () => withDriver(normalise(real.bike.source.clone(true), 'bike', { ...DEFAULT_PLACEMENT.bike, facing: placementOf('bike').facing, rotate_y: placementOf('bike').rotate_y }), bikeKeys);
    }
    road.setTraffic(makers);
  }

  /** Print the brand on an actor's top: projected onto a frozen copy, then fixed to the chest bone so the
   *  prints move with the body when he gets off. */
  async function printActor(a) {
    if (!a) return;
    clearPrints(a);
    if (!brand) return;
    const p = placementOf('rider');
    for (const top of meshesOf(a.person, isTop)) {
      for (const mt of [].concat(top.material)) {
        if (!mt || !mt.color) continue;
        if (!mt.userData.originalColor) mt.userData.originalColor = mt.color.clone();
        if (p.tint_top) mt.color.set(brand.shirtColor);
        else mt.color.copy(mt.userData.originalColor);
      }
    }
    a.holder.updateMatrixWorld(true);
    const copy = cloneSkinned(a.person);
    a.person.parent.add(copy);
    copy.position.copy(a.person.position);
    copy.quaternion.copy(a.person.quaternion);
    copy.scale.copy(a.person.scale);
    bake(copy);
    let tops = meshesOf(copy, isTop);
    if (!tops.length) tops = meshesOf(copy);
    const bones = bonesOf(copy);
    const spine = bones.Spine2 || bones.Spine1 || bones.Spine;
    const box = new THREE.Box3().setFromObject(copy);
    const size = box.getSize(new THREE.Vector3());
    const chest = spine ? wpos(spine) : V(0, size.y * p.chest_height, 0);
    const backY = bones.Spine2 ? (wpos(bones.Spine1 || bones.Spine2).y + wpos(bones.Spine2).y) / 2 + 0.03 : box.min.y + size.y * p.back_height;
    const scale = spine ? 1.74 : size.y;
    const made = [];
    if (p.back_logo) {
      const tex = await printTexture(brand, true);
      const h = hit(tops, V(chest.x, backY, chest.z - 0.7), V(0, 0, 1));
      if (h) made.push(decal(h, tex, scale * p.back_size));
      else tex.dispose();
    }
    for (const [on, sign] of [[p.chest_left, a.leftSign || 1], [p.chest_right, -(a.leftSign || 1)]]) {
      if (!on) continue;
      const tex = await printTexture(brand, false);
      let h = null;
      for (const [dx, dy] of [[0, 0.04], [0, 0.07], [0.015, 0.02], [-0.015, 0.06], [0, 0]]) {
        h = hit(tops, V(chest.x + sign * (scale * p.chest_side + dx), chest.y + dy, chest.z + 0.7), V(0, 0, -1));
        if (h && h.normal.z > 0.3) break;
        h = null;
      }
      if (h) made.push(decal(h, tex, scale * p.chest_size));
      else tex.dispose();
    }
    copy.parent.remove(copy);
    copy.traverse((o) => o.isMesh && o.geometry && o.geometry.dispose());
    const anchor = a.bones.Spine2 || a.bones.Spine1 || a.bones.Spine || a.person;
    a.person.updateMatrixWorld(true);
    for (const d of made) {
      d.updateMatrixWorld(true);
      anchor.attach(d);
      d.frustumCulled = false;
      a.prints.push(d);
    }
  }
  const printRider = () => printActor(actors.rider);

  async function printVehicle() {
    clearExtras('vehicle');
    await printActor(actors.vehicle);
    if (!brand) return;
    const p = placementOf('vehicle');
    const holder = real.vehicle ? shown.vehicle : builtIn.vehicle;
    if (!holder) return;
    if (builtInFlex) builtInFlex.visible = !real.vehicle && p.flex_back;
    const box = new THREE.Box3().setFromObject(holder);
    const size = box.getSize(new THREE.Vector3());
    const meshes = meshesOf(holder, (o) => o !== builtInFlex);
    const panel = (width, height, material) => {
      const group = new THREE.Group();
      const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, height + 0.03, 0.015), mat('#1a1a1a', 0.6, 0.3));
      frame.position.z = -0.009;
      frame.castShadow = frame.receiveShadow = true;
      const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
      face.receiveShadow = true;
      group.add(frame, face);
      return group;
    };
    // Back flex (the built-in auto has its own)
    if (real.vehicle && p.flex_back) {
      const width = size.x * p.flex_width;
      const height = width / p.flex_aspect;
      const y = size.y * p.flex_height;
      let rear = Infinity;
      for (const fx of [-0.45, 0, 0.45]) {
        for (const fy of [-0.4, 0, 0.4]) {
          const h = hit(meshes, new THREE.Vector3(fx * width, y + fy * height, box.min.z - 2), new THREE.Vector3(0, 0, 1));
          if (h) rear = Math.min(rear, h.point.z);
        }
      }
      const g = panel(width, height, flex);
      g.position.set(0, y, (Number.isFinite(rear) ? rear : box.min.z) - 0.012 - p.flex_inset * size.z * 0.2);
      g.rotation.y = Math.PI;
      extras.vehicle.add(g);
    }
    // Side flexes on the rear part of the canopy, left and right, mounted on the outermost surface.
    const length = size.z * p.side_length;
    const height = size.y * p.side_height;
    if ((p.flex_left || p.flex_right) && length > 0.05 && height > 0.05) {
      const tex = await flexTexture(brand, height / length);
      const sideMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 });
      const z = box.min.z + size.z * p.side_z;
      const y = size.y * p.side_y;
      for (const [on, sign] of [[p.flex_left, 1], [p.flex_right, -1]]) {
        if (!on) continue;
        let outer = -Infinity;
        for (const fz of [-0.45, 0, 0.45]) {
          for (const fy of [-0.4, 0, 0.4]) {
            const h = hit(meshes, new THREE.Vector3(sign * (box.max.x + 2), y + fy * height, z + fz * length), new THREE.Vector3(-sign, 0, 0));
            if (h) outer = Math.max(outer, sign * h.point.x);
          }
        }
        const x = sign * ((Number.isFinite(outer) ? outer : box.max.x * 0.98) + 0.012);
        const g = panel(length, height, sideMat);
        g.position.set(x, y, z);
        g.rotation.y = sign * Math.PI / 2;
        extras.vehicle.add(g);
      }
    }
  }

  function showStage() {
    stage.rider.visible = mode === 'rider';
    stage.vehicle.visible = mode === 'vehicle';
  }
  const frameView = (view = 'back') => {
    const box = new THREE.Box3().setFromObject(stage[mode]);
    const size = box.getSize(new THREE.Vector3());
    const target = box.getCenter(new THREE.Vector3());
    target.y = box.min.y + size.y * 0.55;
    const dist = Math.max(size.y, size.x, size.z) * (mode === 'rider' ? 1.9 : 1.75) + 0.6;
    const angle = { back: Math.PI + 0.45, front: 0.45, side: Math.PI / 2 }[view];
    controls.target.copy(target);
    camera.position.set(target.x + Math.sin(angle) * dist, target.y + size.y * 0.25, target.z + Math.cos(angle) * dist);
    controls.update();
  };
  showStage();
  frameView();

  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  // Wheels that turn while driving: named wheel nodes of the real models, or the built-in wheels.
  const wheelsOf = (root) => {
    const list = [];
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!/^(wheel|rin|rueda|llanta|tyre|tire)/i.test(o.name)) return;
      if (list.some((w) => { let p = o.parent; while (p) { if (p === w.obj) return true; p = p.parent; } return false; })) return;
      const size = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
      if (size.y < 0.1) return;
      const local = o.userData.axle === 'z' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      const axis = local.clone().transformDirection(o.matrixWorld);
      list.push({ obj: o, local, radius: size.y / 2, sign: axis.x >= 0 ? 1 : -1 });
    });
    return list;
  };
  const spinners = () => wheelsOf(stage[mode]).filter((w) => w.obj.visible !== false);
  let spinCache = null;

  let raf = 0;
  const tick = () => {
    const dt = Math.min(clock.getDelta(), 0.05);
    // Getting off / on: play the key poses forward or backward.
    if (actDir) {
      actT = THREE.MathUtils.clamp(actT + actDir * dt, 0, ACT_END);
      for (const a of Object.values(actors)) if (a && a.keys) applyFrame(a, frameAt(a.keys, actT));
      if (actT === 0 || actT === ACT_END) actDir = 0;
    }
    // The vehicle slows to a stop before he gets off, and pulls away after he gets back on.
    const pace = 1 - smooth(THREE.MathUtils.clamp(actT / STOP_AT, 0, 1));
    if (where === 'road' && driving) {
      const metres = SPEED * pace * dt;
      road.advance(metres, dt);
      if (!spinCache) spinCache = spinners();
      for (const w of spinCache) w.obj.rotateOnAxis(w.local, (w.sign * metres) / w.radius);
      // Engine and road vibration
      const t = clock.elapsedTime;
      stage[mode].position.y = (Math.sin(t * 37) * 0.0025 + Math.sin(t * 11) * 0.002) * (0.35 + 0.65 * pace);
      stage[mode].rotation.z = Math.sin(t * 3.1) * 0.006 * pace;
    } else {
      stage[mode].position.y = 0;
      stage[mode].rotation.z = 0;
    }
    controls.update();
    if (where === 'road') road.clearAround(camera);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  tick();

  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath(`${assetBase}studio/draco/`);
  loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);

  const stageOf = (kind) => (kind === 'vehicle' ? 'vehicle' : 'rider');
  async function refresh(kind) {
    spinCache = null;
    if (kind === 'rider') {
      composeRider();
      composeVehicle();
      await Promise.all([printRider(), printVehicle()]);
      updateTraffic();
      return;
    }
    if (stageOf(kind) === 'rider') {
      composeRider();
      await printRider();
    } else {
      composeVehicle();
      await printVehicle();
    }
    updateTraffic();
  }

  let version = 0;
  if (import.meta.env.DEV) window.__studioDebug = { actors, shown, stage, wpos, meshesOf, hit, act: () => [actT, actDir], setAct: (v) => { actT = v; actDir = 0; for (const a of Object.values(actors)) if (a && a.keys) applyFrame(a, frameAt(a.keys, actT)); } };
  return {
    setMode(next) {
      mode = next;
      spinCache = null;
      showStage();
      frameView();
    },
    setView: frameView,
    /** 'studio' (clean backdrop) or 'road' (driving through a city street). */
    async setEnvironment(next) {
      where = next;
      const onRoad = next === 'road';
      road.group.visible = onRoad;
      floor.visible = !onRoad;
      if (onRoad) {
        if (!skyEnv) {
          skyLoading = skyLoading || new RGBELoader().loadAsync(`${assetBase}studio/sky_2k.hdr`).then((hdr) => {
            hdr.mapping = THREE.EquirectangularReflectionMapping;
            skyEnv = { background: hdr, environment: pmrem.fromEquirectangular(hdr).texture };
            return skyEnv;
          });
          await skyLoading;
        }
        if (where !== 'road') return;
        studioEnv.environment = studioEnv.environment || scene.environment;
        scene.background = skyEnv.background;
        scene.environment = skyEnv.environment;
        scene.backgroundIntensity = 1;
        scene.fog = new THREE.Fog('#d6d2c6', 40, 140);
        key.intensity = 2.4;
        key.position.set(6, 9, 3);
      } else {
        scene.background = studioEnv.background;
        if (studioEnv.environment) scene.environment = studioEnv.environment;
        scene.fog = null;
        key.intensity = 1.6;
        key.position.set(3, 6, 4);
      }
    },
    setDriving(on) {
      driving = on;
    },
    /** The man gets off the bike / auto (true) or back on (false). Returns false if there's no rigged person. */
    getOff(off) {
      if (!Object.values(actors).some((a) => a && a.keys)) return false;
      actDir = off ? 1 : -1;
      return true;
    },
    canGetOff: () => Object.values(actors).some((a) => a && a.keys),
    zoom(direction) {
      const offset = camera.position.clone().sub(controls.target);
      const len = THREE.MathUtils.clamp(offset.length() * (direction > 0 ? 0.8 : 1.25), controls.minDistance, controls.maxDistance);
      camera.position.copy(controls.target).add(offset.setLength(len));
      controls.update();
    },
    setAutoRotate(on) {
      controls.autoRotate = on;
    },
    /** Use a real model (an ArrayBuffer of a .glb), or null to go back to the built-in one.
     *  kind: 'rider' (the person), 'bike' or 'vehicle'. */
    async loadModel(kind, buffer, placement = {}) {
      if (real[kind]) {
        disposeTree(real[kind].source);
        real[kind] = null;
      }
      if (buffer) {
        const gltf = await loader.parseAsync(buffer, '');
        const info = (gltf.asset && gltf.asset.extras) || {};
        let named = false;
        gltf.scene.traverse((o) => {
          if (/^(wheel|rin|rueda|llanta|tyre|tire)/i.test(o.name)) named = true;
        });
        if (kind === 'bike' && !named) groupWheels(gltf.scene);
        settings[kind] = { ...placement };
        real[kind] = {
          source: gltf.scene,
          credit: info.author ? { title: info.title, author: info.author, license: info.license, source: info.source, modified: !!info.modified } : null,
        };
      }
      await refresh(kind);
      if (mode === stageOf(kind)) frameView();
    },
    /** New placement (sliders / pose): rebuild that stage without reloading the file. */
    async setPlacement(kind, placement) {
      settings[kind] = { ...placement };
      await refresh(kind);
    },
    hasModel: (kind) => !!real[kind],
    /** Attribution stored in the model file (e.g. CC BY models must credit their author). */
    credit: (kind) => (real[kind] ? real[kind].credit : null),
    /** Paint the brand onto the built-in T-shirt and flex, and re-print it on real models. */
    async setBrand(next) {
      const mine = (version += 1);
      brand = next;
      const [shirtTex, flexTex] = await Promise.all([shirtTexture(next), flexTexture(next)]);
      if (mine !== version) {
        shirtTex.dispose();
        flexTex.dispose();
        return;
      }
      for (const [material, tex] of [[shirt, shirtTex], [flex, flexTex]]) {
        if (material.map) material.map.dispose();
        material.map = tex;
        material.needsUpdate = true;
      }
      await Promise.all([printRider(), printVehicle()]);
    },
    snapshot() {
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/png');
    },
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      controls.dispose();
      draco.dispose();
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) [].concat(o.material).forEach((x) => { if (x.map) x.map.dispose(); x.dispose(); });
      });
      fabric.dispose();
      road.setTraffic({});
      road.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
