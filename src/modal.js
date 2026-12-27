// Project modal: a large centred square with a 3D phone showing the
// project's screenshots.
//
// - Opens from a poster click (hover.js onSelect -> main.js -> open()).
// - Own small WebGLRenderer on the modal canvas. Its loop runs only while the
//   modal is open or fading out, so the closed modal costs nothing.
// - Device: a procedural placeholder phone (rounded extruded body, glass
//   front, side buttons). cfg.deviceUrl swaps in a GLB: its mesh named
//   cfg.screenMesh gets the screen material (see loadDevice()).
// - Screen: one 2D canvas texture. Screenshots are pre-drawn to offscreen
//   canvases; the screen canvas composites the slide transition (persistent
//   stack order), then the fixed status bar, home indicator and island.
// - Temporary screenshots are generated from each project's poster art.
// - Tilt: the device turns toward the cursor, more the farther the cursor is
//   from the phone centre (smoothed); it eases back to neutral when the
//   cursor leaves the panel and during screenshot slides.

// - Layout: landscape keeps the phone centred with the project cards beside
//   it; portrait fits it between the title row and the cards. The panel size
//   is checked every frame, so a rotation can never leave the phone stretched.
// - Touch: swipe anywhere (or tap the left / right half) to change screens.

import * as THREE from 'three';
import { isStacked } from './responsive.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const pad2 = (n) => String(n).padStart(2, '0');
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

// ---------- Device ----------
function roundedRect(shape, w, h, r, seg = 28) {
  // True circular corners built from explicit points. The path starts in the
  // middle of the bottom edge and never revisits a point: absarc() junctions
  // left near-duplicate vertices (~1e-17 apart) that broke the extrude bevel
  // into a notch where the bottom-left corner met the start point.
  const hx = w / 2 - r, hy = h / 2 - r;
  const corners = [[hx, -hy, -Math.PI / 2], [hx, hy, 0], [-hx, hy, Math.PI / 2], [-hx, -hy, Math.PI]];
  shape.moveTo(0, -h / 2);
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      shape.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
  }
  return shape; // closes back to (0, -h/2) along the bottom edge
}

function createPlaceholderDevice(D, screenMaterial) {
  const group = new THREE.Group();
  const bevel = 0.012;
  const core = D.depth - bevel * 2;
  const shape = roundedRect(new THREE.Shape(), D.width - bevel * 2, D.height - bevel * 2, D.corner - bevel);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: core, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 8, curveSegments: 1, // corners are already explicit points (smoother edge highlights)
  });
  geo.translate(0, 0, -core / 2);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x030403, roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08 });
  // brushed titanium: fully metallic, a fine directional grain (anisotropy
  // along the sides), a thin glossy clearcoat for the subtle polish, and a
  // stronger environment response so the rounded edges catch reflections
  const frame = new THREE.MeshPhysicalMaterial({
    color: 0x858a87, metalness: 1, roughness: 0.32, anisotropy: 0.55,
    clearcoat: 0.45, clearcoatRoughness: 0.14, envMapIntensity: 1.3,
  });
  group.add(new THREE.Mesh(geo, [glass, frame])); // groups: 0 caps, 1 sides

  // side buttons (action + volume on the left, power on the right)
  const btn = (x, y, h) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.012, h, D.depth * 0.42), frame);
    m.position.set(x, y, 0);
    group.add(m);
  };
  const L = -D.width / 2 - 0.003, R = D.width / 2 + 0.003;
  btn(L, 0.46, 0.07); btn(L, 0.32, 0.13); btn(L, 0.15, 0.13); btn(R, 0.26, 0.2);

  // display: inset by the bezel, just above the glass
  const sw = D.width - D.bezel * 2, sh = D.height - D.bezel * 2;
  // the display geometry itself is a rounded rectangle, so screenshots and
  // slides can never show past the display corners (the canvas clips too)
  const sgeo = new THREE.ShapeGeometry(roundedRect(new THREE.Shape(), sw, sh, sw * D.screenCorner, 32));
  const pos = sgeo.attributes.position, uv = sgeo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / sw + 0.5, pos.getY(i) / sh + 0.5);
  const screen = new THREE.Mesh(sgeo, screenMaterial);
  screen.position.z = D.depth / 2 + 0.0008;
  group.add(screen);
  return group;
}

// Soft contact shadow for the device: a rounded rectangle blurred on a small
// canvas, on a plane behind and slightly below the phone (transparent canvas,
// so it darkens the blurred page underneath).
const SHADOW_Y = -0.06;
function createDeviceShadow(D) {
  const pw = D.width * 1.7, ph = D.height * 1.25; // plane size (world units)
  const W = 256, H = Math.round(W * ph / pw);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  // device footprint in canvas px (plane is larger, leaving room for the blur)
  const dw = W * (D.width / pw) * 0.92, dh = H * (D.height / ph) * 0.9;
  const rect = (k, r) => { x.beginPath(); x.roundRect((W - dw * k) / 2, (H - dh * k) / 2, dw * k, dh * k, r); x.fill(); };
  // alphaMap reads the green channel: white shape on an opaque black field
  x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#fff';
  x.filter = 'blur(26px)'; x.globalAlpha = 0.75; rect(1, W * 0.1); // wide soft falloff
  x.filter = 'blur(10px)'; x.globalAlpha = 0.6; rect(0.82, W * 0.08); // denser core
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: tex, transparent: true, depthWrite: false, opacity: 0 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), mat);
  m.position.set(0.04, SHADOW_Y, -0.35);
  m.renderOrder = -1;
  return m;
}

