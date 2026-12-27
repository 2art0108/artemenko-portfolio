import * as THREE from 'three';

import { CONFIG } from './config.js';
import { createPosterTextures } from './posters.js';
import { createHelix } from './helix.js';
import { createGrid } from './grid.js';
import { createCharacter } from './character.js';
import { createStudioEnvironment } from './studio.js';
import { createOpticsMaterial } from './optics.js';
import { createAmbientAudio } from './audio.js';
import { initSoundWave } from './soundwave.js';
import { createTheme } from './theme.js';
import { initWordmark } from './wordmark.js';
import { initScramble, setScrambleText } from './scramble.js';
import { createPosterHover } from './hover.js';
import { createBackground } from './background.js';
import { createAbout } from './about.js';
import { createContact } from './contact.js';
import { initContactMenu } from './contactMenu.js';
import { createRipple } from './ripple.js';
import { initIntro } from './intro.js';
import { createProjectModal } from './modal.js';
import { computeLayout } from './responsive.js';

// ---------- Renderer / scene ----------
const canvas = document.getElementById('scene');
// No canvas MSAA: the scene renders into an offscreen MSAA target instead,
// and the canvas only receives the single full-screen optics pass.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight); // pixel ratio: resize() (budgeted)
renderer.toneMapping = THREE.NoToneMapping; // background colours stay exact

const scene = new THREE.Scene();
scene.background = new THREE.Color(CONFIG.background.edge);
scene.fog = new THREE.Fog(CONFIG.background.edge, CONFIG.fog.near, CONFIG.fog.far);

// studio HDR environment: subtle softbox reflections on the character's PBR
// material (the character is the only lit object in this scene)
scene.environment = createStudioEnvironment(renderer, CONFIG.character.lights.studio);
scene.environmentIntensity = CONFIG.character.lights.environment;

const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 0, CONFIG.camera.distance);

// Character lighting, cinematic studio rig (the character is the only lit
// object in this scene): one directional key from high camera-right and off
// the camera axis (modelling instead of flat frontal light), a subtle cool
// fill on the shadow side, soft rims from behind that trace the silhouette
// against the dark background, and only a trace of ambient so blacks stay deep.
{
  const L = CONFIG.character.lights;
  scene.add(new THREE.HemisphereLight(L.hemi.sky, L.hemi.ground, L.hemi.intensity));
  for (const k of ['key', 'fill', 'rimL', 'rimR']) {
    const l = new THREE.DirectionalLight(L[k].color, L[k].intensity);
    l.position.set(...L[k].position);
    scene.add(l);
  }
}

// ---------- Content ----------
const ripple = createRipple(CONFIG.ripple);
const grid = createGrid(CONFIG.grid);
scene.add(grid.object);
const background = createBackground(CONFIG.background, CONFIG.about);
scene.add(background.object);

const posters = createPosterTextures(renderer);
const helix = createHelix(CONFIG.helix, posters, CONFIG.light);
scene.add(helix.object);

let character = null;
createCharacter(CONFIG.character, renderer).then((c) => {
  character = c;
  scene.add(c.object);
});
// Intro plays on page load; it exits once the word has assembled and the
// helix has rendered (the character streams in when ready).
const intro = initIntro(document.getElementById('loader'));
requestAnimationFrame(() => requestAnimationFrame(() => intro.ready()));

// ---------- Post-processing ----------
// Scene -> sRGB 8-bit MSAA target with mipmaps -> optics quad -> canvas.
// (sRGB storage avoids banding without the cost of a half-float target;
// the mip chain is what the edge blur samples.)
const sceneTarget = new THREE.WebGLRenderTarget(1, 1, {
  samples: CONFIG.render.msaa,
  colorSpace: THREE.SRGBColorSpace,
  generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter,
  magFilter: THREE.LinearFilter,
});
// About / Contact text: same camera, own layer at the canvas resolution
const textScene = new THREE.Scene();
const textTarget = new THREE.WebGLRenderTarget(1, 1, {
  colorSpace: THREE.SRGBColorSpace,
  depthBuffer: false,
  generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter,
  magFilter: THREE.LinearFilter,
});
const optics = createOpticsMaterial(CONFIG.optics, ripple.uniforms, CONFIG.ripple, CONFIG.light);
optics.uniforms.tDiffuse.value = sceneTarget.texture;
optics.uniforms.tText.value = textTarget.texture;
const postScene = new THREE.Scene();
const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), optics);
quad.frustumCulled = false;
postScene.add(quad);

