// Soundtrack: an 8-bar loop of the track "Campfire" (open licence, confirmed
// by the site owner), played as a seamless looping buffer.
//
// Asset: assets/audio/campfire-loop.m4a, AAC-LC 128 kbps, 48 kHz stereo,
// ~424 KB. It holds the track's main section B (64.42-90.36 s of the
// original, 8 bars at 74 BPM = 25.946 s) plus a 0.25 s lead-in and ~0.5 s of
// run-out. After decoding, the loop is cut to exactly 8 bars and the run-out
// is crossfaded into the head, so the loop point is click-free and
// independent of the AAC encoder delay (which shifts both sides equally).
//
// Playback is a looping AudioBufferSourceNode, which lets the whole track
// change speed and pitch together like a record:
//   - SOUND ON: spins up from a standstill to normal speed and volume over
//     ~1 s, with a slight wow (pitch wobble) that settles,
//   - SOUND OFF: slows down to a stop with pitch and volume falling over
//     ~1.1 s, then the context is suspended (no CPU while muted).
// On by default (main.js starts it: at once where the browser allows autoplay,
// otherwise on the first click / key press). The file is fetched and decoded ~2.5 s after load (idle),
// never blocking the first screen. Scroll speed opens a gentle low-pass so the
// track brightens with motion. level() exposes the live amplitude for the UI.

const LOOP_URL = new URL('../assets/audio/campfire-loop.m4a', import.meta.url);
const BPM = 74;
const LOOP_SECONDS = (60 / BPM) * 4 * 8; // 8 bars
const LEAD_IN = 0.25; // s of audio before the loop start in the file
const XFADE = 0.04; // s, run-out -> head crossfade at the loop point
const DECODE_RATE = 48000;
const TARGET_RMS = 0.11; // playback loudness (matches the waveform calibration)

// Fetches, decodes and trims the loop into an exact-length seamless buffer.
async function loadLoop() {
  const res = await fetch(LOOP_URL);
  if (!res.ok) throw new Error(`soundtrack: HTTP ${res.status}`);
  const decoder = new OfflineAudioContext(2, 1, DECODE_RATE);
  const src = await decoder.decodeAudioData(await res.arrayBuffer());
  const sr = src.sampleRate;
  const len = Math.round(LOOP_SECONDS * sr);
  const start = Math.round(LEAD_IN * sr);
  const fade = Math.round(XFADE * sr);
  const loop = new AudioBuffer({ numberOfChannels: 2, length: len, sampleRate: sr });
  let sum = 0;
  for (let c = 0; c < 2; c++) {
    const inp = src.getChannelData(Math.min(c, src.numberOfChannels - 1));
    const out = inp.slice(start, start + len);
    // equal-power: the head fades in while the audio that follows the loop
    // end fades out, so the wrap continues exactly where the end left off
    for (let i = 0; i < fade; i++) {
      const x = (i + 0.5) / fade;
      const tail = inp[start + len + i] || 0;
      out[i] = out[i] * Math.sin(x * Math.PI / 2) + tail * Math.cos(x * Math.PI / 2);
    }
    for (let i = 0; i < len; i++) sum += out[i] * out[i];
    loop.copyToChannel(out, c);
  }
  const rms = Math.sqrt(sum / (len * 2));
  return { buffer: loop, volume: rms > 0 ? Math.min(1, TARGET_RMS / rms) : 0.5 };
}

// Ease curves for the record transitions (Float32Array for setValueCurveAtTime)
function curve(from, to, shape, n = 48) {
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = from + (to - from) * shape(i / (n - 1));
  return a;
}
const easeOut = (x) => 1 - Math.pow(1 - x, 2.4); // spin-up: fast start, gentle landing
const brake = (x) => Math.pow(x, 1.25); // slow-down: nearly linear deceleration
const fadeIn = (x) => 1 - Math.pow(1 - x, 1.8);
const fadeOut = (x) => x * x * (3 - 2 * x);

// "Club doors closing" while a project modal is open: a low-pass pulls the
// music down to its bass and kick, a gentle low-shelf keeps the thump full,
// and the level drops a little. Separate stage after the scroll tone, so
// the source never restarts and the ON / OFF state is untouched.
const MUFFLE = {
  cutoff: 360, // Hz, muffled low-pass cutoff (open: OPEN_HZ)
  q: 0.9, // a touch of resonance: warm, boomy edge, like sound through a wall
  shelf: 3, // dB low-shelf boost at 140 Hz while muffled (bass stays present)
  gain: 0.9, // level while muffled (was 0.8: +12.5%, ~+1 dB, so the muffled music sits a little louder)
  in: 0.5, // s, into the effect
  out: 0.6, // s, back to the full range
};
const OPEN_HZ = 20000;

