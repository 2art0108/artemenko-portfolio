// Cursor water wake (both pages), shared by the grid and background shaders.
//
// The cursor path is lightly smoothed (so sharp turns become rounded arcs)
// and sampled 60 times a second into a history of 48 points (~0.8 s). Each
// point stores the cursor speed when it was recorded and its age. In the
// shaders, every path segment contributes:
//   envelope = weight * exp(-(distance / radius)^2)   (radius widens with age)
// The wake strength is the max envelope over all segments (continuous), and
// the wave phase and direction are a blend of all segments weighted by
// envelope^6, so there's no hard switch between segments at corners or on
// circular movement, and therefore no angular seams:
//   h = envelope * sin(distance * k - age * w - time)
// Waves run outward from the path and the wake widens as it ages, like the
// wake behind a boat. The grid shifts its line lookup along the ripple
// direction (lines bend, refracted), the background picks up a faint sheen.
// Faster movement gives stronger wakes; when the cursor stops, new points
// carry no weight and the old ones fade out with a smooth (smoothstep)
// curve, so the wake lingers a moment and then dissolves. Posters, the
// character and the text are untouched. Pixels outside the wake's bounding
// box skip the loop entirely, and the loop stops at the last live point.

import * as THREE from 'three';

export const RIPPLE_N = 48;
const RATE = 60; // samples per second
const SPREAD = 1.9; // wake widening per second of age (x radius)

export const RIPPLE_GLSL = /* glsl */ `
  #define RIP_N ${RIPPLE_N}
  uniform vec4 uRipPts[RIP_N]; // xy = device px, z = weight, w = age (s)
  uniform vec4 uRipBox;        // padded bounding box (device px)
  uniform float uRipActive, uRipTime, uRipRadius, uRipWave;
  uniform int uRipCount;       // live points (older ones carry no weight)
  // returns the ripple height (-1..1, weighted); dir = unit vector away from the path
  float ripple(vec2 p, out vec2 dir) {
    dir = vec2(0.0);
    if (uRipActive < 0.5 || p.x < uRipBox.x || p.y < uRipBox.y || p.x > uRipBox.z || p.y > uRipBox.w) return 0.0;
    float envMax = 0.0, sw = 0.0, sd = 0.0, sa = 0.0;
    vec2 sdir = vec2(0.0);
    for (int i = 0; i < RIP_N - 1; i++) {
      if (i + 1 >= uRipCount) break;
      vec4 a = uRipPts[i];
      vec4 b = uRipPts[i + 1];
      if (a.z + b.z <= 0.0) continue;
      vec2 ab = b.xy - a.xy;
      float s = clamp(dot(p - a.xy, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
      vec2 dv = p - (a.xy + ab * s);
      float d = length(dv);
      float age = mix(a.w, b.w, s);
      float r = uRipRadius * (0.55 + age * ${SPREAD.toFixed(2)});
      float q = d / r;
      if (q > 3.2) continue; // negligible
      float env = mix(a.z, b.z, s) * exp(-q * q);
      envMax = max(envMax, env);
      float e2 = env * env;
      float wt = e2 * e2 * e2 + 1e-12;
      sw += wt;
      sd += wt * d;
      sa += wt * age;
      sdir += wt * (d > 0.01 ? dv / d : vec2(0.0));
    }
    if (envMax <= 0.0) return 0.0;
    float d = sd / sw;
    float age = sa / sw;
    float l = length(sdir);
    dir = l > 1e-6 ? sdir / l : vec2(0.0);
    return envMax * sin(d * uRipWave - age * 13.0 - uRipTime * 2.2);
  }
`;

export function createRipple(cfg) {
  const pts = Array.from({ length: RIPPLE_N }, () => new THREE.Vector4(0, 0, 0, 99));
  const base = new Float32Array(RIPPLE_N); // weight at recording time
  const uniforms = {
    uRipPts: { value: pts },
    uRipBox: { value: new THREE.Vector4() },
    uRipActive: { value: 0 },
    uRipCount: { value: 0 },
    uRipTime: { value: 0 },
    uRipRadius: { value: cfg.radius },
    uRipWave: { value: (Math.PI * 2) / cfg.wavelength },
  };
  const head = new THREE.Vector2(); // smoothed cursor (device px)
  let acc = 0;
  let speed = 0; // smoothed CSS px / s
  let live = false;
  let gain = 1; // eased: 0 while suppressed (project modal open), back to 1 after

  return {
    uniforms,
    // x, y: cursor in device px (origin bottom-left); seen: a real pointer move happened;
    // suppress: no wake (project modal open): new points carry no weight and the
    // existing wake fades out, then fades back in smoothly afterwards
    update(dt, t, x, y, pr, seen, suppress = false) {
      uniforms.uRipTime.value = t;
      uniforms.uRipRadius.value = cfg.radius * pr;
      uniforms.uRipWave.value = (Math.PI * 2) / (cfg.wavelength * pr);
      if (!seen) return;
      if (!live) { live = true; head.set(x, y); }
      // follow the cursor with a short lag: corners become arcs
      const k = 1 - Math.exp(-cfg.follow * dt);
      const hx = head.x + (x - head.x) * k;
      const hy = head.y + (y - head.y) * k;
      const moved = Math.hypot(hx - head.x, hy - head.y) / pr;
      head.set(hx, hy);
      speed += (moved / Math.max(dt, 1e-3) - speed) * (1 - Math.exp(-cfg.speedEase * dt));
      gain += ((suppress ? 0 : 1) - gain) * (1 - Math.exp(-cfg.dragFade * dt));
      const wNow = suppress ? 0 : Math.min(1, speed / cfg.speedRef);

      // age everything; record a new point every 1/RATE s
      for (let i = 0; i < RIPPLE_N; i++) pts[i].w += dt;
      acc += dt;
      if (acc >= 1 / RATE) {
        acc = Math.min(acc - 1 / RATE, 1 / RATE);
        for (let i = RIPPLE_N - 1; i > 1; i--) { pts[i].copy(pts[i - 1]); base[i] = base[i - 1]; }
        pts[1].set(hx, hy, 0, 0);
        base[1] = wNow;
      }
      // point 0 rides the (smoothed) cursor, so the wake starts right at it
      pts[0].set(hx, hy, 0, 0);
      base[0] = wNow;

      let count = 0;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < RIPPLE_N; i++) {
        // smooth fade: holds a moment, then dissolves (1 - smoothstep)
        const u = Math.min(1, pts[i].w / cfg.life);
        const w = base[i] * (1 - u * u * (3 - 2 * u)) * cfg.strength * gain;
        pts[i].z = w < 0.003 ? 0 : w;
        if (pts[i].z > 0) {
          count = i + 2; // segment i..i+1 still matters
          x0 = Math.min(x0, pts[i].x); y0 = Math.min(y0, pts[i].y);
          x1 = Math.max(x1, pts[i].x); y1 = Math.max(y1, pts[i].y);
        }
      }
      uniforms.uRipCount.value = Math.min(count, RIPPLE_N);
      uniforms.uRipActive.value = count > 0 ? 1 : 0;
      if (count > 0) {
        const pad = cfg.radius * pr * (0.55 + cfg.life * SPREAD) * 3.2;
        uniforms.uRipBox.value.set(x0 - pad, y0 - pad, x1 + pad, y1 + pad);
      }
    },
  };
}