// Pixel ratio = device ratio capped at maxPixelRatio, then capped so the
// scene target never exceeds CONFIG.render.maxPixels (large / high-DPI
// displays), times the adaptive render scale (see the governor below).
let renderScale = 1;
let redraw = 0; // frames to draw even while the scene is frozen (a resize clears the canvas)
function pixelRatio(w, h) {
  const R = CONFIG.render;
  let pr = Math.min(window.devicePixelRatio, w <= 992 ? R.maxPixelRatioSmall : R.maxPixelRatio);
  if (R.maxPixels) pr = Math.min(pr, Math.sqrt(R.maxPixels / (w * h)));
  return Math.max(0.5, pr * renderScale);
}
// The canvas and the text layer use the display's own density (never lowered by
// the governor); only the 3D scene target is budgeted by pixelRatio().
function canvasRatio(w, h) {
  const R = CONFIG.render;
  return Math.max(1, Math.min(window.devicePixelRatio, w < 660 ? R.canvasRatioPhone : R.canvasRatio, Math.sqrt(R.canvasMaxPixels / (w * h))));
}
const measureLayout = (w, h) => ({ ...computeLayout(w, h, CONFIG), pr: canvasRatio(w, h) });
let layout = measureLayout(window.innerWidth, window.innerHeight); // src/responsive.js
let onLayout = null; // set once the pages exist
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  if (w !== layout.w || h !== layout.h || canvasRatio(w, h) !== layout.pr) {
    layout = measureLayout(w, h);
    onLayout?.();
  }
  helix.setFit(layout.helix);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (renderer.getPixelRatio() !== layout.pr) renderer.setPixelRatio(layout.pr);
  renderer.setSize(w, h);
  textTarget.setSize(Math.round(w * layout.pr), Math.round(h * layout.pr));
  const pr = pixelRatio(w, h);
  optics.uniforms.uTextLod.value = Math.log2(layout.pr / pr);
  background.setSize(w * pr * CONFIG.render.backgroundScale, h * pr * CONFIG.render.backgroundScale);
  redraw = 2;
  sceneTarget.setSize(Math.round(w * pr), Math.round(h * pr));
  optics.uniforms.uResolution.value.set(w * pr, h * pr);
  optics.uniforms.uRipAmp.value = CONFIG.ripple.amp * pr;
  grid.setResolution(w * pr, h * pr);
  background.setAspect(w / h);
}
window.addEventListener('resize', resize);
resize();

// ---------- Input: scroll physics ----------
// velocity = idle + boost. The wheel injects boost (either sign); boost decays
// exponentially back to zero, and velocity eases toward its target for inertia.
const M = CONFIG.motion;
let boost = 0;
let velocity = M.idleSpeed;
let phase = 0;

window.addEventListener('wheel', (e) => {
  e.preventDefault();
  const scale = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? window.innerHeight : 1;
  if (about.wheel(e.deltaY * scale)) return; // About has its own finite scroll
  if (page === 'contact' || modal.isOpen) return; // Contact has no scroll; the open modal freezes the gallery
  boost += e.deltaY * scale * M.wheelSensitivity;
  boost = THREE.MathUtils.clamp(boost, -M.maxBoost, M.maxBoost);
  hover.release(); // scroll always wins over poster focus
}, { passive: false });