// iPhone / iPad. Web Audio plays in the "ambient" session there: the silent
// switch mutes it completely while the context keeps running (so the waveform
// moves and nothing is heard). While the music is on the page asks for the
// "playback" session instead, like a music or video player. Where the Audio
// Session API is missing (before iOS 16.4) a silent looping <audio> element,
// started inside the tap, switches the session the same way.
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
let silent = null;
function silentWav() { // 0.5 s of silence, 8 kHz mono 8 bit
  const n = 4000, b = new Uint8Array(44 + n).fill(128), v = new DataView(b.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  str(36, 'data'); v.setUint32(40, n, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
function mediaSession(active) {
  if (!IOS) return;
  if (navigator.audioSession) {
    try { navigator.audioSession.type = active ? 'playback' : 'auto'; } catch { /* not supported */ }
    return;
  }
  if (active) {
    if (!silent) {
      silent = new Audio(silentWav());
      silent.loop = true;
      silent.setAttribute('playsinline', '');
    }
    silent.play().catch(() => {}); // refused outside a tap: tried again on the next one
  } else silent?.pause();
}

const SPIN_UP = 1.0; // s
const SPIN_DOWN = 1.1; // s
const WOW_CENTS = 16; // peak pitch wobble during a transition

export function createAmbientAudio() {
  let ctx = null;
  let src, tone, master, analyser, wowGain, data;
  let muffle, shelf, muffleGain;
  let muffled = false;
  let buffer = null;
  let volume = 0.5;
  let loading = null;
  let on = false;
  let suspendTimer = 0;
  let lastCutoff = 0;
  let clock = -1, clockAt = 0; // last context time seen moving, and when

  // Bring the context (back) to life while the music should be playing: the
  // browser may refuse the first try (not every touch event counts as a user
  // action) and iOS stops the context on calls, Siri, or leaving the page.
  function revive() {
    if (!on || !ctx || document.hidden) return;
    if (silent?.paused) silent.play().catch(() => {});
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  }
  for (const g of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(g, revive, { capture: true, passive: true });
  window.addEventListener('pageshow', revive);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) revive();
    else if (IOS && on && ctx) { ctx.suspend().catch(() => {}); silent?.pause(); } // the playback session would play on in the background
  });

  // fetch + decode soon after load (idle), so the first click is instant
  const preload = () => {
    if (!loading) {
      loading = loadLoop()
        .then((l) => { buffer = l.buffer; volume = l.volume; return buffer; })
        .catch((e) => { console.warn(e); loading = null; return null; });
    }
    return loading;
  };
  setTimeout(() => (window.requestIdleCallback || setTimeout)(() => preload()), 2500);

  function build() {
    ctx = new AudioContext();
    tone = ctx.createBiquadFilter(); // scroll-driven brightness
    tone.type = 'lowpass'; tone.frequency.value = 11000; tone.Q.value = 0.4;
    master = ctx.createGain();
    master.gain.value = 0;
    analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    data = new Float32Array(analyser.fftSize);
    // muffle stage (modal open): starts in the current state, no ramp
    muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = muffled ? MUFFLE.cutoff : OPEN_HZ;
    muffle.Q.value = muffled ? MUFFLE.q : 0.7;
    shelf = ctx.createBiquadFilter();
    shelf.type = 'lowshelf';
    shelf.frequency.value = 140;
    shelf.gain.value = muffled ? MUFFLE.shelf : 0;
    muffleGain = ctx.createGain();
    muffleGain.gain.value = muffled ? MUFFLE.gain : 1;
    tone.connect(muffle).connect(shelf).connect(muffleGain).connect(master).connect(analyser).connect(ctx.destination);
    // wow: a slow LFO on the playback detune, only deepened during transitions
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 2.2;
    wowGain = ctx.createGain();
    wowGain.gain.value = 0;
    lfo.connect(wowGain);
    lfo.start();
  }

  function ensureSource() {
    if (src) return;
    src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = 0;
    wowGain.connect(src.detune);
    src.connect(tone);
    src.start();
  }

  // Replace whatever is running on `param` (possibly mid-curve, when toggled
  // quickly) with an eased curve from its current value.
  function transition(param, target, shape, dur, now, floor = 0) {
    const from = Math.max(floor, param.value);
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
    else param.cancelScheduledValues(now);
    param.setValueCurveAtTime(curve(from, target, shape), now + 0.005, dur);
  }

  function wow(now, dur) {
    const g = wowGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(WOW_CENTS, now + dur * 0.25);
    g.linearRampToValueAtTime(0, now + dur);
  }

  function spinUp() {
    if (!on || !buffer) return;
    clearTimeout(suspendTimer);
    ctx.resume().catch(() => {});
    ensureSource();
    const now = ctx.currentTime + 0.02;
    transition(src.playbackRate, 1, easeOut, SPIN_UP, now, 0.08);
    transition(master.gain, volume, fadeIn, SPIN_UP, now);
    wow(now, SPIN_UP * 1.1);
  }

  function spinDown() {
    if (!src) return;
    const now = ctx.currentTime + 0.02;
    transition(src.playbackRate, 0, brake, SPIN_DOWN, now);
    transition(master.gain, 0, fadeOut, SPIN_DOWN, now);
    wow(now, SPIN_DOWN);
    clearTimeout(suspendTimer);
    suspendTimer = setTimeout(() => { if (!on) { ctx.suspend(); mediaSession(false); } }, (SPIN_DOWN + 0.15) * 1000);
  }

  // Glide every muffle parameter to its target from wherever it is now
  // (also mid-glide, when the modal opens and closes quickly). The cutoff
  // moves exponentially, which sounds even; the rest linearly.
  function applyMuffle() {
    if (!ctx) return; // built later in the current state
    const dur = muffled ? MUFFLE.in : MUFFLE.out;
    const now = ctx.currentTime;
    const glide = (param, target, exp) => {
      const v = param.value;
      if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
      else param.cancelScheduledValues(now);
      param.setValueAtTime(v, now);
      if (ctx.state !== 'running') { param.setValueAtTime(target, now); return; } // silent: jump
      if (exp) param.exponentialRampToValueAtTime(target, now + dur);
      else param.linearRampToValueAtTime(target, now + dur);
    };
    glide(muffle.frequency, muffled ? MUFFLE.cutoff : OPEN_HZ, true);
    glide(muffle.Q, muffled ? MUFFLE.q : 0.7, false);
    glide(shelf.gain, muffled ? MUFFLE.shelf : 0, false);
    glide(muffleGain.gain, muffled ? MUFFLE.gain : 1, false);
  }

  return {
    // may sound start without a click? (true only if the browser lets the
    // context run; it stays suspended under the usual autoplay policy)
    async canAutoplay() {
      if (!ctx) build();
      ctx.resume().catch(() => {});
      await new Promise((r) => setTimeout(r, 250));
      return ctx.state === 'running';
    },
    get on() { return on; },
    get muffled() { return muffled; },
    // live muffle values (devtools / tuning)
    get muffleState() {
      return ctx ? { cutoff: Math.round(muffle.frequency.value), q: +muffle.Q.value.toFixed(2), shelf: +shelf.gain.value.toFixed(2), gain: +muffleGain.gain.value.toFixed(3), rate: src ? +src.playbackRate.value.toFixed(3) : 0, state: ctx.state } : null;
    },
    // project modal open (true) / closed (false); independent of ON / OFF
    muffle(state) {
      if (muffled === !!state) return;
      muffled = !!state;
      applyMuffle();
    },
    toggle() {
      if (!ctx) build();
      on = !on;
      if (on) {
        mediaSession(true); // before the context starts
        ctx.resume().catch(() => {}); // inside the click itself (Safari), even if the file is still loading
        if (buffer) spinUp();
        else preload().then(spinUp); // first click before the file finished loading
      } else {
        spinDown();
      }
      return on;
    },
    // music is really coming out: switched on, loaded, the context runs and its
    // clock moves (iOS can report 'running' with a stalled output)
    get playing() {
      if (!on || !src || ctx.state !== 'running') return false;
      const now = performance.now();
      if (ctx.currentTime !== clock) { clock = ctx.currentTime; clockAt = now; }
      return clock > 0 && now - clockAt < 300;
    },
    // current output amplitude (RMS, ~0..0.3), follows the volume transitions
    level() {
      if (!ctx || ctx.state !== 'running') return 0;
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      return Math.sqrt(sum / data.length);
    },
    update(velocity) {
      if (!ctx || !on) return;
      const target = 11000 + Math.min(Math.abs(velocity) * 160000, 9000);
      if (Math.abs(target - lastCutoff) < 80) return; // don't schedule automation every frame
      lastCutoff = target;
      tone.frequency.setTargetAtTime(target, ctx.currentTime, 0.25);
    },
  };
}
