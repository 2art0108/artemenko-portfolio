// Contact mode: large spatial contact details inside the same 3D scene.
//
// Same building blocks as About (src/about.js): every line is a canvas
// texture on a plane in world space just behind the character, with the
// About text material (edge stretch + refraction near the top/bottom), so
// it passes through the edge optics and the cursor ripple. The email sits
// to the right of the character, the phone number to the left; each block's
// inner edge is on a vertical rail facing the figure, turned slightly away
// like the About text wall, with a small mono label in the accent colour.
//
// Mode: progress `p` (0 = hidden, 1 = Contact) over the shared page
// transition duration; main.js derives the camera move (Contact is the
// closest: the character is largest) and the poster dissolve from it. Lines
// rise in staggered on entry and sink out on exit; fully reversible.

// Layout (src/responsive.js): beside the figure in landscape, type scaled to
// the room there; portrait stacks both blocks under the figure, left-aligned.
// `links` are transparent HTML anchors (mailto: / tel:) kept over the two
// blocks, so the 3D text can be tapped, focused and read by screen readers.

import * as THREE from 'three';
import { HEADLINE_FONT, LABEL_FONT, textMaterial, lineTexture, texPx } from './about.js';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export function createContact({ scene, camera, cfg, text, duration, layout, links = [] }) {
  let lay = layout;
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const lines = []; // { mesh, uniforms, side, y, delay, alpha }
  let ready = false;
  let target = 0;
  let p = 0;

  let fontsReady = false;
  async function build() {
    try {
      await Promise.all([document.fonts.load(HEADLINE_FONT(100)), document.fonts.load(LABEL_FONT(40))]);
    } catch { /* fall back to whatever is available */ }
    fontsReady = true;
    layoutLines();
  }
  const hot = [0, 0]; // link under the mouse, per block
  const color0 = new THREE.Color(text.color), color1 = new THREE.Color(text.accent);
  links.forEach((a, i) => {
    // (iOS sends a fake mouse enter to whatever appears under the last tap)
    a.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && window.matchMedia('(hover: hover)').matches) hot[i] = 1; });
    a.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hot[i] = 0; });
  });
  function layoutLines() {
    for (const L of lines) { group.remove(L.mesh); L.mesh.geometry.dispose(); L.mesh.material.map.dispose(); L.mesh.material.dispose(); }
    lines.length = 0;
    const X = lay.contactText, stacked = lay.stacked;
    const color = new THREE.Color(text.color);
    const accent = new THREE.Color(text.accent);
    const lh = X.size * cfg.lineHeight;

    const add = (str, side, y, label, block) => {
      const size = label ? X.label : X.size;
      const px = texPx(size, X, lay.pr, str.length);
      const { tex, width, height, pad } = lineTexture(str, label ? LABEL_FONT : HEADLINE_FONT, px);
      const h = (height / px) * size;
      const w = (width / px) * size;
      const padW = (pad / px) * size;
      const geo = new THREE.PlaneGeometry(w, h);
      // pivot on the inner edge (the edge facing the character)
      if (!X.centred) geo.translate(side < 0 ? -w / 2 + padW : w / 2 - padW, 0, 0);
      const { mat, uniforms } = textMaterial(tex, label ? accent : color, text.edge);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 10;
      group.add(mesh);
      // one delay per block: a label and its text move as a single group (as in About)
      lines.push({ mesh, uniforms, side, y, block, label, delay: block * 0.05, alpha: label ? 0.9 : 1 });
    };

    // blocks centred on cfg.y; label sits just above the first line
    const block = (rows, label, side, index) => {
      const top = stacked
        ? X.startNy * lay.tan * (lay.contact.dist - X.z) - index * (X.size * 1.5 + X.label * 3.2)
        : cfg.y + ((rows.length - 1) * lh) / 2;
      add(label, side, top + Math.max(lh * 0.72, X.size * 0.5 + X.label * 1.1), true, index);
      rows.forEach((r, i) => add(r, side, top - i * lh, false, index));
    };
    block(cfg.email, cfg.labels.email, 1, 0);
    block(cfg.phone, cfg.labels.phone, stacked ? 1 : -1, 1);
    ready = true;
  }
  (window.requestIdleCallback || setTimeout)(() => build());

  // keep the HTML links over the rendered blocks
  const v = new THREE.Vector3();
  function placeLinks(on) {
    links.forEach((a, b) => {
      a.hidden = !on;
      if (!on) { hot[b] = 0; return; }
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const L of lines) {
        if (L.block !== b) continue;
        const g = L.mesh.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        L.mesh.updateMatrixWorld();
        for (const c of [g.boundingBox.min, g.boundingBox.max]) {
          v.copy(c).applyMatrix4(L.mesh.matrixWorld).project(camera);
          const px = (v.x + 1) / 2 * lay.w, py = (1 - v.y) / 2 * lay.h;
          x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
        }
      }
      a.style.transform = `translate(${x0.toFixed(1)}px, ${y0.toFixed(1)}px)`;
      a.style.width = `${(x1 - x0).toFixed(1)}px`;
      a.style.height = `${(y1 - y0).toFixed(1)}px`;
    });
  }

  let relayout = 0;
  return {
    setLayout(next) {
      lay = next;
      clearTimeout(relayout);
      if (fontsReady) relayout = setTimeout(layoutLines, 120);
    },
    get active() { return target === 1; },
    get progress() { return p; },
    get amount() { return easeInOut(p); },
    enter() { target = 1; },
    exit() { target = 0; },
    update(dt, time = 0) {
      const step = dt / duration;
      p = target === 1 ? Math.min(1, p + step) : Math.max(0, p - step);
      group.visible = ready && p > 0;
      if (links.length && (p > 0 || !links[0].hidden)) placeLinks(ready && target === 1 && p > 0.9);
      if (!group.visible) return;

      const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.z - lay.contactText.z);
      const X = lay.contactText;
      const kc = 1 - Math.exp(-9 * dt);
      for (let i = 0; i < lines.length; i++) {
        const L = lines[i];
        const e = easeOut(clamp01((p - 0.3 - L.delay) / 0.6));
        // rise in from below; a very slow drift keeps the type alive
        const y = L.y - (1 - e) * cfg.introRise + Math.sin(time * 0.5 + L.side * 1.7) * cfg.drift;
        const ny = y / halfH;
        const ny2 = ny * ny;
        const a = e * L.alpha * (1 - smooth(1.0, 1.22, Math.abs(ny)));
        L.mesh.visible = a > 0.002;
        if (!L.mesh.visible) continue;
        L.mesh.material.opacity = a;
        L.uniforms.uEdge.value = smooth(text.edge.start, 1.05, Math.abs(ny));
        L.uniforms.uTime.value = time;
        if (!L.label) L.mesh.material.color.lerp(hot[L.block] ? color1 : color0, kc);
        if (lay.stacked) {
          L.mesh.position.set(X.left, y - lay.contact.shift * halfH, X.z);
          continue;
        }
        // the phone block (left, side -1: label and number together) sits
        // cfg.phoneShift further out than the shared rail
        L.mesh.position.set(L.side * (cfg.rail + (L.side < 0 ? (cfg.phoneShift || 0) * Math.min(1, X.k) : 0)), y, text.z - text.depthCurve * ny2);
        L.mesh.rotation.y = L.side * (text.tilt + text.tiltCurve * ny2);
        L.mesh.rotation.x = -ny * text.pitch;
      }
    },
  };
}