// Touch: a finger on the scene drags the gallery (or the About text) with it,
// vertically or horizontally, whichever it starts with; `drag.px` collects the
// movement and frame() turns it into velocity, so letting go keeps the
// momentum. Holding still stops the coast. A press that never becomes a drag
// is a tap (hover.js).
const drag = { id: null, x: 0, y: 0, axis: '', px: 0 };
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || drag.id !== null || modal.isOpen) return;
  drag.id = e.pointerId; drag.x = e.clientX; drag.y = e.clientY; drag.axis = ''; drag.px = 0;
});
window.addEventListener('pointermove', (e) => {
  if (e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.axis) {
    if (Math.hypot(dx, dy) < CONFIG.touch.slop) return;
    drag.axis = page === 'works' && Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    hover.release();
  } else drag.px += drag.axis === 'x' ? dx : -dy; // up / right = forward, like the wheel
  drag.x = e.clientX; drag.y = e.clientY;
});
function endDrag(e) {
  if (e.pointerType === 'mouse') return;
  if (e.pointerId === drag.id) drag.id = null;
  pointer.set(0, 0); // the figure and camera ease back to neutral
}
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);

const pointer = new THREE.Vector2();
const pointerSmooth = new THREE.Vector2();
let pointerSeen = false; // no wake until the cursor really moves
window.addEventListener('pointermove', () => { pointerSeen = true; }, { once: true });
window.addEventListener('pointermove', (e) => {
  if (modal.isOpen) return; // background cursor tracking (camera, character, wake) holds still behind the modal
  pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
});

// ---------- Sound toggle ----------
const audio = createAmbientAudio();
const soundBtn = document.getElementById('sound');
const soundState = document.getElementById('sound-state');
const soundWave = initSoundWave(document.getElementById('sound-wave'), audio);
function toggleSound() {
  const on = audio.toggle();
  soundWave.wake(); // animates up with the music, or down to flat
  setScrambleText(soundState, on ? 'OFF' : 'ON'); // the label names the action, not the state
  if (!on) soundBtn.dataset.playing = 'false'; // waveform fade (style.css); it appears once music really plays (soundwave.js)
}
// Music plays by default. Browsers block sound until the visitor interacts,
// so it starts at once where autoplay is allowed, otherwise on the first click
// or key press anywhere. Switching it off is remembered for later visits.
const SOUND_KEY = 'sound';
const store = {
  get() { try { return localStorage.getItem(SOUND_KEY); } catch { return null; } },
  set(v) { try { localStorage.setItem(SOUND_KEY, v); } catch { /* private mode */ } },
};
const GESTURES = ['pointerdown', 'pointerup', 'click', 'keydown'];
let autoStart = store.get() !== 'off';
function endAutoStart() {
  autoStart = false;
  for (const g of GESTURES) window.removeEventListener(g, onGesture, true);
}
function startByDefault() {
  if (!autoStart) return;
  endAutoStart();
  if (!audio.on) toggleSound();
}
function onGesture(e) {
  // the sound button handles itself; links that open a new tab don't start music
  if (e.target.closest?.('#sound, a[target="_blank"]')) return;
  if (navigator.userActivation && !navigator.userActivation.isActive) return; // e.g. Escape: not enough for the browser
  startByDefault();
}
if (autoStart) {
  for (const g of GESTURES) window.addEventListener(g, onGesture, true);
  audio.canAutoplay().then((ok) => { if (ok) startByDefault(); });
}
soundBtn.addEventListener('click', () => {
  endAutoStart();
  toggleSound();
  store.set(audio.on ? 'on' : 'off');
});

// ---------- Theme, wordmark, hover text ----------
const theme = createTheme({ scene, grid, optics, background, palette: CONFIG.background });
// the wordmark doubles as "home": it returns to Works
initWordmark(document.getElementById('wordmark'), { onClick: () => openWorks() });

