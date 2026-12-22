// Opening sequence (initial page load only; page switching never replays
// it): a short motion-graphics bumper between two scenes, ~3.3 s, with one
// consistent direction of travel (upward) and soft easing throughout.
//
// 0. The page opens on solid black (the layer's CSS background), so neither
//    the word nor the scene can flash; the word is CSS-hidden until it has
//    been split into masked letters.
// 1. Scene in (0 - ~1.15 s): acid yellow-green fills the screen from the
//    bottom up. It is drawn on a small 2D canvas as square blocks, so its
//    moving edge breaks up into a deep pixelated dissolve with an uneven,
//    wave-like boundary of staggered columns. As the acid passes the middle, ARTEMENKO rises out
//    of per-letter masks, left to right (ease-out).
// 2. Hold on the finished word.
// 3. Scene out: the letters continue upward out of their masks with the same
//    stagger and the mirrored curve (ease-in), so the exit is the entrance
//    motion carried on in the same direction. Right behind them a second
//    dissolving edge clears acid and black from the bottom up, uncovering
//    the gallery, which settles into place while the page UI (including the
//    header wordmark, which is independent of the splash) fades in.
// If the scene can't start (file:// or blocked scripts), the layer stays
// (acid, via CSS) and shows the hint instead.

const SWEEP_IN = 1150; // ms, acid fills from the bottom (slow enough to read the pixels)
const SWEEP_OUT = 1350; // ms, acid + black clear from the bottom
const LEAD = 520; // ms before the first letter rises (acid reaches the middle)
const REVEAL = 630; // ms per letter rise (matches .intro__char in style.css)
const STAGGER = 48; // ms between letters, left to right
const HOLD = 260; // ms on the finished word
const EXIT = 460; // ms per letter exit (upward, ease-in)
const EXIT_STAGGER = 34; // ms between letters on the way out
const CLEAR_DELAY = 140; // ms from the first letter leaving to the clearing sweep
const EASE_EXIT = 'cubic-bezier(0.7, 0, 0.75, 0.25)'; // the rise curve mirrored (ease-in)
const ACID = '#d2ff1f';
const BLACK = '#000000';
// Dissolve edge: block size (fraction of the screen width) and depth of the
// broken band (fraction of the height). The boundary is uneven: a slow wave
// across the columns (two sines that drift while the edge travels) plus a
// stable per-column stagger, so columns advance like an uneven skyline
// rather than a straight line; inside the band each block is hashed half
// per column, half per block (ragged vertical streaks, not salt-and-pepper).
const BLOCK = 1 / 120; // ~16px blocks at 1920
const BAND = 0.36; // depth of the ragged band (was 0.2)
const WAVE = 0.075; // wave amplitude (fraction of the height)
const STAGGER_COL = 0.07; // per-column stagger (fraction of the height)

// soft in-out (cubic; was quartic) for the background sweeps
const easeInOut = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const hash = (i, k) => {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// Block-dissolve sweep on a canvas, travelling from the bottom up.
// pIn: acid coverage from the bottom; pOut: cleared (transparent) area from
// the bottom, removing acid and black.
function createSweep(canvas) {
  const ctx = canvas.getContext('2d');
  let cols = 0, rows = 0, cell = 0, hIn = null, hOut = null, colIn = null, colOut = null;
  function size() {
    const w = window.innerWidth, h = window.innerHeight;
    canvas.width = w;
    canvas.height = h;
    cell = Math.max(8, Math.round(w * BLOCK));
    cols = Math.ceil(w / cell);
    rows = Math.ceil(h / cell);
    hIn = new Float32Array(cols * rows);
    hOut = new Float32Array(cols * rows);
    colIn = new Float32Array(cols);
    colOut = new Float32Array(cols);
    for (let c = 0; c < cols; c++) { colIn[c] = hash(c, 3); colOut[c] = hash(c, 4); }
    for (let k = 0; k < cols * rows; k++) {
      const c = k % cols;
      hIn[k] = 0.5 * hash(k, 1) + 0.5 * colIn[c];
      hOut[k] = 0.5 * hash(k, 2) + 0.5 * colOut[c];
    }
  }
  // per-column offset of the boundary: drifting wave + stable stagger
  const offset = (c, stag, p, seed) => {
    const x = c / cols;
    return WAVE * (0.6 * Math.sin(x * 9.4 + seed + p * 2.2) + 0.4 * Math.sin(x * 23.1 - seed * 1.7 - p * 3.1))
      + STAGGER_COL * (stag - 0.5);
  };
  size();
  // threshold position of a block: height from the bottom + column offset
  // + hashed spread; lo/hi make sure p = 0 / 1 are fully empty / full
  const reach = WAVE + STAGGER_COL / 2;
  const lo = -reach, hi = 1 + reach + BAND;
  const offIn = new Float32Array(2048), offOut = new Float32Array(2048);
  function draw(pIn, pOut) {
    const tIn = lo + (hi - lo) * pIn;
    const tOut = lo + (hi - lo) * pOut;
    for (let c = 0; c < cols; c++) { offIn[c] = offset(c, colIn[c], pIn, 0.0); offOut[c] = offset(c, colOut[c], pOut, 2.3); }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let r = 0; r < rows; r++) {
      const v = 1 - (r + 0.5) / rows; // 0 at the bottom, 1 at the top
      let runState = -1, runStart = 0;
      for (let c = 0; c <= cols; c++) {
        let state = -1; // -1 end, 0 clear, 1 black, 2 acid
        if (c < cols) {
          const k = r * cols + c;
          if (v + offOut[c] + hOut[k] * BAND < tOut) state = 0;
          else state = v + offIn[c] + hIn[k] * BAND < tIn ? 2 : 1;
        }
        if (state !== runState) {
          if (runState > 0) {
            ctx.fillStyle = runState === 2 ? ACID : BLACK;
            ctx.fillRect(runStart * cell, r * cell, (c - runStart) * cell, cell);
          }
          runState = state;
          runStart = c;
        }
      }
    }
  }
  return { draw, size };
}

