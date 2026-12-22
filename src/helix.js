// Poster helix orbiting the character.
//
// Layout: posters are spread over the unrolled cylinder (angle x height) as a
// loose, staggered checkerboard: a golden-ratio seed (well spread, no rows),
// stable hashed jitter, then a short relaxation that evens out the gaps on
// the wrapped surface. The result is balanced but irregular: no diagonal
// lattice lines, no repeating rows, and small natural variations in
// horizontal and vertical spacing. It is computed once at start-up, so the
// offsets are fixed (no jitter in motion).
//
// Motion: one shared `phase` drives a rotation (revolutionsPerPhase) and an
// independent rise (risePerPhase); every poster travels the same steep
// helical path and the whole gallery moves as one rigid body. Height wraps
// by exactly the layout height; each poster keeps its own angle, so
// recycling preserves spacing and trajectory. It happens well outside the
// frame, and posters also shrink away near the wrap, inside the optics.
//
// Focus rotation: the rigid motion alone would keep some projects at the
// back for many cycles (each height cycle turns the gallery 0.93 rev, so a
// poster's equator crossing drifts only -24 deg per cycle). Slots therefore
// pick their project when they wrap (hidden: shrunk to nothing). A slot whose
// next equator crossing faces the camera takes the project that has waited
// longest for the front, so all projects reach the focal area in turn; any
// other slot takes the least recently used project. A slot never shows the
// same project as one of its nearest layout neighbours (the layout is rigid,
// so neighbours never change), and duplicates are pushed as far apart as
// possible: the motion is a rigid translation of the wrapped surface, so a
// copy placed half a turn and half a loop away stays opposite (top-front vs
// bottom-back) for as long as both are shown. Geometry, spacing and motion
// are untouched.
//
// Envelope: the spiral follows an ellipsoid-like profile that narrows toward
// top and bottom. A single damped spring driven by |scroll velocity| morphs
// it: wider equator, compressed height, stronger taper -> more spherical.
//
// Bending: posters rest flat. Scroll velocity drives a damped spring per
// poster; its value lightly curls/bows the surface in the vertex shader
// (secondary to the envelope deformation).
//
// Orientation: posters ride the orbit facing outward, with natural
// perspective rotation and foreshortening. Each frame the poster's normal is
// tested against the direction to the camera; when it turns away, the poster
// is turned 180 deg about its own vertical axis (yaw + pi, pitch and roll
// negated = the identical plane). The switch happens exactly at edge-on, when
// the poster is a line on screen, so it is invisible in either scroll
// direction, and the art is always seen from its front, never mirrored. The
// bend's depth offsets are mirrored too (uSide), so the curved surface is the
// same shape in world space before and after.
//
// Performance: one DoubleSide mesh per poster (DoubleSide only so a bent
// poster never loses a sliver while edge-on), low-segment geometry, no
// allocations in update().

import * as THREE from 'three';

const TAU = Math.PI * 2;

// Flat plane with UVs cropped ("object-fit: cover") to a new aspect.
function posterGeometry(width, height, texAspect) {
  const geo = new THREE.PlaneGeometry(width, height, 14, 6);
  const aspect = width / height;
  const su = aspect < texAspect ? aspect / texAspect : 1;
  const sv = aspect > texAspect ? texAspect / aspect : 1;
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * su, 0.5 + (uv.getY(i) - 0.5) * sv);
  }
  return geo;
}