// ---------- Pages: Works / About / Contact ----------
// One scene; About and Contact each have a progress value that crossfades
// over the same duration, so switching between them is a single smooth move.
const about = createAbout({ scene: textScene, camera, cfg: CONFIG.about, layout });
const contactLinks = [...document.querySelectorAll('.ui__contact a')];
const contact = createContact({ scene: textScene, camera, cfg: CONFIG.contact, text: CONFIG.about.text, duration: CONFIG.about.duration, layout, links: contactLinks });
initContactMenu({ links: contactLinks }); // phones: long press
onLayout = () => { about.setLayout(layout); contact.setLayout(layout); };
let page = 'works';
const navLinks = [...document.querySelectorAll('.ui__nav a')];
function setActive(name) {
  for (const a of navLinks) {
    const on = a.dataset.page === name;
    a.classList.toggle('is-active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}
function go(name) {
  if (name === page) return;
  hover.release();
  boost = 0;
  if (name === 'about') about.enter(); else about.exit();
  if (name === 'contact') contact.enter(); else contact.exit();
  page = name;
  document.documentElement.dataset.mode = name;
  setActive(name);
}
const openWorks = () => go('works');
const openAbout = () => go('about');
const openContact = () => go('contact');
for (const a of navLinks) {
  a.addEventListener('click', (e) => {
    e.preventDefault();
    go(a.dataset.page);
  });
}
setActive('works');
initScramble(document.querySelectorAll('.ui__nav a, .ui__social a, #sound, .modal__close'));
const hover = createPosterHover({
  scene, camera, helix, canvas, cfg: CONFIG.hover,
  // a poster click opens its project (Works only)
  onSelect: (i) => { if (page === 'works' && !modal.isOpen) modal.open(helix.items[i].poster); },
});

// ---------- Project modal ----------
// While it is open the gallery is frozen exactly where it was (phase,
// velocity and boost are not integrated), hover and the cursor wake are off.
// Closing resumes from the same state.
const modal = createProjectModal({
  root: document.getElementById('project'),
  posters,
  cfg: CONFIG.modal,
  onOpen: () => { hover.release(); audio.muffle(true); }, // music muffled, as behind closed club doors
  onClose: () => audio.muffle(false), // full range back as the modal closes
});

// ---------- Loop ----------
// Capped at CONFIG.render.maxFps: on 120 Hz displays every other vsync is
// skipped instead of rendering twice as often. dt is the real elapsed time,
// so motion speed is identical at any frame rate.
const minFrameMs = 1000 / CONFIG.render.maxFps;
let lastFrame = -Infinity;
let t = 0;

// ---------- Adaptive resolution governor ----------
// GPU time of the scene + optics passes (EXT_disjoint_timer_query_webgl2;
// without it, the frame interval) is averaged over ~2 s windows. Above
// budgetMs the render scale steps down; after three calm windows (under 55%
// of the budget) it steps back up. Hysteresis keeps it from oscillating.
const governor = (() => {
  const A = CONFIG.render.adaptive;
  const gl = renderer.getContext();
  const ext = A?.enabled ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
  const pending = [];
  let ceiling = 1, sinceUp = 99; // a step up that had to be undone is not tried again
  let active = null, sum = 0, n = 0, calm = 0, winStart = 0, ema = 0; // ema: smoothed GPU ms (devtools)
  function settle(now) {
    if (!A?.enabled || n < 20 || now - winStart < 2000) return;
    const avg = sum / n;
    sum = 0; n = 0; winStart = now;
    let next = renderScale;
    sinceUp++;
    if (avg > A.budgetMs) { next = Math.max(ext ? A.minScale : A.minScaleNoTimer, renderScale - A.step); if (sinceUp < 3) ceiling = next; calm = 0; }
    else if (avg < A.budgetMs * 0.55 && renderScale < ceiling) { if (++calm >= 3) { next = Math.min(ceiling, renderScale + A.step); calm = 0; sinceUp = 0; } }
    else calm = 0;
    if (Math.abs(next - renderScale) > 1e-3) { renderScale = next; resize(); }
  }
  return {
    begin() {
      if (!ext || active) return;
      active = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
    },
    end(now, frameMs) {
      if (!A?.enabled) return;
      if (!winStart) winStart = now;
      if (ext) {
        if (active) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(active); active = null; }
        while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
          const q = pending.shift();
          if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; sum += ms; n++; ema += (ms - ema) * 0.05; }
          gl.deleteQuery(q);
        }
      } else if (frameMs < 100) { sum += 5 + Math.max(0, frameMs - minFrameMs) * 1.5; n++; } // no timer (Safari): a steady 60 fps counts as calm, so the scale recovers
      settle(now);
    },
    reset() { sum = 0; n = 0; winStart = 0; },
    get scale() { return renderScale; },
    get gpuMs() { return ext ? +ema.toFixed(2) : null; },
  };
})();

