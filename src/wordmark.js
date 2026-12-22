// Wordmark: letter-dispersal hover as a small physical system.
//
// Each letter is a span; layout never changes (transforms only, translate +
// rotate, never scale, so every letter keeps its original font size), and
// the element has a fixed, enlarged hover zone (style.css, .ui__logo::after),
// so the interaction is stable while the letters move.
//
// Hover: ARTEMENKO breaks into a balanced, roughly circular composition:
// two letters near the middle and seven on a loose ring (slightly uneven
// radius and angles, so it never reads as a rigid wheel). Letters take the
// slots in a shuffled order, independent of the word's sequence. Each letter
// has its own distinct resting angle, including sideways and upside-down.
//
// Physics: every letter is a disc-shaped body (radius from its glyph size)
// held to its slot by a soft damped spring. Letters collide with each other
// (soft contact springs with damping), so when the cursor pushes one letter,
// it shoves its neighbours, which shove theirs. The cursor is a round body
// too; its push follows how much the cursor is moving, so once it stops the
// whole cloud slowly relaxes back into its balanced arrangement. Lateral
// motion and contacts add a little torque, so letters turn subtly as they
// move.
//
// Leave: collisions switch off, targets return to zero and the letters
// reassemble; once settled, all transforms are cleared, so the wordmark is
// exactly the original typography. The loop only runs while something moves.

const CLOUD = {
  centre: [50, 12], // px, composition centre relative to the wordmark's top-left
  inner: 7, // px, radius of the two central letters (was 9)
  outer: 23, // px, ring radius (was 30: shorter travel, tighter cloud)
  wobble: 2.2, // px, ring radius variation per letter
  angleJitter: 0.14, // rad, ring angle variation per letter
  squash: 0.92, // vertical scale (slightly oval)
  // distinct resting angles (deg): tilted, sideways, upside-down; shuffled per letter
  angles: [-168, -102, -57, -21, 14, 46, 88, 129, 176],
  spin: 45, // deg/s extra turn kick as the cloud forms (was 95)
};
// Viscous, controlled motion: springs at or past critical damping (no
// overshoot), extra drag on every body (low inertia: letters stop where
// the forces stop), softer cursor push with a shorter reach.
const HOLD = { k: 62, zeta: 1.05 }; // slot spring while hovered (was zeta 0.86)
const HOME = { k: 190, zeta: 1.0 }; // return spring on leave (was 0.78)
const TURN = { k: 120, zeta: 0.9 }; // rotation spring (was 0.55)
const BODY = { gap: 1.2, k: 2400, damp: 75 }; // collision: px clearance, stiffness, normal damping (was 40)
const CURSOR = { radius: 10, k: 900, reach: 4, follow: 26, activity: 140, decay: 3.2 }; // push was k 1700, reach 6
const TORQUE = 0.3; // deg/s^2 per px/s of lateral motion (was 0.55)
const DRAG = 7; // per second: viscous drag on position and rotation velocity
const SUB = 3; // physics substeps per frame

