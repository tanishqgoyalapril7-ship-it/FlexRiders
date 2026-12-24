/** A Gurugram street for the Brand Studio. The rider / auto stay at the origin and the city moves past:
 *  a divided road (our carriageway, a planted median under the metro viaduct, the opposite carriageway),
 *  black-and-yellow kerbs, footpaths, blue sector signboards in Hindi and English, Cyber City glass towers,
 *  housing blocks, trees, street lights and other traffic. Traffic keeps left: we drive +Z in the left lane.
 *  Everything is made in code (no downloaded scenery). */
import * as THREE from 'three';

const LANE_W = 8; // one carriageway, 2 lanes
const OURS_X = -2.2; // centre of our carriageway; the vehicle (x = 0) is in its left lane
const LEFT_EDGE = OURS_X + LANE_W / 2; // kerb on our left (footpath side)
const MEDIAN_W = 1.6;
const MEDIAN_X = OURS_X - LANE_W / 2 - MEDIAN_W / 2;
const OTHER_X = MEDIAN_X - MEDIAN_W / 2 - LANE_W / 2;
const RIGHT_EDGE = OTHER_X - LANE_W / 2;
const SPAN = 160; // length of road drawn
const WRAP = 75; // moving things wrap between -WRAP and +WRAP

const SIGNS = [
  [['सेक्टर 49', 'Sector 49'], ['वाटिका सिटी', 'Vatika City']],
  [['गोल्फ कोर्स रोड', 'Golf Course Road'], ['सेक्टर 56', 'Sector 56']],
  [['साइबर सिटी', 'Cyber City'], ['सुशांत लोक', 'Sushant Lok']],
  [['सोहना रोड', 'Sohna Road'], ['सेक्टर 57', 'Sector 57']],
];

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function speckle(g, w, h, base, spread, count, size = 2) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < count; i += 1) {
    const v = Math.floor(Math.random() * spread);
    g.fillStyle = `rgba(${v},${v},${v},${0.15 + Math.random() * 0.3})`;
    g.fillRect(Math.random() * w, Math.random() * h, size * Math.random() + 0.5, size * Math.random() + 0.5);
  }
}

const asphalt = () =>
  canvasTex(1024, 1536, (g, w, h) => {
    speckle(g, w, h, '#4a4b4e', 160, 60000, 2.5);
    g.fillStyle = 'rgba(25,25,27,0.2)';
    for (const u of [0.14, 0.34, 0.64, 0.84]) g.fillRect(u * w - 30, 0, 60, h);
    for (let i = 0; i < 6; i += 1) {
      g.fillStyle = `rgba(35,35,37,${0.15 + Math.random() * 0.2})`;
      g.fillRect(Math.random() * w, Math.random() * h, 60 + Math.random() * 180, 40 + Math.random() * 140);
    }
    // Dust drifts along the kerbs, like every Gurugram road
    const dust = g.createLinearGradient(0, 0, w * 0.12, 0);
    dust.addColorStop(0, 'rgba(176,160,128,0.55)');
    dust.addColorStop(1, 'rgba(176,160,128,0)');
    g.fillStyle = dust;
    g.fillRect(0, 0, w * 0.12, h);
    g.fillStyle = 'rgba(240,240,232,0.9)';
    g.fillRect(w * 0.025, 0, 12, h);
    g.fillRect(w * 0.975 - 12, 0, 12, h);
    const dash = h / 4;
    for (let k = 0; k < 2; k += 1) g.fillRect(w * 0.5 - 8, k * 2 * dash + dash * 0.5, 16, dash);
  });

