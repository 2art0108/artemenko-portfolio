// About mode: spatial typography inside the same 3D scene.
//
// Mode: a single progress value `p` (0 = Works, 1 = About) runs over
// cfg.duration; main.js derives the camera move, poster dissolve, background
// blend and optics change from it, so every transition is reversible
// mid-way.
//
// Text: every line is its own small canvas texture on a plane in world
// space, seen by the same camera as the scene but rendered on its own layer at
// the display's full resolution (main.js textTarget), so it stays sharp when
// the 3D scene runs at a lower one. The optics pass lays it over the scene
// with the same edge effects (blur, distortion, RGB split near top/bottom). Sections alternate left/right. Each side
// has a motion path: a smooth Catmull-Rom spline through control points
// (ny, inner-edge distance from the figure's axis), ny = height on screen
// (-1 bottom .. 1 top), defined in CONFIG.about.text.paths. Every frame a
// line's inner edge is placed exactly on its side's path (a rail: one smooth
// bow, no per-line indent) at its current height, so the text edge is a
// single continuous curve and each line glides along it as the text scrolls.
// The surface also recedes and turns slightly away toward top and bottom.
// Near the top/bottom edges each line is stretched vertically and its
// texture lookup is rippled (refraction), on top of the global edge optics.
//
// Scroll: finite and reversible. Wheel input feeds a velocity with
// exponential decay (inertia); the position is clamped to [0, end] with a
// soft rubber band.

// Layout (src/responsive.js): 'side' = the rails above, with type and wrap
// width scaled to the room beside the figure. 'stacked' (portrait) = one
// column in front of the figure. Phones: lines dissolve before they reach the
// chest. Tablets: a narrower column on a shallow arc that starts below the
// figure and scrolls all the way up over it. Lines are rebuilt when the viewport size changes.

import * as THREE from 'three';

const SECTIONS = [
  {
    label: '01 — About',
    side: -1,
    paras: [
      "I'm Artem Artemenko, a UI/UX designer with over 12 years of experience. I design digital products, mobile applications, websites, and design systems, combining usability with visual experimentation.",
    ],
  },
  {
    label: '02 — Education',
    side: 1,
    paras: [
      '2002–2005 — Advertising Design and Visual Merchandising, Zaporizhzhia Vocational College.',
      '2005–2011 — Outdoor Advertising and Print Design, Kyiv Institute of Advertising.',
    ],
  },
  {
    label: '03 — Experience',
    side: -1,
    nowrap: true, // one entry per line, never broken
    paras: [
      '2011–2014 — Graphic Design',
      '2014–2019 — Cookiedev',
      '2019–2021 — Show4me',
      '2021–2023 — NeoPro',
      '2023–2026 — SoftBees',
      '2026–Present — PrivatBank',
    ],
  },
  {
    label: '04 — Tools',
    side: 1,
    paras: ['Figma, Framer, Spline, Photoshop, After Effects, Illustrator, Jitter, Midjourney, ChatGPT, Claude.'],
  },
];

export const HEADLINE_FONT = (px) => `800 ${px}px Archivo, "Helvetica Neue", Arial, sans-serif`;
export const LABEL_FONT = (px) => `500 ${px}px "IBM Plex Mono", Menlo, monospace`;

