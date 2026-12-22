// Scenario suite for tools/perf-probe.js (dev only). Returns an array of results.
window.__suite = async () => {
  const H = window.__hero, P = window.__probe, out = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const wheel = (dy) => window.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, cancelable: true }));
  H.openWorks(); await wait(2500);
  out.push(await P.run('works idle', 4000));
  out.push(await P.run('works aggressive scroll', 4000, () => wheel(Math.random() < 0.5 ? 400 : -400)));
  H.openAbout(); await wait(2500);
  out.push(await P.run('about idle', 3000));
  out.push(await P.run('about scroll', 3000, (t) => wheel(t % 1000 < 500 ? 300 : -300)));
  H.openContact(); await wait(2500);
  out.push(await P.run('contact idle', 3000));
  H.openWorks(); await wait(2500);
  H.modal.open(1); await wait(1500);
  const r0 = H.modal.stats?.renders, f0 = H.frames;
  const idle = await P.run('modal open idle', 4000);
  idle.modalRendersIn4s = H.modal.stats ? H.modal.stats.renders - r0 : 'n/a';
  idle.mainFramesIn4s = H.frames - f0;
  out.push(idle);
  out.push(await P.run('modal screens + projects', 4000, (t) => { if (Math.floor(t / 250) % 2 === 0) H.modal.step(1); else H.modal.switchProject(1); }));
  H.modal.close(); await wait(1000);
  // repeated modal open/close + page navigation (leak check)
  const before = { heap: Math.round(performance.memory.usedJSHeapSize / 1048576), tex: H.renderer.info.memory.textures, geo: H.renderer.info.memory.geometries };
  for (let i = 0; i < 20; i++) {
    H.modal.open(i % 16); await wait(350); H.modal.switchProject(1); await wait(200); H.modal.close(); await wait(450);
    if (i % 4 === 0) { H.openAbout(); await wait(400); H.openContact(); await wait(400); H.openWorks(); await wait(400); }
  }
  await wait(1500);
  const after = { heap: Math.round(performance.memory.usedJSHeapSize / 1048576), tex: H.renderer.info.memory.textures, geo: H.renderer.info.memory.geometries };
  out.push({ label: 'stress 20x modal + nav', before, after, modal: H.modal.stats });
  out.push(await P.run('works idle after stress', 4000));
  return out;
};