// phase timestamps (ms since navigation), readable from devtools as __intro
const timeline = (window.__intro = {});
const mark = (k) => { timeline[k] = Math.round(performance.now()); };

export function initIntro(el) {
  const word = el.querySelector('.intro__word');
  const canvas = el.querySelector('.intro__canvas');
  const text = word.textContent.trim();
  word.textContent = '';
  word.setAttribute('aria-label', text);
  const chars = [...text].map((ch, i) => {
    const mask = document.createElement('span');
    mask.className = 'intro__mask';
    const s = document.createElement('span');
    s.className = 'intro__char';
    s.textContent = ch;
    s.style.transitionDelay = `${LEAD + i * STAGGER}ms`;
    mask.appendChild(s);
    word.appendChild(mask);
    return s;
  });
  el.classList.add('is-split'); // letters now sit below their masks: safe to show
  const minHold = LEAD + (chars.length - 1) * STAGGER + REVEAL + HOLD;

  const sweep = createSweep(canvas);
  sweep.draw(0, 0); // solid black, same as the CSS background underneath
  el.classList.add('has-canvas');
  window.addEventListener('resize', sweep.size);

  let start = Infinity;
  let outStart = Infinity;
  let running = false;
  function loop(now) {
    const pIn = easeInOut(Math.min(1, Math.max(0, (now - start) / SWEEP_IN)));
    const pOut = easeInOut(Math.min(1, Math.max(0, (now - outStart) / SWEEP_OUT)));
    sweep.draw(pIn, pOut);
    if (pOut < 1) requestAnimationFrame(loop);
    else running = false;
  }

  const fonts = document.fonts ? document.fonts.load('800 100px Archivo') : Promise.resolve();
  Promise.race([fonts, new Promise((r) => setTimeout(r, 600))]).then(() => {
    requestAnimationFrame(() => requestAnimationFrame((now) => {
      start = now;
      mark('in');
      el.classList.add('is-in');
      running = true;
      requestAnimationFrame(loop);
    }));
  });

  function handOff() {
    mark('exit');
    el.classList.add('is-leaving');
    // letters leave upward out of their masks (the rise, continued)
    chars.forEach((c, i) => {
      c.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-110%)' }], {
        duration: EXIT, delay: i * EXIT_STAGGER, easing: EASE_EXIT, fill: 'forwards',
      });
    });
    // then the clearing sweep uncovers the scene from the bottom up
    setTimeout(() => {
      outStart = performance.now();
      mark('clear');
      if (!running) { running = true; requestAnimationFrame(loop); }
      document.documentElement.classList.remove('is-intro');
    }, CLEAR_DELAY);
    const lettersDone = (chars.length - 1) * EXIT_STAGGER + EXIT;
    setTimeout(() => {
      el.classList.add('is-done');
      mark('done');
      window.removeEventListener('resize', sweep.size);
    }, Math.max(lettersDone, CLEAR_DELAY + SWEEP_OUT) + 20);
  }

  let leaving = false;
  return {
    // called once the scene has rendered; hands off once the word is revealed
    ready() {
      mark('sceneReady');
      if (leaving || el.classList.contains('has-hint')) return;
      leaving = true;
      const check = () => {
        const left = minHold - (performance.now() - start);
        if (left <= 0) handOff();
        else setTimeout(check, Math.min(left, 100));
      };
      check();
    },
  };
}