// Canvas pixels per em, matched to the size on screen in device pixels, so a
// line is never scaled up and hardly scaled down (that is what blurs text).
// 1x displays get 2 samples per pixel for clean edges.
export function texPx(size, X, pr, len) {
  const px = (size / X.perPx) * pr * (pr >= 1.75 ? 1.2 : 2);
  return Math.max(16, Math.round(Math.min(px, 4000 / (len * 0.8)))); // (texture width limit)
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// Catmull-Rom through sorted [ny, x] points, clamped (linear) beyond the ends
function samplePath(pts, ny) {
  const n = pts.length;
  if (ny <= pts[0][0]) return pts[0][1] + (ny - pts[0][0]) * (pts[1][1] - pts[0][1]) / (pts[1][0] - pts[0][0]);
  if (ny >= pts[n - 1][0]) return pts[n - 1][1] + (ny - pts[n - 1][0]) * (pts[n - 1][1] - pts[n - 2][1]) / (pts[n - 1][0] - pts[n - 2][0]);
  let k = 0;
  while (ny > pts[k + 1][0]) k++;
  const p0 = pts[Math.max(0, k - 1)][1], p1 = pts[k][1], p2 = pts[k + 1][1], p3 = pts[Math.min(n - 1, k + 2)][1];
  const t = (ny - pts[k][0]) / (pts[k + 1][0] - pts[k][0]);
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

// Text material: stretch + rippled lookup near the viewport edges (uEdge)
export function textMaterial(map, color, edgeCfg) {
  const uniforms = { uEdge: { value: 0 }, uTime: { value: 0 }, uSeed: { value: Math.random() * 6.28 } };
  const mat = new THREE.MeshBasicMaterial({
    map, color, transparent: true, depthWrite: false, fog: false, toneMapped: false, opacity: 0,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uEdge;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float e2 = uEdge * uEdge;
        transformed.y *= 1.0 + ${edgeCfg.stretch.toFixed(3)} * e2;
        transformed.x *= 1.0 + ${edgeCfg.widen.toFixed(3)} * e2;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uEdge, uTime, uSeed;')
      .replace('#include <map_fragment>', `
        vec2 ruv = vMapUv;
        float re = uEdge * uEdge;
        ruv.x += (sin(ruv.y * 7.0 + uTime * 1.1 + uSeed) * 0.6 + sin(ruv.y * 17.0 - uTime * 1.7) * 0.4) * ${edgeCfg.refractX.toFixed(4)} * re;
        ruv.y += sin(ruv.x * 23.0 + uTime * 0.9 + uSeed) * ${edgeCfg.refractY.toFixed(4)} * re;
        vec4 sampledDiffuseColor = texture2D(map, ruv);
        diffuseColor *= sampledDiffuseColor;`);
  };
  mat.customProgramCacheKey = () => 'about-text';
  return { mat, uniforms };
}


export function lineTexture(text, font, px) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = font(px);
  const pad = Math.ceil(px * 0.12);
  c.width = Math.ceil(ctx.measureText(text).width) + pad * 2;
  c.height = Math.ceil(px * 1.3);
  ctx.font = font(px);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, pad, c.height / 2 + px * 0.04);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false; // drawn at its on-screen size (texPx)
  tex.minFilter = THREE.LinearFilter;
  return { tex, width: c.width, height: c.height, pad };
}

export function createAbout({ scene, camera, cfg, layout }) {
  const T = cfg.text;
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  let lay = layout; // src/responsive.js
  const lines = []; // { mesh, side, y, delay, label }
  let end = 0; // scroll range (world units)
  let ready = false;

  let target = 0; // 0 works, 1 about
  let p = 0; // linear progress
  let s = 0; // scroll position (world units, text moves up as it grows)
  let v = 0; // scroll velocity

  // ---------- layout (once fonts are available) ----------
  let fontsReady = false;
  async function build() {
    try {
      await Promise.all([document.fonts.load(HEADLINE_FONT(100)), document.fonts.load(LABEL_FONT(40))]);
    } catch { /* fall back to whatever is available */ }
    fontsReady = true;
    layoutLines();
  }
  function layoutLines() {
    for (const L of lines) { group.remove(L.mesh); L.mesh.geometry.dispose(); L.mesh.material.map.dispose(); L.mesh.material.dispose(); }
    lines.length = 0;
    const X = lay.aboutText, stacked = lay.stacked;
    const halfH = lay.tan * (lay.about.dist - X.z);
    const m = document.createElement('canvas').getContext('2d');
    m.font = HEADLINE_FONT(100);
    const widthOf = (str) => (m.measureText(str).width / 100) * X.size;
    const maxW = X.wrap * X.size;
    const lh = X.size * T.lineHeight;
    const k = X.size / T.size;
    const color = new THREE.Color(T.color);
    const accent = new THREE.Color(T.accent);

    const addLine = (text, side, y, label, k = 1) => {
      const size = label ? X.label : X.size * k;
      const px = texPx(size, X, lay.pr, text.length);
      const { tex, width, height, pad } = lineTexture(text, label ? LABEL_FONT : HEADLINE_FONT, px);
      const h = (height / px) * size;
      const w = (width / px) * size;
      const padW = (pad / px) * size;
      const geo = new THREE.PlaneGeometry(w, h);
      // pivot on the inner edge (the edge facing the character)
      geo.translate(side < 0 ? -w / 2 + padW : w / 2 - padW, 0, 0);
      const { mat, uniforms } = textMaterial(tex, label ? accent : color, T.edge);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 10;
      group.add(mesh);
      const i = lines.length;
      lines.push({ mesh, uniforms, side, y, delay: Math.min(i, 22) * 0.012, label, alpha: label ? 0.9 : 1 });
    };

    let y = stacked ? X.startNy * halfH : T.startY * (lay.short ? 0.8 : 1);
    let lastCentre = 0;
    for (const sec of SECTIONS) {
      const top = y;
      const side = stacked ? 1 : sec.side; // stacked: every line starts at the left margin
      addLine(sec.label.toUpperCase(), side, y + Math.max(lh * 0.78, X.size * 0.5 + X.label * 1.1), true);
      // one entry per line: the section shrinks a little to fit; where that
      // isn't enough every entry breaks after its dash, so all look alike
      let fit = 1, split = false;
      if (sec.nowrap) {
        const room = maxW * (stacked ? 1 : 1.12); // (the left side has a little more room)
        fit = Math.min(1, room / Math.max(...sec.paras.map((t) => widthOf(t.toUpperCase()))));
        if (fit < 0.8) { fit = 1; split = true; }
      }
      sec.paras.forEach((para, pi) => {
        if (sec.nowrap) {
          const at = para.indexOf('— ') + 1;
          const rows = split ? [para.slice(0, at), para.slice(at + 1)] : [para];
          for (const r of rows) { addLine(r.toUpperCase(), side, y, false, fit); y -= lh * fit; }
          if (split && pi < sec.paras.length - 1) y -= T.paraGap * k;
          return;
        }
        let cur = '';
        for (const word of para.toUpperCase().split(/\s+/)) {
          const test = cur ? `${cur} ${word}` : word;
          if (cur && widthOf(test) > maxW) {
            addLine(cur, side, y, false);
            y -= lh;
            cur = word;
          } else cur = test;
        }
        addLine(cur, side, y, false);
        y -= lh;
        if (pi < sec.paras.length - 1) y -= T.paraGap * k;
      });
      lastCentre = (top + y + lh) / 2;
      y -= T.sectionGap * (stacked ? k * 1.1 : Math.max(k, 0.9));
    }
    const was = end;
    end = Math.max(0, (stacked ? X.endNy * halfH : 0) - lastCentre); // finish with the last section centred
    if (was > 0) { s *= end / was; v = 0; } // a resize keeps the reading position
    ready = true;
  }
  (window.requestIdleCallback || setTimeout)(() => build());

  let relayout = 0;
  return {
    // viewport changed: rebuild the lines once the resize settles
    setLayout(next) {
      lay = next;
      clearTimeout(relayout);
      if (fontsReady) relayout = setTimeout(layoutLines, 120);
    },
    get target() { return target; },
    get active() { return target === 1; },
    get progress() { return p; },
    // eased mode amount for colours / camera
    get amount() { return easeInOut(p); },
    // posters dissolve during the first part of the way in (last part out)
    get dissolve() { return clamp01(p * 1.7); },
    get velocity() { return target === 1 ? THREE.MathUtils.clamp(v, -cfg.scroll.maxSpeed, cfg.scroll.maxSpeed) : 0; },
    get scroll() { return s; },
    get end() { return end; },
    enter() {
      if (target === 1) return;
      if (p === 0) { s = 0; v = 0; }
      target = 1;
    },
    exit() {
      if (target === 0) return;
      target = 0;
      v = 0;
    },
    // returns true when the wheel was consumed by the About scroll
    wheel(deltaPx) {
      if (target !== 1) return false;
      const out = s < 0 || s > end;
      v += deltaPx * cfg.scroll.sensitivity * (out ? 0.3 : 1);
      v = THREE.MathUtils.clamp(v, -cfg.scroll.maxSpeed, cfg.scroll.maxSpeed);
      return true;
    },
    // touch: the finger moved by deltaPx this frame (text follows it 1:1);
    // after the release the last speed coasts like the wheel's
    drag(deltaPx, dt, { follow, aboutMaxSpeed }) {
      if (target !== 1) return;
      const perPx = 2 * lay.tan * (lay.about.dist - lay.aboutText.z) / lay.h;
      const out = s < 0 || s > end;
      const goal = THREE.MathUtils.clamp(deltaPx * perPx / dt, -aboutMaxSpeed, aboutMaxSpeed) * (out ? 0.35 : 1);
      v += (goal - v) * (1 - Math.exp(-follow * dt));
    },
    update(dt, time = 0) {
      const step = dt / cfg.duration;
      p = target === 1 ? Math.min(1, p + step) : Math.max(0, p - step);

      // scroll inertia + rubber band at both ends
      s += v * dt;
      v *= Math.exp(-cfg.scroll.decay * dt);
      const over = s < 0 ? s : s > end ? s - end : 0;
      if (over !== 0) {
        s -= over * (1 - Math.exp(-cfg.scroll.bounce * dt));
        v *= Math.exp(-cfg.scroll.bounce * 0.6 * dt);
      }

      group.visible = ready && p > 0;
      if (!group.visible) return;

      const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.z - lay.aboutText.z);
      const stacked = lay.stacked, X = lay.aboutText;
      const lift = lay.about.shift * halfH; // the view is shifted up (main.js); lines are laid out from the screen centre
      for (let i = 0; i < lines.length; i++) {
        const L = lines[i];
        // entry: lines rise in from below, staggered; reverse on exit
        const e = easeOut(clamp01((p - 0.32 - L.delay) / 0.6));
        const y = L.y + s - (1 - e) * T.introRise;
        const ny = y / halfH;
        const ny2 = ny * ny;
        const fade = (1 - smooth(1.0, 1.22, Math.abs(ny))) * (X.fade ? 1 - smooth(X.fade[0], X.fade[1], ny) : 1) * (X.floor ? smooth(X.floor[0], X.floor[1], ny) : 1);
        const a = e * fade * L.alpha;
        L.mesh.visible = a > 0.002;
        if (!L.mesh.visible) continue;
        L.mesh.material.opacity = a;
        L.uniforms.uEdge.value = smooth(T.edge.start, 1.05, Math.abs(ny));
        L.uniforms.uTime.value = time;
        if (stacked) {
          const b = X.bend || 0; // how much of the desktop wall's curve
          L.mesh.position.set(X.left + (X.bow || 0) * ny2, y - lift, X.z - b * 0.5 * ny2);
          L.mesh.rotation.y = b * (0.05 + T.tiltCurve * ny2);
          L.mesh.rotation.x = b * -ny * T.pitch;
          continue;
        }
        // rails are tuned for figure scale 1: widen with cfg.characterScale so
        // the clearance around the (larger) About figure stays the same
        const gap = samplePath(L.side < 0 ? T.paths.left : T.paths.right, ny) * (cfg.characterScale ?? 1);
        L.mesh.position.set(L.side * gap, y, T.z - T.depthCurve * ny2);
        // convex wall: lines turn away from the viewer at their outer end,
        // a little more toward the top and bottom
        L.mesh.rotation.y = L.side * (T.tilt + T.tiltCurve * ny2);
        L.mesh.rotation.x = -ny * T.pitch;
      }
    },
  };
}