const kerbTex = () =>
  canvasTex(512, 64, (g, w, h) => {
    for (let i = 0; i < 4; i += 1) {
      g.fillStyle = i % 2 ? '#f0c22e' : '#1b1b1b';
      g.fillRect((i * w) / 4, 0, w / 4, h);
    }
    for (let i = 0; i < 1500; i += 1) {
      g.fillStyle = `rgba(90,80,60,${Math.random() * 0.2})`;
      g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
  });

const pavement = () =>
  canvasTex(512, 512, (g, w, h) => {
    speckle(g, w, h, '#b3a99a', 120, 12000, 2);
    g.strokeStyle = 'rgba(80,70,60,0.35)';
    g.lineWidth = 3;
    for (let i = 0; i <= 4; i += 1) {
      g.beginPath();
      g.moveTo(0, (i * h) / 4);
      g.lineTo(w, (i * h) / 4);
      g.stroke();
      g.beginPath();
      g.moveTo((i * w) / 4, 0);
      g.lineTo((i * w) / 4, h);
      g.stroke();
    }
  });

const dirt = () =>
  canvasTex(512, 512, (g, w, h) => {
    speckle(g, w, h, '#b09e7a', 110, 15000, 3);
    for (let i = 0; i < 40; i += 1) {
      g.fillStyle = `rgba(90,115,55,${0.2 + Math.random() * 0.3})`;
      g.beginPath();
      g.arc(Math.random() * w, Math.random() * h, 6 + Math.random() * 18, 0, Math.PI * 2);
      g.fill();
    }
  });

const concrete = () =>
  canvasTex(256, 256, (g, w, h) => {
    speckle(g, w, h, '#b9b6af', 140, 6000, 2);
    g.fillStyle = 'rgba(70,65,60,0.12)';
    for (let i = 0; i < 6; i += 1) g.fillRect(Math.random() * w, 0, 2 + Math.random() * 6, h);
  });

const housing = (tone) =>
  canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = tone;
    g.fillRect(0, 0, w, h);
    for (let y = 16; y < h - 16; y += 36) {
      for (let x = 14; x < w - 14; x += 40) {
        g.fillStyle = Math.random() < 0.12 ? 'rgba(255,236,190,0.7)' : 'rgba(45,58,70,0.75)';
        g.fillRect(x, y, 24, 20);
        g.fillStyle = 'rgba(0,0,0,0.15)';
        g.fillRect(x - 2, y + 20, 28, 3); // balcony ledge
      }
    }
  });

const glass = (tint) =>
  canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = tint;
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) {
      for (let x = 0; x < w; x += 32) {
        const v = Math.random() * 30 - 15;
        g.fillStyle = `rgba(${150 + v},${190 + v},${210 + v},${0.18 + Math.random() * 0.15})`;
        g.fillRect(x + 2, y + 2, 28, 28);
      }
    }
    g.strokeStyle = 'rgba(30,40,50,0.6)';
    g.lineWidth = 2;
    for (let y = 0; y <= h; y += 32) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
    }
    for (let x = 0; x <= w; x += 32) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
    }
  });

/** Blue road direction board (NHAI / Gurugram style): Hindi above English, an arrow on the right. */
const signTex = (rows) =>
  canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#1b4f9c';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 12;
    g.strokeRect(18, 18, w - 36, h - 36);
    g.fillStyle = '#ffffff';
    g.textBaseline = 'middle';
    rows.forEach(([hi, en], i) => {
      const y0 = 60 + i * 210;
      g.font = '600 78px "Noto Sans Devanagari", "Kohinoor Devanagari", "Devanagari Sangam MN", sans-serif';
      g.fillText(hi, 60, y0 + 30);
      g.font = '600 74px Inter, Arial, sans-serif';
      g.fillText(en, 60, y0 + 115);
      // Arrow
      const ax = w - 110;
      const ay = y0 + 75;
      g.beginPath();
      g.moveTo(ax, ay - 60);
      g.lineTo(ax + 40, ay - 15);
      g.lineTo(ax + 14, ay - 15);
      g.lineTo(ax + 14, ay + 60);
      g.lineTo(ax - 14, ay + 60);
      g.lineTo(ax - 14, ay - 15);
      g.lineTo(ax - 40, ay - 15);
      g.closePath();
      g.fill();
    });
  });