// Hidden tab: requestAnimationFrame already stops; on return, restart the
// clock so nothing jumps, and drop the governor's stale window.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { lastFrame = performance.now(); governor.reset(); }
});

let modalFor = 0; // s the modal has been open (scene freeze, see below)
let sceneFrozen = false;
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) return;
  // rotating a tablet can report the old size in the resize event: re-check
  if (window.innerWidth !== layout.w || window.innerHeight !== layout.h) resize();
  const elapsed = now - lastFrame;
  if (elapsed < minFrameMs - 1.5) return; // 1.5 ms tolerance for vsync jitter
  lastFrame = now;
  const dt = Math.min(elapsed / 1000, 1 / 20);

  // Project modal: once the overlay has faded in, the scene behind the 120px
  // blur is not rendered at all (it is frozen there anyway); the last frame
  // stays on the canvas. Time stops too, so it resumes seamlessly on close.
  modalFor = modal.isOpen ? modalFor + dt : 0;
  sceneFrozen = modalFor > CONFIG.render.modalFreezeAfter;
  if (sceneFrozen && redraw <= 0) { governor.reset(); return; }
  if (redraw > 0) redraw--;
  if (!sceneFrozen) t += dt;

  const frozen = modal.isOpen; // the project modal pauses the gallery in place
  const held = drag.id !== null && !frozen;
  if (held && page === 'about') { about.drag(drag.px, dt, CONFIG.touch); drag.px = 0; }
  if (!frozen) {
    if (held && page === 'works') {
      // finger speed -> gallery speed: posters at the front stay under the finger
      const perPx = 2 * layout.tan * (layout.works.dist - CONFIG.helix.radius * layout.helix.z) / layout.h;
      const travel = drag.axis === 'x' ? CONFIG.helix.revolutionsPerPhase * Math.PI * 2 * CONFIG.helix.radius * layout.helix.x : CONFIG.helix.risePerPhase;
      const goal = THREE.MathUtils.clamp(drag.px / dt * perPx / travel, -CONFIG.touch.maxBoost, CONFIG.touch.maxBoost);
      boost += (goal - boost) * (1 - Math.exp(-CONFIG.touch.follow * dt));
      drag.px = 0;
    } else boost *= Math.exp(-M.boostDecay * dt);
    const target = M.idleSpeed + boost;
    velocity += (target - velocity) * (1 - Math.exp(-M.response * dt));
  }
  const excess = velocity - M.idleSpeed;
  // Hover pauses the gallery; scroll input bypasses the pause while hover is
  // gated off, so inertia is never interrupted.
  if (!frozen) phase += (M.idleSpeed * hover.slow + excess * (hover.enabled ? hover.slow : 1)) * dt;

  pointerSmooth.lerp(pointer, 1 - Math.exp(-2.5 * dt));
  camera.position.x = pointerSmooth.x * CONFIG.camera.parallax;
  camera.position.y = pointerSmooth.y * CONFIG.camera.parallax * 0.6;

  // page blend: About and Contact crossfade over the same duration, so
  // ab + cb stays 1 while switching between them
  about.update(dt, t);
  contact.update(dt, t);
  const ab = about.amount, cb = contact.amount;
  const LW = layout.works, LA = layout.about, LC = layout.contact; // per page: distance, scale, upward shift
  // character scale levels via the camera: Works (far) < About < Contact (closest)
  camera.position.z = LW.dist + (LA.dist - LW.dist) * ab + (LC.dist - LW.dist) * cb;
  // Contact: the figure shrinks a little with the camera move (raised hands clear the top edge)
  // each page has its own scale (even on-screen steps), blended (ab + cb <= 1)
  if (character) character.object.scale.setScalar(LW.scale + (LA.scale - LW.scale) * ab + (LC.scale - LW.scale) * cb);
  // Contact: the figure also rises a little, in step with the growth
  if (character) character.lift = LA.lift * ab + LC.lift * cb;
  camera.lookAt(0, 0, 0);
  // portrait About / Contact: the whole view slides up, making room for the text
  const up = (LA.shift * ab + LC.shift * cb) * layout.h / 2;
  if (up) camera.setViewOffset(layout.w, layout.h, 0, up, layout.w, layout.h);
  else if (camera.view?.enabled) camera.clearViewOffset();
  // posters dissolve on the way into About or Contact (never reappear between them)
  const dissolve = Math.min(1, (about.progress + contact.progress) * 1.7);
  helix.setDissolve(dissolve);
  const away = Math.min(1, ab + cb); // stronger edge optics outside Works
  const O = CONFIG.optics, OA = CONFIG.about.optics;
  optics.uniforms.uStart.value = THREE.MathUtils.lerp(O.start, layout.stacked ? OA.startStacked : OA.start, away);
  optics.uniforms.uCentre.value = THREE.MathUtils.lerp(O.centre, OA.centre, away);
  optics.uniforms.uFalloff.value = THREE.MathUtils.lerp(O.falloff, OA.falloff, away);
  optics.uniforms.uDistortion.value = THREE.MathUtils.lerp(O.distortion, OA.distortion, away);
  optics.uniforms.uChroma.value = THREE.MathUtils.lerp(O.chroma, OA.chroma, away);
  optics.uniforms.uRipple.value = THREE.MathUtils.lerp(O.ripple, OA.ripple, away);
  background.uniforms.uTime.value = t;

  // cursor water wake (applied in the optics pass, posters masked out)
  const pr = renderer.getPixelRatio();
  ripple.update(dt, t,
    (pointer.x + 1) / 2 * window.innerWidth * pr,
    (pointer.y + 1) / 2 * window.innerHeight * pr,
    pr, pointerSeen && CONFIG.ripple.enabled !== false, modal.isOpen); // no wake behind the modal; disabled: no wake at all
  // cursor on a hovered poster shifts the whole helix along its own trajectory
  const shift = hover.focus.along * hover.focus.amount * CONFIG.hover.trajectoryShift;

  if (dissolve < 1) helix.update(phase + shift, excess, t, dt, camera.position);
  if (about.progress === 0 && contact.progress === 0 && !frozen) hover.update(dt, Math.abs(excess));
  // in About the character and the music follow the About scroll instead
  const motion = about.progress > 0 ? about.velocity * CONFIG.about.motionScale : contact.progress > 0 || frozen ? 0 : excess;
  grid.update(dt, motion); // idle spin + scroll-driven spin with inertia
  if (character) character.update(dt, t, pointer, motion);
  audio.update(motion);

  optics.uniforms.uTime.value = t;
  optics.uniforms.uVelocity.value = excess;

  governor.begin();
  background.render(renderer); // low-res haze field
  renderer.setRenderTarget(sceneTarget);
  renderer.render(scene, camera); // also resolves MSAA + rebuilds mips
  const hasText = about.progress > 0 || contact.progress > 0;
  optics.uniforms.uText.value = hasText ? 1 : 0;
  // portrait Contact: the glass would only throw a stray coloured strip below the static text
  optics.uniforms.uTextFade.value = layout.stacked ? cb : 0;
  if (hasText) {
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(textTarget);
    renderer.render(textScene, camera);
  }
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCamera);
  governor.end(now, elapsed);
  frames++;
}
let frames = 0;
requestAnimationFrame(frame);

// handy for tuning from devtools
window.__hero = { get layout() { return layout; }, drag, get character() { return character; }, CONFIG, renderer, sceneTarget, governor, background, get sceneFrozen() { return sceneFrozen; }, camera, helix, theme, optics, ripple, grid, hover, modal, audio, about, contact, openAbout, openWorks, openContact, get frames() { return frames; }, get velocity() { return velocity; }, get phase() { return phase; } };
