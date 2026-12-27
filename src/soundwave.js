// Small waveform next to SOUND ON/OFF.
// An SVG path stroked with currentColor (so it follows the text colour, the
// theme and the hover inversion for free). Its height follows the live music
// amplitude (audio.level(), smoothed), and the shape travels faster when the
// music is louder. When sound is switched off the line settles flat right
// away on its own (it no longer listens to the audio, which can lag or stall
// on tablets while the record slows down). The loop only runs while something
// moves; a flat line costs nothing.

const W = 24; // viewBox units = CSS px
const H = 22; // tall drawing area; overflows the 10px line box (no layout change)
const POINTS = 23;
const GAIN = 4.5; // RMS -> 0..1 (median loudness lands around 0.7)
const CURVE = 0.7; // <1 lifts quieter passages so the line stays lively
const PUNCH = 0.55; // extra kick from sudden level rises (transients)
const ATTACK = 28; // per second
const RELEASE = 6;
const OFF = 9; // per second: settling once the sound is switched off

export function initSoundWave(svg, audio) {
  const path = svg.querySelector('path');
  let amp = 0;
  let phase = 0;
  let raf = 0;
  let last = 0;
  let wasFlat = false;
  let slow = 0; // slow level follower, for transient detection

  function draw() {
    let d = '';
    for (let i = 0; i < POINTS; i++) {
      const u = i / (POINTS - 1);
      const taper = Math.sin(Math.PI * u); // ends stay pinned to the centre line
      const wave = Math.sin(u * Math.PI * 4 + phase) * 0.6 + Math.sin(u * Math.PI * 7 - phase * 1.6) * 0.3
        + Math.sin(u * Math.PI * 11 + phase * 2.3) * 0.1 * amp;
      const y = H / 2 - wave * Math.pow(taper, 0.8) * amp * (H / 2 - 0.8);
      d += `${i ? 'L' : 'M'}${(u * W).toFixed(2)} ${y.toFixed(2)}`;
    }
    path.setAttribute('d', d);
  }

  const button = svg.closest('button');

  function tick(now) {
    const dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;
    // shown and moving only while music is really playing, not merely switched on
    const playing = audio.playing;
    if (button.dataset.playing !== String(playing)) button.dataset.playing = String(playing);
    const lvl = playing ? Math.min(1, Math.pow(audio.level() * GAIN, CURVE)) : 0;
    slow += (lvl - slow) * (1 - Math.exp(-3 * dt));
    const target = !audio.on ? 0 : Math.min(1, lvl + Math.max(0, lvl - slow) * PUNCH * 2);
    const k = 1 - Math.exp(-(!audio.on ? OFF : target > amp ? ATTACK : RELEASE) * dt);
    amp += (target - amp) * k;
    phase += dt * (3 + amp * 11);
    const flat = !audio.on && amp < 0.004;
    if (flat) amp = 0;
    if (!flat || !wasFlat) draw();
    wasFlat = flat;
    raf = flat ? 0 : requestAnimationFrame(tick);
  }

  draw();
  return {
    // call when sound is toggled on (the loop stops itself once flat)
    wake() {
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
    },
  };
}