// Final device: a GLB whose display mesh is named cfg.screenMesh. Its UVs
// should cover the display 0..1; the screen canvas keeps the same aspect.
async function loadDevice(url, meshName, screenMaterial) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.traverse((o) => { if (o.isMesh && o.name === meshName) o.material = screenMaterial; });
  return gltf.scene;
}

// ---------- Temporary screenshots ----------
function averageColour(img) {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, 1, 1);
  const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
  return { r, g, b, css: `rgb(${r},${g},${b})`, light: 0.299 * r + 0.587 * g + 0.114 * b > 150 };
}

// draw img cropped to cover (x, y, w, h); zoom >= 1, fx/fy = focus 0..1
function cover(ctx, img, x, y, w, h, r = 0, zoom = 1, fx = 0.5, fy = 0.5) {
  const s = Math.max(w / img.width, h / img.height) * zoom;
  const iw = img.width * s, ih = img.height * s;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.clip();
  ctx.drawImage(img, x - (iw - w) * fx, y - (ih - h) * fy, iw, ih);
  ctx.restore();
}

function bar(ctx, x, y, w, h, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
  ctx.fill();
}

const SANS = '"Archivo", "Helvetica Neue", Arial, sans-serif';
const MONO = '"IBM Plex Mono", ui-monospace, monospace';

// largest Archivo 800 size (<= max px) whose measured width fits maxW
function fitFont(ctx, text, maxW, max) {
  ctx.font = `800 ${max}px ${SANS}`;
  const w = ctx.measureText(text).width;
  ctx.font = `800 ${Math.floor(max * Math.min(1, maxW / w))}px ${SANS}`;
}

function tabBar(ctx, W, H, fg, accent, active) {
  const y = H - 150;
  ctx.fillStyle = fg === '#fff' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  ctx.fillRect(0, y - 24, W, 1.5);
  for (let i = 0; i < 4; i++) {
    const cx = W * (0.125 + i * 0.25);
    ctx.fillStyle = i === active ? accent : fg === '#fff' ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    if (i % 2) ctx.arc(cx, y + 22, 17, 0, Math.PI * 2);
    else ctx.roundRect(cx - 17, y + 5, 34, 34, 9);
    ctx.fill();
  }
}

// 4 placeholder screens per project: hero, list, full-bleed detail, grid
function drawScreens(poster, index, W, H, count) {
  const img = poster.texture.image;
  const avg = averageColour(img);
  const dark = index % 2 === 0;
  const bg = dark ? '#0b0e0c' : '#f1f0ea';
  const fg = dark ? '#fff' : '#111';
  const mute = dark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.12)';
  const accent = avg.css;
  const onAccent = avg.light ? '#111' : '#fff';
  const title = poster.name.toUpperCase();
  const top = 150; // below the status bar / island

  const kinds = [
    (ctx) => { // hero
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = fg; ctx.font = `800 30px ${SANS}`; ctx.fillText(title, 44, top + 14);
      bar(ctx, W - 92, top - 8, 48, 6, fg); bar(ctx, W - 92, top + 6, 32, 6, fg);
      cover(ctx, img, 44, top + 60, W - 88, H * 0.47, 34);
      ctx.fillStyle = fg; fitFont(ctx, title, W - 88, 108);
      ctx.fillText(title, 40, top + 60 + H * 0.47 + 120);
      bar(ctx, 44, top + H * 0.47 + 215, W * 0.7, 14, mute);
      bar(ctx, 44, top + H * 0.47 + 245, W * 0.5, 14, mute);
      ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(44, H - 290, W - 88, 92, 46); ctx.fill();
      ctx.fillStyle = onAccent; ctx.font = `500 26px ${MONO}`; ctx.textAlign = 'center';
      ctx.fillText('VIEW PROJECT', W / 2, H - 234); ctx.textAlign = 'left';
    },
    (ctx) => { // list
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = fg; ctx.font = `800 62px ${SANS}`; ctx.fillText('Collection', 44, top + 70);
      ctx.font = `500 22px ${MONO}`; ctx.globalAlpha = 0.5; ctx.fillText(`${title} / 24 ITEMS`, 46, top + 116); ctx.globalAlpha = 1;
      for (let i = 0; i < 4; i++) {
        const y = top + 170 + i * 210;
        cover(ctx, img, 44, y, 170, 170, 22, 1.6 + i * 0.35, (i * 0.37) % 1, (i * 0.61) % 1);
        bar(ctx, 244, y + 34, W * 0.42 - i * 14, 18, fg);
        bar(ctx, 244, y + 72, W * 0.3, 14, mute);
        ctx.fillStyle = i === 0 ? accent : mute; ctx.beginPath(); ctx.arc(W - 72, y + 85, 24, 0, Math.PI * 2); ctx.fill();
      }
      tabBar(ctx, W, H, fg, accent, 1);
    },
    (ctx) => { // full-bleed detail
      cover(ctx, img, 0, 0, W, H, 0, 1.05);
      const g = ctx.createLinearGradient(0, H * 0.45, 0, H);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.85)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fff'; ctx.font = `500 24px ${MONO}`; ctx.fillText(`N°${pad2(index + 1)}`, 44, H - 420);
      fitFont(ctx, title, W - 88, 120); ctx.fillText(title, 40, H - 320);
      ['2026', 'MOBILE', 'UI/UX'].forEach((s, i) => {
        const x = 44 + i * ((W - 88) / 3);
        ctx.font = `500 20px ${MONO}`; ctx.globalAlpha = 0.55; ctx.fillText(['YEAR', 'TYPE', 'ROLE'][i], x, H - 236); ctx.globalAlpha = 1;
        ctx.font = `600 30px ${SANS}`; ctx.fillText(s, x, H - 194);
      });
      return 'light'; // status bar text over the image
    },
    (ctx) => { // grid
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = fg; ctx.font = `800 62px ${SANS}`; ctx.fillText('Explore', 44, top + 70);
      ['ALL', 'NEW', 'SAVED'].forEach((s, i) => {
        const x = 44 + i * 150;
        ctx.fillStyle = i === 0 ? accent : mute; ctx.beginPath(); ctx.roundRect(x, top + 110, 134, 56, 28); ctx.fill();
        ctx.fillStyle = i === 0 ? onAccent : fg; ctx.font = `500 21px ${MONO}`; ctx.textAlign = 'center';
        ctx.fillText(s, x + 67, top + 146); ctx.textAlign = 'left';
      });
      const cw = (W - 88 - 22) / 2;
      const hs = [[330, 240, 300], [240, 330, 280]];
      for (let c = 0; c < 2; c++) {
        let y = top + 200;
        hs[c].forEach((h, r) => {
          cover(ctx, img, 44 + c * (cw + 22), y, cw, h, 24, 1.3 + r * 0.5, (c * 0.6 + r * 0.3) % 1, (r * 0.45) % 1);
          y += h + 22;
        });
      }
      tabBar(ctx, W, H, fg, accent, 2);
    },
  ];

  const shots = [];
  for (let i = 0; i < count; i++) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const mode = kinds[i % kinds.length](ctx);
    shots.push({ canvas: c, lightText: mode === 'light' || dark });
  }
  return shots;
}

