// Fast text scramble / decode on hover.
// Characters cycle through random A–Z / 0–9 glyphs and resolve left-to-right
// (with a little jitter) back to the original text. Elements use a monospace
// face and keep their character count, so width never changes; a min-width
// is also locked during the animation as a safety net. One shared rAF loop
// runs only while something is animating.

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const DURATION = 420; // ms
const STEP = 40; // ms between glyph swaps

const active = new Map(); // el -> state
let raf = 0;

const randomGlyph = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];

function finish(el, st) {
  el.textContent = st.text;
  el.style.minWidth = '';
  active.delete(el);
}

function loop(now) {
  for (const [el, st] of active) {
    const t = now - st.start;
    if (t >= DURATION) { finish(el, st); continue; }
    if (now - st.lastStep < STEP) continue;
    st.lastStep = now;
    let out = '';
    for (let i = 0; i < st.text.length; i++) {
      const ch = st.text[i];
      out += ch === ' ' || t >= st.resolveAt[i] ? ch : randomGlyph();
    }
    el.textContent = out;
  }
  raf = active.size ? requestAnimationFrame(loop) : 0;
}

export function scramble(el) {
  const text = el.dataset.text ?? (el.dataset.text = el.textContent);
  const n = text.length;
  const resolveAt = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    resolveAt[i] = (0.15 + 0.6 * (i / Math.max(1, n - 1)) + Math.random() * 0.2) * DURATION;
  }
  if (!active.has(el)) el.style.minWidth = `${el.getBoundingClientRect().width}px`;
  active.set(el, { text, resolveAt, start: performance.now(), lastStep: 0 });
  if (!raf) raf = requestAnimationFrame(loop);
}

// Change an element's text safely, even mid-scramble.
export function setScrambleText(el, text) {
  el.dataset.text = text;
  const st = active.get(el);
  if (st) st.text = text; // resolves to the new value
  else el.textContent = text;
}

// triggers: elements that start the effect on hover / keyboard focus.
// A trigger scrambles itself if it carries [data-scramble], otherwise its
// [data-scramble] descendants.
export function initScramble(triggers) {
  for (const trigger of triggers) {
    const targets = trigger.matches('[data-scramble]')
      ? [trigger]
      : [...trigger.querySelectorAll('[data-scramble]')];
    for (const t of targets) {
      t.dataset.text = t.textContent;
      if (getComputedStyle(t).display === 'inline') t.style.display = 'inline-block';
    }
    const run = () => targets.forEach(scramble);
    trigger.addEventListener('pointerenter', run);
    trigger.addEventListener('focus', run);
  }
}
