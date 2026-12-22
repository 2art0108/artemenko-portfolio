// Performance probe (dev only, not loaded by the site). Paste/inject in the
// page console: window.__probe.run(label, ms) samples frame times, main-thread
// long tasks, GPU time per renderer.render (EXT_disjoint_timer_query_webgl2,
// if available), draw calls and memory.
(() => {
  if (window.__probe) return;
  const H = window.__hero;
  const longTasks = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) longTasks.push(e.duration); }).observe({ entryTypes: ['longtask'] }); } catch (e) {}
  function gpuTimer(renderer) {
    const gl = renderer.getContext();
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (!ext) return null;
    const pending = []; const done = [];
    const orig = renderer.render.bind(renderer);
    renderer.render = (s, c) => {
      const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      orig(s, c);
      gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q);
      for (let i = pending.length - 1; i >= 0; i--) {
        const p = pending[i];
        if (gl.getQueryParameter(p, gl.QUERY_RESULT_AVAILABLE)) {
          if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) done.push(gl.getQueryParameter(p, gl.QUERY_RESULT) / 1e6);
          gl.deleteQuery(p); pending.splice(i, 1);
        }
      }
    };
    return { take() { const d = done.splice(0); return d; } };
  }
  // with the in-app governor (main.js) its own timer query is used instead (only one TIME_ELAPSED query may be active)
  const gMain = H.governor ? null : gpuTimer(H.renderer);
  let calls = 0, tris = 0, nframes = 0;
  const origRender = H.renderer.render;
  H.renderer.render = function (s, c) { origRender.call(this, s, c); calls += this.info.render.calls; tris += this.info.render.triangles; };
  H.renderer.info.autoReset = true;
  const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2); };
  async function run(label, ms = 4000, during) {
    const times = []; let last = performance.now(); let stop = false;
    longTasks.length = 0; gMain?.take(); calls = 0; tris = 0;
    const f0 = H.frames;
    const gov = []; const tick = (now) => { times.push(now - last); last = now; if (H.governor?.gpuMs != null) gov.push(H.governor.gpuMs); if (!stop) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    const t0 = performance.now();
    while (performance.now() - t0 < ms) { if (during) during(performance.now() - t0); await new Promise((r) => setTimeout(r, 16)); }
    stop = true;
    const rendered = H.frames - f0;
    const g = gMain ? gMain.take() : [];
    const gpuPerFrame = g.length ? g.reduce((a, b) => a + b, 0) / Math.max(1, rendered) : gov.length && rendered ? gov.reduce((a, b) => a + b, 0) / gov.length : null;
    const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
    const info = H.renderer.info.memory;
    return {
      label, fps: +(rendered / (ms / 1000)).toFixed(1), rafP50: pct(times, 0.5), rafP95: pct(times, 0.95), rafMax: pct(times, 1),
      longTasks: longTasks.length, longTaskMax: Math.round(Math.max(0, ...longTasks)),
      gpuMsPerFrame: gpuPerFrame && +gpuPerFrame.toFixed(2), callsPerFrame: rendered ? Math.round(calls / rendered) : 0, trisPerFrame: rendered ? Math.round(tris / rendered) : 0,
      heapMB: mem, renderScale: H.governor?.scale, pr: +H.renderer.getPixelRatio().toFixed(3), textures: info.textures, geometries: info.geometries, programs: H.renderer.info.programs?.length,
    };
  }
  window.__probe = { run };
})();