function bendMaterial(map, uniforms) {
  const mat = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, toneMapped: false });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        uniform float uCurl;
        uniform float uCup;
        uniform float uSide;
        uniform vec2 uHalf;
        varying float vViewDepth;
        varying vec2 vWorldXY;`)
      .replace('#include <begin_vertex>', /* glsl */ `
        vec3 transformed = vec3(position);
        vec2 n = transformed.xy / uHalf;            // -1..1 across the poster
        // depth offsets are mirrored when the poster is flipped (uSide = -1),
        // so the bent surface keeps its world-space shape
        // Horizontal curl: wrap onto an arc of curvature uCurl (length-preserving).
        if (abs(uCurl) > 1e-4) {
          float a = transformed.x * uCurl;
          transformed.z += uSide * (cos(a) - 1.0) / uCurl;
          transformed.x = sin(a) / uCurl;
        }
        // Vertical bow: top & bottom edges fall back.
        transformed.z -= uSide * uCup * n.y * n.y;
        // Side edges trail behind the direction of travel, like paper in air.
        transformed.y -= uCup * 0.35 * n.x * n.x;
      `)
      .replace('#include <project_vertex>', '#include <project_vertex>\n        vViewDepth = -mvPosition.z; // per-vertex distance along the view axis\n        vWorldXY = (modelMatrix * vec4(transformed, 1.0)).xy; // scene light (world position)');
  };
  mat.onBeforeCompile = ((prev) => (shader) => {
    prev(shader);
    // About transition: posters break up into blocks (hashed per block,
    // biased top-down) and disappear; uDissolve 0 = intact, 1 = gone
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDissolve;\nuniform vec4 uShade;\nuniform vec2 uBlur;\nuniform vec4 uLight;\nuniform vec2 uLightAxis;\nvarying float vViewDepth;\nvarying vec2 vWorldXY;')
      .replace('#include <map_fragment>', /* glsl */ `
        if (uDissolve > 0.0) {
          vec2 blk = floor(vMapUv * vec2(34.0, 48.0));
          float h = fract(sin(dot(blk, vec2(127.1, 311.7))) * 43758.5453);
          if (h * 0.7 + (1.0 - vMapUv.y) * 0.3 < uDissolve) discard;
        }
        // Depth: 0 at the front of the helix, 1 at the back (view depth
        // between uShade.x and uShade.y).
        float dk = clamp((vViewDepth - uShade.x) / max(uShade.y - uShade.x, 1e-3), 0.0, 1.0);
        // Depth blur: 4 taps around the pixel, both spread and mip bias grow
        // with depth from uBlur.x; at the front the bias is 0 and the taps
        // collapse onto the pixel, so foreground posters stay fully sharp.
        float bl = smoothstep(uBlur.x, 1.0, dk) * uBlur.y; // mip bias (levels)
        vec2 tx = exp2(bl) * 0.6 / vec2(textureSize(map, 0)) * step(1e-3, bl);
        vec4 sampledDiffuseColor = 0.25 * (
          texture2D(map, vMapUv + vec2(-tx.x, -tx.y), bl) + texture2D(map, vMapUv + vec2(tx.x, -tx.y), bl) +
          texture2D(map, vMapUv + vec2(-tx.x, tx.y), bl) + texture2D(map, vMapUv + vec2(tx.x, tx.y), bl));
        diffuseColor *= sampledDiffuseColor;
        // Depth shading: multiply-darken (hue and contrast ratios intact);
        // the foreground (below uShade.w) is untouched.
        diffuseColor.rgb *= mix(1.0, uShade.z, smoothstep(uShade.w, 1.0, dk));
        // Scene light (CONFIG.light.posters): brightness follows the poster's
        // world position along the light axis, per pixel, so a poster moves
        // smoothly from the upper-right key into the shadowed left (and one
        // that straddles the boundary shades across its own surface).
        float wl = smoothstep(uLight.z, uLight.w, dot(vWorldXY, uLightAxis));
        diffuseColor.rgb *= mix(uLight.x, uLight.y, wl);`)
      // Posters write alpha 0 into the scene target (opaque, so no blending):
      // the optics pass reads it as a mask and keeps the cursor ripple off
      // the posters. Anything in front of a poster (the character) writes 1.
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n        gl_FragColor.a = 0.0;');
  })(mat.onBeforeCompile);
  mat.customProgramCacheKey = () => 'poster-bend';
  return mat;
}

// Even-but-irregular points on a wrapped W x H surface (torus). Deterministic.
function scatterLayout(count, W, H, L, hash) {
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  const golden = 0.6180339887;
  const cell = Math.sqrt((W * H) / count); // mean spacing
  for (let i = 0; i < count; i++) {
    xs[i] = (((i * golden + (hash(i, 11) - 0.5) * L.seedJitter / count * 2) % 1) + 1) % 1 * W;
    ys[i] = (((i + 0.5) / count + (hash(i, 12) - 0.5) * L.seedJitter / count) % 1 + 1) % 1 * H;
  }
  // relaxation: soft repulsion inside ~one hex spacing, measured on the torus
  // (y distances weighted, since posters are taller than they are wide)
  const reach = cell * 1.07;
  const k = L.yWeight;
  const dx = new Float64Array(count);
  const dy = new Float64Array(count);
  for (let it = 0; it < L.relax; it++) {
    dx.fill(0); dy.fill(0);
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        let ax = xs[j] - xs[i]; ax -= W * Math.round(ax / W);
        let ay = ys[j] - ys[i]; ay -= H * Math.round(ay / H);
        const d = Math.hypot(ax, ay * k);
        if (d >= reach || d < 1e-6) continue;
        const push = (reach - d) / d * 0.25;
        dx[i] -= ax * push; dy[i] -= ay * push;
        dx[j] += ax * push; dy[j] += ay * push;
      }
    }
    for (let i = 0; i < count; i++) {
      xs[i] = ((xs[i] + dx[i]) % W + W) % W;
      ys[i] = ((ys[i] + dy[i]) % H + H) % H;
    }
  }
  // a touch of stable irregularity on top, so it never settles into a lattice
  for (let i = 0; i < count; i++) {
    xs[i] += (hash(i, 13) - 0.5) * cell * L.finalJitter;
    ys[i] += (hash(i, 14) - 0.5) * cell * L.finalJitter;
  }
  return { xs, ys };
}

export function createHelix(cfg, posters, light) {
  const group = new THREE.Group();
  const items = [];
  const B = cfg.bend;
  const O = cfg.offsets;
  const count = cfg.count;
  const height = cfg.height;
  // deterministic per-poster hash in [0, 1)
  const hash = (i, k) => {
    const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const circumference = TAU * cfg.radius;
  const SH = cfg.shade;
  const uShade = { value: new THREE.Vector4(0, 1, SH.back, SH.start) };
  const uBlur = { value: new THREE.Vector2(SH.blurStart, SH.blur) };
  const LP = light.posters;
  const uLight = { value: new THREE.Vector4(LP.left, LP.right, LP.from, LP.to) };
  const uLightAxis = { value: new THREE.Vector2(...LP.axis).normalize() };
  const layout = scatterLayout(count, circumference, height, cfg.layout, hash);

  // slot frame for a project: per-slot size class and aspect variation
  // (hashed, stable), applied to the project's own aspect
  function frame(i, p) {
    const k = Math.floor(hash(i, 5) * 3);
    let aspect = p.aspect;
    if (!p.fixedAspect && hash(i, 1) < 0.4) { // real covers are never re-cropped
      aspect = THREE.MathUtils.clamp(p.aspect * (1 + (hash(i, 2) * 2 - 1) * cfg.aspectVariation), 0.5, 1.8);
    }
    const size = cfg.size * O.scale[k];
    return { w: size * Math.sqrt(aspect), h: size / Math.sqrt(aspect) };
  }

  for (let i = 0; i < count; i++) {
    const uniforms = {
      uCurl: { value: 0 },
      uCup: { value: 0 },
      uSide: { value: 1 },
      uHalf: { value: new THREE.Vector2(0.5, 0.5) },
      uDissolve: { value: 0 },
      uShade, // shared: (near depth, far depth, back brightness, start)
      uBlur, // shared: (blur start depth, max mip bias)
      uLight, // shared: (left brightness, right brightness, ramp from, ramp to)
      uLightAxis, // shared: world-space light axis (xy)
    };
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), bendMaterial(posters[0].texture, uniforms));
    group.add(mesh);

    const stiffness = THREE.MathUtils.lerp(B.stiffness[0], B.stiffness[1], hash(i, 3));
    items.push({
      mesh,
      poster: -1, // index into the posters array (project data); set by assign()
      uniforms,
      theta0: layout.xs[i] / cfg.radius, // fixed angle on the cylinder
      y0: layout.ys[i] - height / 2, // fixed height in the loop
      yl: NaN, // last wrapped height (wrap detection)
      radius: cfg.radius + (hash(i, 6) * 2 - 1) * O.radius,
      flutter: hash(i, 4) * TAU,
      hover: 0, // 0..1, eased by the hover controller
      dissolveDelay: hash(i, 7), // stagger for the About dissolve
      tx: 1, ty: 0, speed: 1, // on-screen direction of travel along the helix (unit), for the hover shift
      my: 0,
      halfW: 0.5,
      halfH: 0.5,
      spring: { x: 0, v: 0, k: stiffness, c: 2 * B.damping * Math.sqrt(stiffness) },
    });
  }

  // ---- focus rotation (see header) ----
  const F = cfg.focus;
  const P = posters.length;
  // nearest layout neighbours on the wrapped surface (fixed: rigid motion)
  const neighbours = items.map((_, i) => items.map((__, j) => {
    let ax = layout.xs[j] - layout.xs[i]; ax -= circumference * Math.round(ax / circumference);
    let ay = layout.ys[j] - layout.ys[i]; ay -= height * Math.round(ay / height);
    return { j, d: Math.hypot(ax, ay) };
  }).filter((n) => n.j !== i).sort((a, b) => a.d - b.d).slice(0, F.neighbours).map((n) => n.j));
  const lastFront = new Float64Array(P).map((_, p) => p - P); // older = waited longer; ties -> project order
  const lastUsed = new Float64Array(P).map((_, p) => p - P);
  let seq = 0;
  const focus = { log: [] }; // recent front assignments, for checking from devtools

  function setPoster(it, i, pi) {
    const p = posters[pi];
    const { w, h } = frame(i, p);
    it.mesh.geometry.dispose();
    it.mesh.geometry = posterGeometry(w, h, p.aspect);
    it.mesh.material.map = p.texture;
    it.uniforms.uHalf.value.set(w / 2, h / 2);
    it.halfW = w / 2;
    it.halfH = h / 2;
    it.poster = pi;
  }
  // front-bound = the slot's next equator crossing (in the direction of
  // travel) faces the camera
  // Separation of two slots on the wrapped surface, normalised per axis
  // (half a turn, half the loop height), with height weighted more: the
  // visible band is only ~half the loop, so a copy half a loop away is never
  // on screen together with the other, while one half a turn away at the
  // same height shows through the middle. Maximum = exactly opposite. The
  // motion is a rigid translation of that surface, so a pair's separation
  // never changes: opposite slots stay "one top-front, one bottom-back".
  const sep = items.map((_, i) => items.map((__, j) => {
    let ax = layout.xs[j] - layout.xs[i]; ax -= circumference * Math.round(ax / circumference);
    let ay = layout.ys[j] - layout.ys[i]; ay -= height * Math.round(ay / height);
    return Math.hypot(ax / (circumference / 2), F.heightWeight * ay / (height / 2));
  }));
  // how far slot i would be from the nearest other copy of project p
  // (99 = no other copy)
  function spread(i, p) {
    let m = 99;
    for (let j = 0; j < items.length; j++) if (j !== i && items[j].poster === p) m = Math.min(m, sep[i][j]);
    return m;
  }
  function assign(i, front) {
    const banned = new Set(neighbours[i].map((j) => items[j].poster));
    const cands = [];
    for (let p = 0; p < P; p++) if (!banned.has(p)) cands.push(p);
    let best = -1;
    if (front) {
      // among the few projects that have waited longest for the front, the
      // one whose other copy is farthest away
      cands.sort((a, b) => lastFront[a] - lastFront[b]);
      for (const p of cands.slice(0, F.choice)) if (best < 0 || spread(i, p) > spread(i, best) + 1e-6) best = p;
    } else {
      // the project whose other copy is farthest away (unused ones first);
      // ties -> least recently used
      for (const p of cands) {
        if (best < 0) { best = p; continue; }
        const d = spread(i, p) - spread(i, best);
        if (d > 0.05 || (d > -0.05 && lastUsed[p] < lastUsed[best])) best = p;
      }
    }
    if (best < 0) best = items[i].poster >= 0 ? items[i].poster : 0; // (never: P > neighbours)
    seq++;
    lastUsed[best] = seq;
    if (front) { lastFront[best] = seq; focus.log.push(best); if (focus.log.length > 64) focus.log.shift(); }
    setPoster(items[i], i, best);
  }
  const spinPerPhaseF = cfg.revolutionsPerPhase * TAU;
  const frontBound = (theta, dy, dir) => Math.cos(theta + dir * spinPerPhaseF * dy / cfg.risePerPhase) > F.threshold;
  // initial assignment, soonest equator crossing first, so the opening
  // projects come to the front in order
  {
    const dyUp = (it) => (((-it.y0) % height) + height) % height;
    const order = items.map((it, i) => i).sort((a, b) => dyUp(items[a]) - dyUp(items[b]));
    const fb = items.map((it) => frontBound(it.theta0, dyUp(it), 1));
    for (const i of order) assign(i, fb[i]);
    // Then spread the opening duplicates: swap projects between two slots of
    // the same kind (front-bound with front-bound, so the same projects still
    // come to the front first) whenever that lowers the closeness penalty
    // (sum of 1/sep^2 over duplicate pairs) and keeps neighbours distinct.
    const penalty = () => {
      let t = 0;
      for (let a = 0; a < count; a++) for (let b = a + 1; b < count; b++) {
        if (items[a].poster === items[b].poster) t += 1 / Math.max(1e-3, sep[a][b] * sep[a][b]);
      }
      return t;
    };
    const clashes = (i) => neighbours[i].some((j) => items[j].poster === items[i].poster);
    let cur = penalty();
    for (let pass = 0, improved = true; improved && pass < 8; pass++) {
      improved = false;
      for (let a = 0; a < count; a++) for (let b = a + 1; b < count; b++) {
        if (fb[a] !== fb[b] || items[a].poster === items[b].poster) continue;
        const pa = items[a].poster, pb = items[b].poster;
        items[a].poster = pb; items[b].poster = pa;
        const ok = !clashes(a) && !clashes(b) && !neighbours[a].some(clashes) && !neighbours[b].some(clashes);
        const next = ok ? penalty() : Infinity;
        if (next < cur - 1e-9) { cur = next; improved = true; } else { items[a].poster = pa; items[b].poster = pb; }
      }
    }
    items.forEach((it, i) => setPoster(it, i, it.poster)); // apply the final frames / textures
  }

  const spinPerPhase = cfg.revolutionsPerPhase * TAU;
  const halfH = height / 2;
  const { front, back } = cfg.depthScale;
  const E = cfg.envelope;
  const env = { x: 0, v: 0, c: 2 * E.damping * Math.sqrt(E.stiffness) };
  let fit = { x: 1, z: 1, size: 1 }; // responsive shape (src/responsive.js): width, depth, poster size

  return {
    object: group,
    get envelope() { return env.x; }, // 0 = idle shape, 1 = fast shape
    meshes: items.map((it) => it.mesh),
    items,
    focus,
    setFit(f) { fit = f; },
    // About transition: 0 = all posters intact, 1 = all dissolved (hidden)
    setDissolve(m) {
      group.visible = m < 1;
      for (const it of items) {
        it.uniforms.uDissolve.value = Math.min(1, Math.max(0, m * 1.6 - it.dissolveDelay * 0.6)) * 1.01;
      }
    },
    // velocity = scroll speed above idle (signed)
    // camPos: camera position in helix space (the group is never rotated)
    update(phase, velocity, t, dt, camPos) {
      const lean = THREE.MathUtils.clamp(velocity * 0.94, -0.3, 0.3); // 1.4 / 1.22^2: same lean at the faster scroll
      const target = Math.tanh(velocity / B.velocityRef);
      const spin = phase * spinPerPhase;
      const rise = phase * cfg.risePerPhase;

      // Envelope spring (direction-independent), then this frame's shape.
      env.v += (E.stiffness * (Math.tanh(Math.abs(velocity) / E.velocityRef) - env.x) - env.c * env.v) * dt;
      env.x += env.v * dt;
      const m = env.x;
      const radiusScale = 1 + (E.fast.radius - 1) * m;
      const heightScale = 1 + (E.fast.height - 1) * m;
      const ry = E.radiusY * (1 + (E.fast.radiusY - 1) * m);
      const invRy2 = 1 / (ry * ry);
      // Depth-shading range: front and back of the current (widened) cylinder
      // as seen from the camera, so it follows the envelope and camera moves.
      const camAxis = Math.hypot(camPos.x, camPos.z);
      const reach = (cfg.radius + O.radius) * radiusScale * fit.z;
      uShade.value.set(camAxis - reach, camAxis + reach, SH.back, SH.start);

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // position on the spiral + shared rise, wrapped into [-halfH, halfH)
        let yl = (it.y0 + rise + halfH) % height;
        if (yl < 0) yl += height;
        yl -= halfH;
        const theta = it.theta0 + spin;
        // wrapped since last frame (a jump of about the loop height, while
        // the slot is shrunk to nothing): pick its next project
        if (Math.abs(yl - it.yl) > halfH) {
          const dir = yl < it.yl ? 1 : -1; // 1: left the top, re-entered at the bottom
          assign(i, frontBound(theta, -dir * yl, dir)); // distance to the equator ahead
        }
        it.yl = yl;
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        const f = it.flutter;
        const y = yl * heightScale;
        // shrink to nothing just before the wrap point (top and bottom)
        const ek = Math.min(1, (halfH - Math.abs(yl)) / cfg.recycleFade);
        const edge = ek * ek * (3 - 2 * ek);
        // ellipsoidal profile + its slope (so posters lean with the surface)
        const q = Math.max(E.minScale * E.minScale, 1 - E.taper * y * y * invRy2);
        const sq = Math.sqrt(q);
        const r0 = it.radius * radiusScale;
        const r = r0 * sq;
        const slope = (-r0 * E.taper * y * invRy2) / sq; // dr/dy
        const px = s * r * fit.x;
        const pz = c * r * fit.z;
        it.mesh.position.set(px, y, pz);
        // Orbital orientation: facing outward along the trajectory.
        const pitch = Math.atan(slope) * E.tilt + Math.sin(t * 0.45 + f) * 0.04 - lean;
        const yaw = theta + Math.sin(t * 0.3 + f) * 0.05;
        const roll = Math.cos(t * 0.38 + f) * 0.03;
        // Normal of that orientation (YXZ: Ry * Rx * (0,0,1); roll doesn't
        // move it) against the direction to the camera. Facing away -> flip
        // about the local vertical axis; the sign change happens at edge-on.
        const cp = Math.cos(pitch);
        const facing = cp * Math.sin(yaw) * (camPos.x - px)
          - Math.sin(pitch) * (camPos.y - y)
          + cp * Math.cos(yaw) * (camPos.z - pz);
        if (facing >= 0) {
          it.mesh.rotation.set(pitch, yaw, roll, 'YXZ');
          it.uniforms.uSide.value = 1;
        } else {
          it.mesh.rotation.set(-pitch, yaw + Math.PI, -roll, 'YXZ');
          it.uniforms.uSide.value = -1;
        }
        // Screen direction of travel per unit phase (x from the spin, y from
        // the rise), normalised. Hover uses it to shift the scene along it.
        const dx = c * r * fit.x * spinPerPhase;
        const dyp = cfg.risePerPhase * heightScale;
        const dl = 1 / Math.hypot(dx, dyp);
        it.speed = 1 / dl; // world units (x/y) travelled per unit phase
        it.tx = dx * dl;
        it.ty = dyp * dl;
        // Shrink posters as they swing toward the camera, grow them behind.
        it.mesh.scale.setScalar((back + (front - back) * (c + 1) * 0.5) * (1 + cfg.hoverScale * it.hover) * edge * fit.size);

        // Damped spring toward the velocity-driven bend (semi-implicit Euler).
        const sp = it.spring;
        sp.v += (sp.k * (target - sp.x) - sp.c * sp.v) * dt;
        sp.x += sp.v * dt;
        it.uniforms.uCurl.value = sp.x * B.curvature;
        it.uniforms.uCup.value = sp.x * B.cup;
      }
    },
  };
}