function tree(leaves, bark) {
  const t = new THREE.Group();
  const h = 2.6 + Math.random() * 2.2;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, h, 8), bark);
  trunk.position.y = h / 2;
  t.add(trunk);
  const crown = 1.4 + Math.random() * 1.0;
  for (let i = 0; i < 9; i += 1) {
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(crown * (0.45 + Math.random() * 0.3), 3), leaves);
    const pos = ball.geometry.attributes.position;
    for (let k = 0; k < pos.count; k += 1) {
      const s = 1 + (Math.random() - 0.5) * 0.18;
      pos.setXYZ(k, pos.getX(k) * s, pos.getY(k) * s, pos.getZ(k) * s);
    }
    ball.geometry.computeVertexNormals();
    ball.position.set((Math.random() - 0.5) * crown, h + (Math.random() - 0.2) * crown * 0.8, (Math.random() - 0.5) * crown);
    t.add(ball);
  }
  t.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  return t;
}

function streetLight(metal) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 7, 10), metal);
  pole.position.y = 3.5;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.08), metal);
  arm.position.set(-0.8, 6.9, 0);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.25), new THREE.MeshStandardMaterial({ color: '#dfe6ea', emissive: '#fff4d6', emissiveIntensity: 0.2 }));
  lamp.position.set(-1.5, 6.82, 0);
  g.add(pole, arm, lamp);
  g.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  return g;
}

function signboard(rows, metal) {
  const g = new THREE.Group();
  const board = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.6), new THREE.MeshStandardMaterial({ map: signTex(rows), roughness: 0.5 }));
  board.position.set(-1.0, 3.9, 0);
  board.rotation.y = Math.PI; // Faces traffic coming from behind (-Z)
  const back = new THREE.Mesh(new THREE.BoxGeometry(3.25, 1.65, 0.05), metal);
  back.position.set(-1.0, 3.9, 0.03);
  g.add(board, back);
  for (const x of [-2.2, 0.2]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.7, 8), metal);
    post.position.set(x, 2.35, 0.06);
    g.add(post);
  }
  g.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  return g;
}

function bush(mat) {
  const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35 + Math.random() * 0.2, 2), mat);
  b.scale.y = 0.7;
  b.castShadow = true;
  return b;
}