// ---------- Modal ----------
export function createProjectModal({ root, posters, cfg, onOpen, onClose }) {
  const D = cfg.device;
  const panel = root.querySelector('.modal__panel');
  const canvas = root.querySelector('.modal__canvas');
  // PREV / NEXT PROJECT cards: name + cover thumbnail of the neighbours
  const cards = [-1, 1].map((dir) => {
    const el = root.querySelector(`.modal__card--${dir < 0 ? 'prev' : 'next'}`);
    return { dir, el, cover: el.querySelector('.modal__card-cover'), name: el.querySelector('.modal__card-name'), thumb: el.querySelector('.modal__card-thumb') };
  });
  // Cover hover, only while the pointer is inside a cover's original
  // (untransformed) bounds (the text and the space around it never count):
  // .is-pull turns on the 5% scale, the 3D tilt toward the pointer and the
  // moving sheen (style.css), and the cover is pulled toward the pointer by
  // MAG.k of the offset from its centre, capped at MAG.max px (MAG.inward
  // toward its own text, so it never reaches the label / name). The moment
  // the pointer leaves those bounds all of it resets at once. Bounds come
  // from the untransformed button, so the effects never feed back on the test.
  // Pointer position: --px / --py 0..1 (sheen), --tx / --ty -1..1 (tilt).
  const MAG = { k: 0.08, max: 7, inward: 5 };
  function magnet(x, y) {
    for (const c of cards) {
      const r = c.el.getBoundingClientRect();
      const w = c.cover.offsetWidth, h = c.cover.offsetHeight;
      const cx = r.left + c.cover.offsetLeft + w / 2, cy = r.top + c.cover.offsetTop + h / 2;
      const dx = x - cx, dy = y - cy;
      const inside = Math.abs(dx) <= w / 2 && Math.abs(dy) <= h / 2;
      let mx = 0, my = 0;
      if (inside) {
        // prev: its text is to the right (+x), next: to the left (-x)
        const lo = c.dir < 0 ? -MAG.max : -MAG.inward, hi = c.dir < 0 ? MAG.inward : MAG.max;
        mx = Math.max(lo, Math.min(hi, dx * MAG.k));
        my = Math.max(-MAG.max, Math.min(MAG.max, dy * MAG.k));
      }
      c.cover.classList.toggle('is-pull', inside);
      const st = c.cover.style;
      st.setProperty('--mx', `${mx.toFixed(1)}px`);
      st.setProperty('--my', `${my.toFixed(1)}px`);
      if (inside) {
        const px = 0.5 + dx / w, py = 0.5 + dy / h; // 0..1 across the cover
        st.setProperty('--px', px.toFixed(3));
        st.setProperty('--py', py.toFixed(3));
        st.setProperty('--tx', ((px - 0.5) * 2).toFixed(3));
        st.setProperty('--ty', ((py - 0.5) * 2).toFixed(3));
      }
    }
  }
  const magnetRest = () => { for (const c of cards) { c.cover.classList.remove('is-pull'); for (const k of ['--mx', '--my', '--px', '--py', '--tx', '--ty']) c.cover.style.removeProperty(k); } };
  const elName = root.querySelector('#project-name');
  const elDesc = root.querySelector('#project-desc');
  const elCurrent = root.querySelector('#project-current');
  const elTotal = root.querySelector('#project-total');
  const cursor = root.querySelector('.modal__cursor'); // moves (translate only)
  const cursorDot = cursor.querySelector('.modal__cursor-dot'); // scales around its centre
  const cursorLabel = cursor.querySelector('.modal__cursor-label');
  const closeBtn = root.querySelector('.modal__close');

  // renderer is created lazily on the first open
  let renderer = null, scene, camera, device, screenTex, shadow;
  const sw = D.width - D.bezel * 2, sh = D.height - D.bezel * 2;
  const SH = cfg.screenPixels;
  const SW = Math.round(SH * sw / sh);
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = SW; screenCanvas.height = SH;
  const sctx = screenCanvas.getContext('2d');

  function setup() {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // up to 2x so the screen is not upscaled by the browser
    renderer.toneMapping = THREE.NoToneMapping;
    scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x0b1f15, 0.8));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(2, 3, 4);
    scene.add(key);
    // two cool rims from behind the device: thin highlights along the
    // frame edges (the metal reflects them)
    for (const [x, y, i] of [[-3, 1.5, 1.5], [3, -0.5, 1.1]]) {
      const rim = new THREE.DirectionalLight(0xe8f0ff, i);
      rim.position.set(x, y, -2.5);
      scene.add(rim);
    }
    camera = new THREE.PerspectiveCamera(cfg.fov, 1, 0.1, 20);

    screenTex = new THREE.CanvasTexture(screenCanvas);
    screenTex.colorSpace = THREE.SRGBColorSpace;
    screenTex.anisotropy = renderer.capabilities.getMaxAnisotropy(); // sharp at an angle (tilt)
    const screenMaterial = new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false });

    device = new THREE.Group();
    scene.add(device);
    // soft, dense shadow beneath the device: a blurred rounded rectangle on
    // a plane just behind and below it (stays put while the device tilts)
    shadow = createDeviceShadow(D);
    scene.add(shadow);
    if (cfg.deviceUrl) {
      loadDevice(cfg.deviceUrl, cfg.screenMesh, screenMaterial)
        .then((m) => device.add(m))
        .catch(() => device.add(createPlaceholderDevice(D, screenMaterial)));
    } else {
      device.add(createPlaceholderDevice(D, screenMaterial));
    }
  }

  // Where the device sits on screen (px): centre and half size.
  const geo = { w: 0, h: 0, cx: 0, cy: 0, hw: 0, hh: 0, tight: false };
  function measure(r) {
    const tablet = r.width >= 660 && r.width < 993;
    let h = r.height * cfg.fill * (tablet ? 0.94 : 1), cy = r.height / 2;
    if (isStacked(r.width, r.height)) {
      const card = cards[0].el;
      const top = closeBtn.getBoundingClientRect().bottom - r.top + 18;
      const phone = r.width < 660;
      const cardBox = card.getBoundingClientRect(); // (phones: names only, no covers)
      const bottom = phone ? cardBox.top - r.top - 14 : cardBox.bottom - r.top - coverBox(card).h - 22;
      const maxW = r.width * (phone ? cfg.phoneWidth : cfg.portraitWidth) * D.height / D.width;
      // exactly in the middle of the screen, clear of the title and the project links
      h = Math.min(r.height * (phone ? cfg.fill : 0.72), 2 * Math.min(cy - top, bottom - cy), maxW);
    }
    geo.hh = h / 2;
    geo.hw = geo.hh * D.width / D.height;
    geo.cx = r.left + r.width / 2;
    geo.cy = r.top + cy;
    geo.tight = r.width / 2 - geo.hw < 170; // no room beside the device for the label cursor
  }
  function resize() {
    view.force = true;
    const r = panel.getBoundingClientRect();
    if (!r.width || !r.height) return;
    geo.w = panel.clientWidth; geo.h = panel.clientHeight;
    measure(r);
    // the device fills geo.hh * 2 of the panel height, centred on geo.cy
    camera.position.z = (D.height * r.height / (geo.hh * 2)) / 2 / Math.tan(THREE.MathUtils.degToRad(cfg.fov / 2));
    camera.setViewOffset(r.width, r.height, 0, r.top + r.height / 2 - geo.cy, r.width, r.height);
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    camera.updateProjectionMatrix();
  }

  // ---- screen compositing ----
  // Screen canvas = the real screenshots' native size (822 x 1782, 3x of a
  // 274 x 594 pt screen), so at rest they are copied 1:1, never resampled.
  // Generated placeholder screens keep their 1280 px layout and are scaled.
  const PH = 1280, PW = Math.round(PH * sw / sh);
  const cache = new Map(); // project -> screenshots (LRU, see load())
  const CACHE_MAX = 4;
  let shots = [];
  let index = 0;
  // Persistent stack: screen i always lies above every screen < i. A step
  // animates only the two screens involved: if the target is higher it slides
  // in over the current one (which drifts back slightly and dims); if lower,
  // the current (upper) screen slides away and reveals it. The backward
  // motion is the forward one played in reverse (same curve, same layers).
  const slide = { t: 1, lower: 0, upper: 0, reveal: false }; // t: 0..1 progress
  // status bar / home indicator variant: one for the whole case, or one per
  // screen (posters.js statusBar: 'dark' | 'light' | [per screen], where an
  // entry is 'dark' | 'light' | 'none' | { status, home }; 'none' = the
  // screenshot already contains its own status bar / home indicator)
  let bar = 'dark';
  const barAt = (i, part) => {
    const e = Array.isArray(bar) ? bar[i] ?? bar[bar.length - 1] : bar;
    return typeof e === 'string' ? e : e?.[part] || 'dark';
  };
  let dirty = true;

  // fixed overlays (vector, rasterised at the canvas size: crisp)
  const svg = (name) => { const im = new Image(); im.onload = () => { dirty = true; }; im.src = `assets/device/${name}.svg`; return im; };
  const overlays = {
    dark: { status: svg('status-bar-dark'), home: svg('home-indicator-dark') },
    light: { status: svg('status-bar-light'), home: svg('home-indicator-light') },
  };
  const OVERLAY_W = 274; // pt width of the overlay SVGs = screen width

  // Real screenshots (poster.screens): copied into screen-sized canvases
  // (1:1 when they are 822 x 1782; cover-fit otherwise); one that is still
  // loading is drawn as soon as it arrives.
  function realScreens(images) {
    return images.map((img) => {
      const c = document.createElement('canvas');
      c.width = SW; c.height = SH;
      const ctx = c.getContext('2d');
      const draw = () => {
        if (img.naturalWidth === SW && img.naturalHeight === SH) ctx.drawImage(img, 0, 0);
        else {
          const s = Math.max(SW / img.naturalWidth, SH / img.naturalHeight);
          const w = img.naturalWidth * s, h = img.naturalHeight * s;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, (SW - w) / 2, (SH - h) / 2, w, h);
        }
        dirty = true;
      };
      if (img.complete && img.naturalWidth) draw();
      else { ctx.fillStyle = '#e9e8e4'; ctx.fillRect(0, 0, SW, SH); img.addEventListener('load', draw, { once: true }); }
      return { canvas: c };
    });
  }

  const PARALLAX = 0.22; // lower screen drift (fraction of the width) when fully covered
  const DIM = 0.3; // lower screen darkening when fully covered
  function shot(i, x) {
    const c = shots[i].canvas;
    if (c.width === SW && c.height === SH) sctx.drawImage(c, x, 0);
    else { sctx.imageSmoothingQuality = 'high'; sctx.drawImage(c, x, 0, SW, SH); }
  }

  function compose() {
    // full-bleed: the rounded display mesh is the mask (exact corners at any
    // tilt, no black fringe from a second, slightly different canvas clip)
    sctx.save();
    if (slide.t < 1) {
      const e = easeInOut(slide.t);
      const p = slide.reveal ? 1 - e : e; // how far the upper screen covers the lower one
      shot(slide.lower, -SW * PARALLAX * p);
      sctx.fillStyle = `rgba(0,0,0,${DIM * p})`;
      sctx.fillRect(0, 0, SW, SH);
      if (p > 0) {
        sctx.shadowColor = 'rgba(0,0,0,0.3)';
        sctx.shadowBlur = 50;
        shot(slide.upper, SW * (1 - p));
        sctx.shadowBlur = 0;
      }
    } else {
      shot(index, 0);
    }
    sctx.restore();
    // fixed above every screen layer, never animated
    // (per-screen variants crossfade with the slide; equal ones just draw once)
    const k = SW / OVERLAY_W;
    let p = 1;
    if (slide.t < 1) { const e = easeInOut(slide.t); p = slide.reveal ? 1 - e : e; }
    const from = slide.t < 1 ? slide.lower : index, to = slide.t < 1 ? slide.upper : index;
    const layer = (part, y, h) => {
      const a = barAt(from, part), b = barAt(to, part);
      const draw = (v, alpha) => {
        const im = overlays[v]?.[part]; // 'none': the screenshot has its own
        if (!im || alpha <= 0 || !im.complete || !im.naturalWidth) return;
        sctx.globalAlpha = alpha; sctx.drawImage(im, 0, y, SW, h); sctx.globalAlpha = 1;
      };
      if (a === b) draw(a, 1);
      else { draw(a, 1 - p); draw(b, p); }
    };
    layer('status', 0, 36 * k);
    layer('home', SH - 21 * k, 21 * k);
    // dynamic island
    sctx.fillStyle = '#000';
    sctx.beginPath();
    sctx.roundRect(SW / 2 - SW * 0.16, SH * 0.013, SW * 0.32, SH * 0.043, SH * 0.0215);
    sctx.fill();
    screenTex.needsUpdate = true;
  }

  function updateUi() {
    elCurrent.textContent = pad2(index + 1);
    elTotal.textContent = pad2(shots.length);
  }

  function step(dir) {
    if (!isOpen || shots.length < 2) return;
    const next = (index + dir + shots.length) % shots.length; // circular: never disabled
    // (a step during a slide starts from the screen already being shown)
    // The direction follows the step, not the indices: forward always slides
    // the next screen in over the current one from the right (also the
    // last -> first wrap), backward always slides the current one away to
    // reveal the previous (also first -> last). No reversals at the loop.
    slide.reveal = dir < 0;
    slide.lower = dir < 0 ? next : index;
    slide.upper = dir < 0 ? index : next;
    slide.t = 0;
    index = next;
    updateUi();
  }

  // ---- tilt ----
  // The angle follows the cursor's distance from the phone centre: the offset
  // is normalised by half the viewport (an ellipse reaching 1 at the viewport
  // edges, capped there), and its length is raised to cfg.tilt.curve, so the
  // phone barely moves near its centre and turns more toward the edges, never
  // past x / y. The whole tilt eases to neutral during a screenshot slide and
  // back after, and the angles are smoothed, so rotation never jumps.
  const tilt = { x: 0, y: 0 };
  const ptr = { x: 0, y: 0, active: false };
  let track = 1; // 0..1, eased: 0 while a slide plays
  let enter = 0; // 1 -> 0 on open: device rises and turns in
  function updateTilt(dt) {
    const T = cfg.tilt;
    let ux = 0, uy = 0;
    if (ptr.active) {
      const d = geo;
      const vx = (ptr.x - d.cx) / (window.innerWidth / 2);
      const vy = (ptr.y - d.cy) / (window.innerHeight / 2);
      const m = Math.hypot(vx, vy);
      if (m > 1e-6) {
        const s = Math.pow(Math.min(1, m), T.curve) / m; // direction x response
        ux = vx * s; uy = vy * s;
      }
    }
    track += ((slide.t < 1 ? 0 : 1) - track) * (1 - Math.exp(-T.slideEase * dt));
    const k = 1 - Math.exp(-T.ease * dt);
    tilt.x += (track * uy * T.x - tilt.x) * k; // turn toward the cursor
    tilt.y += (track * ux * T.y - tilt.y) * k;
  }

  // ---- PREV / NEXT SCREEN areas with the label cursor ----
  // Each side's active area runs from the device edge outward for about one
  // device width (cfg.nav.reach), inside the central band (clear of the
  // description and the close button). The pure white label keeps its
  // size: fully opaque over the inner 72% of the zone (N.solid), it fades with
  // distance from the device (to cfg.nav.minOpacity at the outer limit), then
  // quickly to zero past the outer limit, or as soon as its nearest edge
  // comes within cfg.nav.gap px of the device. Outside the areas a click on the background closes the modal;
  // the device itself and the gap beside it do nothing.
  const N = cfg.nav;
  // half-width of the black PREV / NEXT SCREEN label at scale 1 (its edge
  // facing the device decides the gap); measured once it has a layout
  let halfW = 0;
  const half = () => halfW || (halfW = cursorDot.offsetWidth / 2) || 56;
  function navAt(x, y) {
    const r = panel.getBoundingClientRect();
    const { hh, hw, cx, cy } = geo;
    const d = Math.abs(x - cx) - hw; // distance from the device edge (px)
    if (d <= 0 && Math.abs(y - cy) <= hh) return { kind: 'device' };
    const inBand = Math.abs(y - cy) <= r.height * N.band / 2;
    const reach = hw * 2 * N.reach;
    if (!inBand || d > reach || d <= 0) return { kind: 'outside' };
    const u = d / reach;
    // opacity falls gradually with distance from the device (to N.minOpacity
    // at the outer limit); beyond it the label fades out quickly (CSS). The
    // size never changes.
    // full white over the inner N.solid of the zone, then easing down
    const f = Math.max(0, (u - N.solid) / (1 - N.solid));
    const opacity = 1 - (1 - N.minOpacity) * f * f * (3 - 2 * f);
    if (d - half() < N.gap) return { kind: 'gap' };
    return { kind: 'nav', step: x < cx ? -1 : 1, opacity };
  }
  let navSide = 0;
  function setNav(n) {
    const on = n?.kind === 'nav';
    cursor.classList.toggle('is-on', on);
    panel.style.cursor = on ? 'none' : '';
    if (on) {
      cursor.style.setProperty('--o', n.opacity.toFixed(3));
      if (n.step !== navSide) {
        cursorLabel.textContent = n.step < 0 ? 'PREV SCREEN' : 'NEXT SCREEN';
        cursor.classList.toggle('is-prev', n.step < 0); // arrow before (prev) / after (next) the label
      }
      navSide = n.step;
    }
  }
  // Touch: a horizontal swipe steps once as soon as it is clearly horizontal;
  // the click that may follow is ignored.
  const swipe = { id: null, x: 0, y: 0, done: false };
  root.addEventListener('pointerdown', (e) => {
    swipe.done = false;
    if (e.pointerType === 'mouse' || !isOpen || swipe.id !== null || e.target.closest?.('button')) return;
    swipe.id = e.pointerId; swipe.x = e.clientX; swipe.y = e.clientY;
  });
  for (const t of ['pointerup', 'pointercancel']) {
    window.addEventListener(t, (e) => {
      if (e.pointerId === swipe.id) swipe.id = null;
      if (e.pointerType !== 'mouse') ptr.active = false; // the device settles back to neutral
    });
  }
  root.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') {
      if (e.pointerId !== swipe.id) return;
      ptr.x = e.clientX; ptr.y = e.clientY; ptr.active = true; // gentle tilt toward the finger
      const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
      if (!swipe.done && Math.abs(dx) > 32 && Math.abs(dx) > Math.abs(dy) * 1.2) { swipe.done = true; step(dx < 0 ? 1 : -1); }
      return;
    }
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    ptr.active = true;
    cursor.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    const at = !isOpen || e.target.closest?.('button') ? null : navAt(e.clientX, e.clientY);
    setNav(geo.tight ? null : at);
    if (geo.tight && at?.kind === 'device') panel.style.cursor = 'pointer';
    if (isOpen) magnet(e.clientX, e.clientY);
  });
  root.addEventListener('pointerleave', () => { ptr.active = false; setNav(null); magnetRest(); });
  root.addEventListener('pointerdown', (e) => { if (cursor.classList.contains('is-on')) cursor.classList.add('is-press'); });
  window.addEventListener('pointerup', () => cursor.classList.remove('is-press'));

  // ---- loop ----
  let isOpen = false;
  let running = false;
  let last = 0;
  const view = { sig: [NaN, NaN, NaN, NaN, NaN, NaN], force: true, renders: 0 }; // render-on-change state
  function loop(now) {
    if (!running) return;
    requestAnimationFrame(loop);
    const elapsed = now - last;
    if (elapsed < 1000 / 60 - 1.5) return;
    last = now;
    const dt = Math.min(elapsed / 1000, 1 / 20);

    // iPadOS reports the old size in its resize event while rotating: compare
    // with the real panel each frame instead of trusting the event
    if (panel.clientWidth !== geo.w || panel.clientHeight !== geo.h) refit();

    updateTilt(dt);
    if (exiting) {
      // exit = the entrance played backwards: the entrance eases enter from 1
      // to 0 as exp(-k t); here t runs back from exitTime to 0, so the device
      // turns away and sinks slowly at first, then faster, ending at enter 1
      // (time-scaled to cfg.exitTime: the same curve over a shorter span, so
      // it starts from the same near-rest value with no jump)
      exitT = Math.min(cfg.exitTime, exitT + dt);
      enter = Math.max(enter, Math.exp(-cfg.enterEase * ENTER_SPAN * (1 - exitT / cfg.exitTime)));
    } else {
      enter += (0 - enter) * (1 - Math.exp(-cfg.enterEase * dt));
    }
    device.rotation.set(tilt.x, tilt.y - enter * 0.55, enter * 0.06);
    device.position.y = -enter * (exiting ? cfg.exitDrop : 0.35); // shorter drop on the way out
    // the shadow follows the device's height loosely and fades with its entrance
    shadow.position.y = SHADOW_Y + device.position.y * 0.6;
    shadow.material.opacity = 0.85 * (1 - Math.min(1, enter * 1.4));

    if (slide.t < 1) {
      slide.t = Math.min(1, slide.t + dt / cfg.slideTime);
      dirty = true;
    }
    let changed = false;
    if (dirty) { compose(); dirty = false; changed = true; }
    // Render only when something visible changed: tilt / entrance still
    // easing, a slide, a new screen, a resize or the device model arriving.
    // Once the device has settled under a still cursor the canvas just keeps
    // its last frame (no GPU work).
    const sig = view.sig;
    const vals = [device.rotation.x, device.rotation.y, device.rotation.z, device.position.y, shadow.material.opacity, device.children.length];
    for (let i = 0; i < vals.length; i++) if (!(Math.abs(vals[i] - sig[i]) <= 1e-4)) { changed = true; sig[i] = vals[i]; } // (NaN = never rendered)
    if (changed || view.force) { renderer.render(scene, camera); view.force = false; view.renders++; }
    if (exiting && exitT >= cfg.exitTime) finishExit(); // unmount only after the exit
  }

  // ---- open / close ----
  let lastFocus = null;
  let openedAt = 0;
  let exiting = false, exitT = 0;
  const ENTER_SPAN = 0.9; // s of the entrance curve the exit replays (enter ~0.04 -> 1)
  function open(project) {
    if (isOpen) return;
    if (!renderer) setup();
    view.force = true;
    exiting = false;
    root.classList.remove('is-closing');
    openedAt = performance.now();
    load(project);
    tilt.x = tilt.y = 0; track = 1;
    enter = 1;

    lastFocus = document.activeElement;
    root.hidden = false;
    drawThumbs(); // cover sizes are only measurable once shown
    document.documentElement.classList.add('is-modal', 'modal-ui'); // UI layer above the overlay; header crossfades out (style.css)
    resize();
    isOpen = true;
    if (!running) { running = true; last = 0; requestAnimationFrame(loop); }
    requestAnimationFrame(() => root.classList.add('is-open'));
    // focus the dialog itself (not Close: focusing it would trigger its hover
    // look and scramble); Tab reaches Close next
    root.focus({ preventScroll: true });
    onOpen?.(project);
  }

  // content of one project (title, screenshots); used by open() and by the
  // previous / next project arrows
  let current = 0;
  function load(project) {
    current = project;
    const p = posters[project];
    if (!cache.has(project)) cache.set(project, p.screens?.length ? realScreens(p.screens) : drawScreens(p, project, PW, PH, cfg.screens));
    shots = cache.get(project);
    // bounded cache (each project's screens are ~12 MB of canvases): keep the
    // most recent CACHE_MAX projects, free the oldest (Map keeps insertion order)
    cache.delete(project); cache.set(project, shots);
    while (cache.size > CACHE_MAX) {
      const [old, list] = cache.entries().next().value;
      for (const sh of list) { sh.canvas.width = sh.canvas.height = 0; }
      cache.delete(old);
    }
    index = 0;
    slide.t = 1;
    // per case (posters.js statusBar): 'dark' = black glyphs for light
    // screens, 'light' = white; placeholders follow their generated theme
    bar = p.statusBar || (p.screens?.length ? 'dark' : project % 2 === 0 ? 'light' : 'dark');
    elName.textContent = p.title.toUpperCase();
    // PREV / NEXT PROJECT cards: the neighbours' names and cover thumbnails (circular)
    for (const c of cards) {
      const q = posters[(project + c.dir + posters.length) % posters.length];
      c.name.textContent = q.title.toUpperCase();
    }
    drawThumbs();
    elDesc.textContent = cfg.description.replace('{name}', p.title);
    updateUi();
    dirty = true;
  }

  // Cover for a project card, whole and at its own aspect ratio (never
  // cropped): fitted into the --cover-h x --cover-w box (style.css), drawn
  // at up to 2x for sharpness. A cover that is still loading is drawn once
  // it arrives.
  const COVER_EVEN = 0.85; // aspect from which covers stop growing in area
  function coverBox(el) { // sizes per breakpoint: style.css, measured from the ruler element
    const r = el.querySelector('.modal__card-box').getBoundingClientRect();
    return { w: r.width || 210, h: r.height || 150 };
  }
  const drawThumbs = () => { for (const c of cards) drawThumb(c, posters[(current + c.dir + posters.length) % posters.length]); };
  function drawThumb(card, p) {
    const img = p.texture?.image;
    if (!img) return;
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    if (!iw || !ih) { img.addEventListener?.('load', () => { if (posters[(current + card.dir + posters.length) % posters.length] === p) drawThumb(card, p); }, { once: true }); return; }
    const { w: boxW, h: boxH } = coverBox(card.el);
    // the poster's own aspect (its texture canvas can differ, e.g. a real
    // cover drawn into a canvas of another shape; the helix uses p.aspect too)
    const a = p.aspect || iw / ih;
    // Equal visual weight: portrait covers keep the full height (area
    // boxH^2 x a); wider ones (square, near-square, landscape) are capped at
    // the area of a COVER_EVEN-aspect portrait, so they read slightly
    // smaller instead of heavier. Continuous at COVER_EVEN, aspect kept.
    const area = Math.min(boxH * boxH * a, boxH * boxH * COVER_EVEN);
    let h = Math.sqrt(area / a), w = h * a;
    if (w > boxW) { w = boxW; h = w / a; }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const c = card.thumb;
    c.style.width = `${Math.round(w)}px`;
    c.style.height = `${Math.round(h)}px`;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
  }

  // previous / next project (NEXT PROJECT card): the content swaps while the
  // device replays a short part of its entrance (turns in, rises a little)
  function switchProject(dir) {
    if (!isOpen || exiting) return;
    load((current + dir + posters.length) % posters.length);
    enter = Math.max(enter, 0.35);
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    exiting = true;
    exitT = 0;
    // the overlay fades with the entrance fade reversed (style.css .is-closing:
    // same length and mirrored curve, timed to end with the device motion)
    root.classList.add('is-closing');
    root.classList.remove('is-open');
    document.documentElement.classList.remove('modal-ui'); // header crossfades back in now
    ptr.active = false;
    setNav(null);
    magnetRest();
    onClose?.();
    lastFocus?.focus?.({ preventScroll: true });
  }
  function finishExit() {
    exiting = false;
    running = false;
    root.hidden = true;
    root.classList.remove('is-closing');
    document.documentElement.classList.remove('is-modal'); // UI back below, nav fades in
  }

  root.addEventListener('click', (e) => {
    if (!isOpen || swipe.done || performance.now() - openedAt < 350) return; // (the tap that opened it can land here too)
    if (e.target.closest('[data-close]')) { close(); return; }
    const s = e.target.closest('[data-step]'); // visually hidden buttons (keyboard / screen readers)
    if (s) { step(Number(s.dataset.step)); return; }
    const pj = e.target.closest('[data-project]'); // PREV / NEXT PROJECT cards
    if (pj) { switchProject(Number(pj.dataset.project)); return; }
    if (e.target.closest('button')) return;
    const n = navAt(e.clientX, e.clientY);
    const side = e.clientX < geo.cx ? -1 : 1;
    if (e.pointerType && e.pointerType !== 'mouse') { // touch: left / right half; Close is the only way out
      if (Math.abs(e.clientY - geo.cy) <= geo.hh) step(side);
      return;
    }
    if (n.kind === 'nav') step(n.step);
    else if (n.kind === 'device' && geo.tight) step(side);
    else if (n.kind === 'outside') close();
  });
  window.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  });
  function refit() { halfW = 0; drawThumbs(); resize(); }
  window.addEventListener('resize', () => { if (isOpen) refit(); });

  return {
    open,
    close,
    step,
    switchProject,
    get project() { return current; },
    get isOpen() { return isOpen; },
    get index() { return index; },
    get tilt() { return { x: tilt.x, y: tilt.y, track }; }, // for tuning from devtools
    get motion() { return { enter, exiting }; }, // entrance / exit progress (devtools)
    get stats() { return { renders: view.renders, cached: cache.size, running }; }, // perf (devtools)
  };
}