const hash = (i, k) => {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export function initWordmark(el, { onClick } = {}) {
  const text = el.textContent;
  el.textContent = '';
  const chars = [...text].map((ch) => {
    const s = document.createElement('span');
    s.className = 'wm-char';
    s.textContent = ch;
    s.setAttribute('aria-hidden', 'true');
    el.appendChild(s);
    return s;
  });
  const n = chars.length;
  // per letter: layout (measured), body state and slot
  const L = chars.map(() => ({
    ox: 0, oy: 0, rad: 6, // original glyph centre, body radius
    x: 0, y: 0, r: 0, vx: 0, vy: 0, vr: 0, // offset from original, rotation
    cx: 0, cy: 0, cr: 0, spinDir: 1, // slot offset, resting angle
  }));

  function measure() {
    for (const c of chars) c.style.transform = '';
    const x0 = chars[0].offsetLeft;
    const y0 = chars[0].offsetTop;
    const fs = parseFloat(getComputedStyle(el).fontSize) || 16;
    const cap = fs * 0.72;
    const order = [...Array(n).keys()].sort((a, b) => hash(a, 9) - hash(b, 9));
    const angles = [...CLOUD.angles].sort((a, b) => hash(a, 7) - hash(b, 7));
    const ringN = n - 2;
    const a0 = hash(3, 8) * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      const i = order[k];
      const l = L[i];
      const w = chars[i].offsetWidth;
      const h = chars[i].offsetHeight;
      // glyph centre matches the rotation origin (style.css: 50% 55%)
      l.ox = chars[i].offsetLeft - x0 + w / 2;
      l.oy = chars[i].offsetTop - y0 + h * 0.55;
      l.rad = Math.max(w, cap) / 2 + BODY.gap;
      let sx, sy;
      if (k < 2) {
        const a = a0 + k * Math.PI + 0.4;
        sx = Math.cos(a) * CLOUD.inner;
        sy = Math.sin(a) * CLOUD.inner;
      } else {
        const j = k - 2;
        const a = a0 + (j / ringN) * Math.PI * 2 + (hash(i, 1) - 0.5) * 2 * CLOUD.angleJitter;
        const rr = CLOUD.outer + (hash(i, 2) - 0.5) * 2 * CLOUD.wobble;
        sx = Math.cos(a) * rr;
        sy = Math.sin(a) * rr;
      }
      l.cx = CLOUD.centre[0] + sx - l.ox;
      l.cy = CLOUD.centre[1] + sy * CLOUD.squash - l.oy;
      l.cr = angles[k % angles.length];
      l.spinDir = hash(i, 5) < 0.5 ? -1 : 1;
    }
  }

  let hovered = false;
  let px = -1e4, py = -1e4; // cursor, local px (smoothed)
  let pxT = -1e4, pyT = -1e4;
  let pvx = 0, pvy = 0; // cursor velocity
  let act = 0; // cursor activity 0..1: push strength, fades when the cursor stops
  let coll = 0; // collision strength, ramps in on hover so the word doesn't explode
  let formT = 9; // s since the cloud started forming
  let raf = 0;
  let last = 0;

  function step(dt) {
    const S = hovered ? HOLD : HOME;
    const c = 2 * S.zeta * Math.sqrt(S.k);
    const cr = 2 * TURN.zeta * Math.sqrt(TURN.k);
    const fx = new Float32Array(n);
    const fy = new Float32Array(n);
    const fr = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const l = L[i];
      const tx = hovered ? l.cx : 0;
      const ty = hovered ? l.cy : 0;
      fx[i] = S.k * (tx - l.x) - c * l.vx;
      fy[i] = S.k * (ty - l.y) - c * l.vy;
      fr[i] = TURN.k * ((hovered ? l.cr : 0) - l.r) - cr * l.vr;
      if (hovered) fr[i] += l.vx * TORQUE; // subtle turn while moving
    }

    if (hovered && coll > 0) {
      // While the cloud forms, letters cross paths on the way to their slots;
      // contacts only engage for letters that have (nearly) arrived, so
      // nothing is knocked outward mid-flight. After ~1.2 s contacts are
      // fully on everywhere (the cursor can push letters far from their slot).
      const formed = Math.min(1, Math.max(0, (formT - 0.8) / 0.5));
      const arr = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const l = L[i];
        arr[i] = Math.max(formed, Math.min(1, Math.max(0, 1 - Math.hypot(l.x - l.cx, l.y - l.cy) / 10)));
      }
      // letter-letter contacts: soft springs along the contact normal
      for (let i = 0; i < n; i++) {
        const a = L[i];
        const ax = a.ox + a.x, ay = a.oy + a.y;
        for (let j = i + 1; j < n; j++) {
          const b = L[j];
          const dx = b.ox + b.x - ax;
          const dy = b.oy + b.y - ay;
          const d = Math.hypot(dx, dy) || 1e-3;
          const over = a.rad + b.rad - d;
          if (over <= 0) continue;
          const nx = dx / d, ny = dy / d;
          const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          const f = (BODY.k * over - BODY.damp * Math.min(vn, 0)) * coll * Math.min(arr[i], arr[j]);
          fx[i] -= nx * f; fy[i] -= ny * f;
          fx[j] += nx * f; fy[j] += ny * f;
          // tangential slip makes bodies turn against each other a little
          const vt = (b.vx - a.vx) * -ny + (b.vy - a.vy) * nx;
          const g = 0.9 * Math.min(arr[i], arr[j]);
          fr[i] += vt * g; fr[j] -= vt * g;
        }
      }
      // cursor body: pushes whatever it touches, only while it's moving
      if (act > 0.001) {
        for (let i = 0; i < n; i++) {
          const l = L[i];
          const dx = l.ox + l.x - px;
          const dy = l.oy + l.y - py;
          const d = Math.hypot(dx, dy) || 1e-3;
          const over = CURSOR.radius + l.rad + CURSOR.reach - d;
          if (over <= 0) continue;
          const f = CURSOR.k * Math.min(over, CURSOR.reach * 2) * act;
          fx[i] += (dx / d) * f;
          fy[i] += (dy / d) * f;
          fr[i] += (pvx * -dy + pvy * dx) / d * 0.25; // glancing hits spin the letter
        }
      }
    }

    for (let i = 0; i < n; i++) {
      const l = L[i];
      fx[i] -= DRAG * l.vx; fy[i] -= DRAG * l.vy; fr[i] -= DRAG * l.vr; // viscosity
      l.vx += fx[i] * dt; l.x += l.vx * dt;
      l.vy += fy[i] * dt; l.y += l.vy * dt;
      l.vr += fr[i] * dt; l.r += l.vr * dt;
    }
  }

  function tick(now) {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    // smoothed cursor, its speed and activity
    const kf = 1 - Math.exp(-CURSOR.follow * dt);
    const nx = px + (pxT - px) * kf;
    const ny = py + (pyT - py) * kf;
    if (dt > 0) {
      pvx = (nx - px) / dt;
      pvy = (ny - py) / dt;
    }
    px = nx; py = ny;
    const target = Math.min(1, Math.hypot(pvx, pvy) / CURSOR.activity);
    act = target > act ? act + (target - act) * (1 - Math.exp(-14 * dt)) : act * Math.exp(-CURSOR.decay * dt);
    // contacts ease in over ~0.45 s: the letters start out overlapping in the
    // word, so full-strength contacts at once would fling them outward
    coll = hovered ? Math.min(1, coll + dt * 2.2) : 0;
    formT += dt;

    for (let s = 0; s < SUB; s++) step(dt / SUB);

    let energy = 0;
    let speed = 0;
    for (let i = 0; i < n; i++) {
      const l = L[i];
      const tx = hovered ? l.cx : 0, ty = hovered ? l.cy : 0, tr = hovered ? l.cr : 0;
      const v = Math.abs(l.vx) + Math.abs(l.vy) + Math.abs(l.vr) * 0.1;
      speed += v;
      energy += Math.abs(l.x - tx) + Math.abs(l.y - ty) + Math.abs(l.r - tr) * 0.1 + v;
      chars[i].style.transform = `translate(${l.x.toFixed(2)}px, ${l.y.toFixed(2)}px) rotate(${l.r.toFixed(2)}deg)`;
    }

    if (!hovered && energy < 0.05) {
      // fully reassembled: restore the exact original typography
      for (let i = 0; i < n; i++) {
        Object.assign(L[i], { x: 0, y: 0, r: 0, vx: 0, vy: 0, vr: 0 });
        chars[i].style.transform = '';
      }
      raf = 0;
      return;
    }
    // hovered, cursor still and cloud at rest: sleep until the next move.
    // Contacts can hold letters slightly off their slots, so rest is judged
    // by speed, not by distance to the slot.
    raf = hovered && speed < 0.05 && act < 0.002 && Math.abs(pxT - px) + Math.abs(pyT - py) < 0.05
      ? 0 : requestAnimationFrame(tick);
  }
  const kick = () => {
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  };
  const local = (e) => {
    const r = el.getBoundingClientRect();
    pxT = e.clientX - r.left;
    pyT = e.clientY - r.top;
  };

  el.addEventListener('pointerenter', (e) => {
    local(e);
    px = pxT; py = pyT; pvx = pvy = 0; act = 0;
    if (!hovered) {
      formT = 0;
      for (const l of L) l.vr += l.spinDir * CLOUD.spin * (0.6 + 0.4 * hash(l.ox, 6));
    }
    hovered = true;
    kick();
  });
  el.addEventListener('pointermove', (e) => { local(e); kick(); });
  el.addEventListener('pointerleave', () => { hovered = false; kick(); });
  el.addEventListener('click', (e) => { e.preventDefault(); onClick?.(); });

  measure();
  document.fonts?.ready.then(measure);
  window.addEventListener('resize', measure);
}