export function createRoad() {
  const group = new THREE.Group();
  const scrolling = []; // [texture, metres per tile]
  const props = [];
  const add = (o) => {
    group.add(o);
    return o;
  };
  const strip = (width, x, y, map, rough, perTile) => {
    map.repeat.set(1, SPAN / perTile);
    scrolling.push([map, perTile]);
    const m = add(new THREE.Mesh(new THREE.PlaneGeometry(width, SPAN), new THREE.MeshStandardMaterial({ map, roughness: rough })));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, 0);
    m.receiveShadow = true;
    return m;
  };
  const slab = (width, height, x, map, perTile) => {
    map.repeat.set(1, SPAN / perTile);
    scrolling.push([map, perTile]);
    const m = add(new THREE.Mesh(new THREE.BoxGeometry(width, height, SPAN), new THREE.MeshStandardMaterial({ map, roughness: 0.9 })));
    m.position.set(x, height / 2, 0);
    m.castShadow = m.receiveShadow = true;
    return m;
  };

  // Carriageways
  strip(LANE_W, OURS_X, 0.002, asphalt(), 0.92, 12);
  const other = strip(LANE_W, OTHER_X, 0.002, asphalt(), 0.92, 12);
  other.rotation.z = Math.PI;
  // Kerbs (black & yellow), footpaths, median, land
  // Kerbs: a concrete block, and the painted face (black & yellow) towards the road.
  const kerbTop = new THREE.MeshStandardMaterial({ color: '#8f8a80', roughness: 0.9 });
  for (const [x, facing] of [[LEFT_EDGE + 0.11, -1], [RIGHT_EDGE - 0.11, 1], [MEDIAN_X + MEDIAN_W / 2 - 0.11, 1], [MEDIAN_X - MEDIAN_W / 2 + 0.11, -1]]) {
    const block = add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, SPAN), kerbTop));
    block.position.set(x, 0.09, 0);
    block.castShadow = block.receiveShadow = true;
    const map = kerbTex();
    map.repeat.set(SPAN / 2, 1);
    // Faces +X: u runs towards -Z; faces -X: u runs towards +Z (scroll direction differs).
    scrolling.push([map, 2, facing > 0 ? -1 : 1]);
    const face = add(new THREE.Mesh(new THREE.PlaneGeometry(SPAN, 0.18), new THREE.MeshStandardMaterial({ map, roughness: 0.8 })));
    face.rotation.y = facing > 0 ? Math.PI / 2 : -Math.PI / 2;
    face.position.set(x + facing * 0.112, 0.09, 0);
    face.receiveShadow = true;
  }
  slab(MEDIAN_W - 0.44, 0.2, MEDIAN_X, dirt(), 6);
  slab(3, 0.15, LEFT_EDGE + 0.22 + 1.5, pavement(), 3);
  slab(3, 0.15, RIGHT_EDGE - 0.22 - 1.5, pavement(), 3);
  strip(40, LEFT_EDGE + 3.2 + 20, 0, dirt(), 1, 6);
  strip(40, RIGHT_EDGE - 3.2 - 20, 0, dirt(), 1, 6);

  // Metro viaduct over the median: a continuous deck, pillars every 30 m.
  const conc = concrete();
  conc.repeat.set(1, SPAN / 4);
  scrolling.push([conc, 4]);
  const concMat = new THREE.MeshStandardMaterial({ map: conc, roughness: 0.9 });
  const deck = add(new THREE.Mesh(new THREE.BoxGeometry(8.5, 1.4, SPAN), concMat));
  deck.position.set(MEDIAN_X, 10.2, 0);
  deck.castShadow = deck.receiveShadow = true;
  const parapet = add(new THREE.Mesh(new THREE.BoxGeometry(8.7, 0.9, SPAN), concMat));
  parapet.position.set(MEDIAN_X, 11.3, 0);
  parapet.castShadow = true;
  const pillarMat = new THREE.MeshStandardMaterial({ color: '#c3c0b8', roughness: 0.85 });
  for (let z = -WRAP; z < WRAP; z += 30) {
    const p = new THREE.Group();
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 9.5, 24), pillarMat);
    column.position.y = 4.75;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(6, 1.0, 2.2), pillarMat);
    cap.position.y = 9.4;
    p.add(column, cap);
    p.traverse((o) => {
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    p.position.set(MEDIAN_X, 0, z);
    props.push(p);
  }

  // Median plants, trees, street lights, signboards
  const leaves = ['#3d6327', '#4d7330', '#56692d'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }));
  const bark = new THREE.MeshStandardMaterial({ color: '#5a4632', roughness: 1 });
  const metal = new THREE.MeshStandardMaterial({ color: '#7d8388', roughness: 0.5, metalness: 0.7 });
  for (let z = -WRAP; z < WRAP; z += 1.4 + Math.random()) {
    const b = bush(leaves[Math.floor(Math.random() * 3)]);
    b.position.set(MEDIAN_X + (Math.random() - 0.5) * 0.6, 0.35, z);
    props.push(b);
  }
  for (const [walkX, side] of [[LEFT_EDGE + 1.7, 1], [RIGHT_EDGE - 1.7, -1]]) {
    for (let z = -WRAP; z < WRAP; z += 11 + Math.random() * 4) {
      const t = tree(leaves[Math.floor(Math.random() * 3)], bark);
      t.position.set(walkX + side * (0.6 + Math.random() * 0.6), 0.15, z);
      props.push(t);
    }
    for (let z = -WRAP + 6; z < WRAP; z += 26) {
      const l = streetLight(metal);
      l.position.set(side > 0 ? LEFT_EDGE + 0.5 : RIGHT_EDGE - 0.5, 0.15, z);
      l.rotation.y = side > 0 ? 0 : Math.PI;
      props.push(l);
    }
  }
  SIGNS.forEach((rows, i) => {
    const s = signboard(rows, metal);
    s.position.set(LEFT_EDGE + 1.2, 0.15, -WRAP + 15 + i * 38);
    props.push(s);
  });

  // Skyline: Cyber City glass towers mixed with housing blocks, both sides
  const tones = ['#cfc6b5', '#bfc4c9', '#ddd3c2', '#c7b39b'];
  const tints = ['#3b5f73', '#2f5260', '#4a6a7c', '#5b7486'];
  for (const [x0, side] of [[LEFT_EDGE + 16, 1], [RIGHT_EDGE - 16, -1]]) {
    for (let z = -WRAP; z < WRAP; z += 20 + Math.random() * 10) {
      const isGlass = Math.random() < 0.5;
      const h = isGlass ? 30 + Math.random() * 45 : 12 + Math.random() * 25;
      const tex = isGlass ? glass(tints[Math.floor(Math.random() * 4)]) : housing(tones[Math.floor(Math.random() * 4)]);
      tex.repeat.set(2, Math.max(1, Math.round(h / 8)));
      const mat = isGlass
        ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.12, metalness: 0.55 })
        : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
      const b = new THREE.Mesh(new THREE.BoxGeometry(12 + Math.random() * 10, h, 14 + Math.random() * 8), mat);
      b.position.set(x0 + side * Math.random() * 14, h / 2, z);
      props.push(b);
    }
  }
  props.forEach((p) => group.add(p));

  // Other traffic: copies of our own auto / bike models, set by setTraffic().
  const traffic = [];
  const trafficGroup = add(new THREE.Group());

  return {
    group,
    LEFT_EDGE,
    /** makers: { auto: () => Object3D, bike: () => Object3D } (either may be missing). */
    setTraffic(makers) {
      for (const t of traffic) {
        trafficGroup.remove(t.obj);
      }
      traffic.length = 0;
      const lanes = [
        // [kind, x, z, own speed m/s (+Z = same way as us), facing back?]
        ['auto', OURS_X - 2, 18, 6.5, false],
        ['bike', OURS_X - 2.4, -22, 9.5, false],
        ['auto', OTHER_X + 2, 30, -8, true],
        ['bike', OTHER_X - 2, -5, -10, true],
        ['auto', OTHER_X - 2, -40, -7, true],
      ];
      for (const [kind, x, z, speed, back] of lanes) {
        if (!makers[kind]) continue;
        const obj = makers[kind]();
        obj.position.set(x, 0, z);
        if (back) obj.rotation.y = Math.PI;
        trafficGroup.add(obj);
        traffic.push({ obj, speed });
      }
    },
    /** Hide trees / poles right next to the camera so they never block the view. */
    clearAround(camera) {
      for (const p of props) {
        const dx = p.position.x - camera.position.x;
        const dz = p.position.z - camera.position.z;
        p.visible = dx * dx + dz * dz > 9;
      }
    },
    /** Our vehicle moved `metres` forward; other traffic also moves on its own during `dt` seconds. */
    advance(metres, dt = 0) {
      for (const [tex, tile, along] of scrolling) {
        if (along) tex.offset.x = (tex.offset.x + along * metres / tile) % 1;
        else tex.offset.y = (tex.offset.y - metres / tile) % 1;
      }
      for (const p of props) {
        p.position.z -= metres;
        if (p.position.z < -WRAP) p.position.z += WRAP * 2;
        if (p.position.z > WRAP) p.position.z -= WRAP * 2;
      }
      for (const t of traffic) {
        t.obj.position.z += t.speed * dt - metres;
        if (t.obj.position.z < -WRAP) t.obj.position.z += WRAP * 2;
        if (t.obj.position.z > WRAP) t.obj.position.z -= WRAP * 2;
      }
    },
    dispose() {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) [].concat(o.material).forEach((x) => { if (x.map) x.map.dispose(); x.dispose(); });
      });
    },
  };
}
