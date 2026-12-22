// Poster hover + click to open.
//
// Hover: picks the poster under the cursor (every frame, so it also works
// with a still cursor), enlarges it and slows the whole gallery down without
// ever stopping it (cfg.slowdown). Posters keep drifting along the helix, so
// with the cursor at rest they pass through the hover area one after another:
// each swells as it arrives and eases back as it moves on (per-poster hover
// amount). Normal speed eases back once nothing is hovered. The optional
// trajectory shift (`focus.along`, cfg.trajectoryShift) is off by default.
//
// Click: press and release on a hovered poster without moving more than
// cfg.click.threshold px (within cfg.click.time) calls onSelect(itemIndex),
// which opens the project. Posters can't be dragged.
//
// Touch: there is no hover, so the finger picks its poster on contact (it
// swells while held); lifting it without dragging opens the project. main.js
// calls release() as soon as the finger starts to drag the gallery.
//
// Scroll has priority over hover:
//   - any wheel input calls release(): focus drops at once and the
//     gallery resumes quickly,
//   - picking is disabled while scroll speed is above cfg.gate.off and only
//     re-enabled once it falls below cfg.gate.on (hysteresis) and no wheel
//     event arrived for cfg.gate.quiet seconds.
//
// Picking is one raycast per frame against the poster meshes plus an
// invisible capsule around the character (so posters hidden behind her can't
// be picked). Posters inside the top/bottom optical band are ignored.
// No allocations per frame.

import * as THREE from 'three';

export function createPosterHover({ scene, camera, helix, canvas, cfg, onSelect }) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let pointerActive = false;
  let touch = false; // last contact was a finger / pen

  // character occluder (never rendered; Raycaster doesn't check .visible)
  const proxy = new THREE.Mesh(new THREE.CapsuleGeometry(0.85, 3.4, 4, 12), new THREE.MeshBasicMaterial());
  proxy.visible = false;
  scene.add(proxy);

  const meshes = helix.meshes;
  meshes.forEach((m, i) => { m.userData.posterIndex = i; });
  const targets = [...meshes, proxy];
  const hits = [];
  const local = new THREE.Vector3();
  // cursor offset along the hovered poster's trajectory (-1..1) and engagement
  const focus = { along: 0, amount: 0 };
  let lx = 0, ly = 0;

  // ---------- state ----------
  let current = -1;
  let slow = 1;
  let enabled = true; // hover detection gate (scroll priority)
  let sinceWheel = Infinity;
  let released = false; // scroll released the focus: resume fast

  const press = { index: -1, x: 0, y: 0, t: 0 }; // pending click

  function setCurrent(next) {
    if (next === current) return;
    current = next;
    canvas.style.cursor = current >= 0 ? 'pointer' : '';
  }

  canvas.addEventListener('pointerdown', (e) => {
    touch = e.pointerType !== 'mouse';
    if (touch) { // pick right away: there was no pointermove before the tap
      ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      pointerActive = true;
      if (enabled) setCurrent(pick());
    }
    if (e.button !== 0 || current < 0 || !enabled) return;
    press.index = current;
    press.x = e.clientX;
    press.y = e.clientY;
    press.t = e.timeStamp;
  });

  window.addEventListener('pointermove', (e) => {
    ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    if (e.pointerType !== 'mouse') { if (touch) pressMoved(e); return; }
    touch = false;
    // over a UI link/button the poster underneath shouldn't react
    pointerActive = !e.target.closest?.('a, button');
    pressMoved(e);
  });
  // moved too far: not a click (fingers are less steady than a mouse)
  function pressMoved(e) {
    if (press.index >= 0 && Math.hypot(e.clientX - press.x, e.clientY - press.y) > (touch ? cfg.click.touchThreshold : cfg.click.threshold)) press.index = -1;
  }
  const lift = (e) => { if (e.pointerType !== 'mouse') pointerActive = false; }; // no hover left behind
  window.addEventListener('pointerup', (e) => {
    const i = press.index;
    press.index = -1;
    lift(e);
    if (i >= 0 && e.timeStamp - press.t < cfg.click.time * 1000 && onSelect) onSelect(i);
  });
  window.addEventListener('pointercancel', (e) => { press.index = -1; lift(e); });
  document.addEventListener('pointerleave', () => { pointerActive = false; });

  function pick() {
    if (!enabled || !pointerActive || Math.abs(ndc.y) > (touch ? cfg.touchBand : cfg.band)) return -1;
    raycaster.setFromCamera(ndc, camera);
    hits.length = 0;
    raycaster.intersectObjects(targets, false, hits);
    if (!hits.length || hits[0].object === proxy) return -1;
    const mesh = hits[0].object;
    const it = helix.items[mesh.userData.posterIndex];
    local.copy(hits[0].point);
    mesh.worldToLocal(local); // geometry units (scale removed)
    lx = Math.max(-1, Math.min(1, local.x / it.halfW));
    ly = Math.max(-1, Math.min(1, local.y / it.halfH));
    return mesh.userData.posterIndex;
  }

  return {
    get slow() { return slow; },
    get hovered() { return current; },
    get enabled() { return enabled; },
    focus,
    // called on every wheel event
    release() {
      sinceWheel = 0;
      enabled = false;
      if (current >= 0 || slow < 1) released = true;
      press.index = -1;
      setCurrent(-1);
    },
    // scrollSpeed = |velocity above idle|
    update(dt, scrollSpeed) {
      sinceWheel += dt;
      const G = cfg.gate;
      if (enabled) {
        if (scrollSpeed > G.off) { enabled = false; if (current >= 0) released = true; }
      } else if (scrollSpeed < G.on && sinceWheel > G.quiet) {
        enabled = true;
      }

      helix.object.updateMatrixWorld(true); // posters moved this frame
      setCurrent(pick());

      // cursor offset projected onto the hovered poster's on-screen trajectory
      const kf = 1 - Math.exp(-cfg.focusEase * dt);
      if (current >= 0) {
        const it = helix.items[current];
        const a = lx * it.tx + ly * it.ty;
        focus.along += (a - focus.along) * kf;
      }
      const kr = released ? 1 - Math.exp(-cfg.releaseEase * dt) : kf;
      focus.amount += ((current >= 0 ? 1 : 0) - focus.amount) * kr;

      // ease per-poster hover scale
      const kh = 1 - Math.exp(-cfg.ease * dt);
      const items = helix.items;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const goal = i === current ? 1 : 0;
        if (it.hover !== goal) {
          it.hover += (goal - it.hover) * kh;
          if (Math.abs(goal - it.hover) < 1e-3) it.hover = goal;
        }
      }

      // gallery speed: smooth pause on focus, smooth resume on leave, fast
      // resume after a scroll release
      const goal = current >= 0 ? cfg.slowdown : 1;
      const rate = released ? cfg.releaseEase : cfg.slowEase;
      slow += (goal - slow) * (1 - Math.exp(-rate * dt));
      if (released && slow > 0.995) { slow = 1; released = false; }
    },
  };
}
