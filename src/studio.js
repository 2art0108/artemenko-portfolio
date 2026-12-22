// Studio environment for the character's PBR reflections: a procedural HDR
// "photo studio" (dark room, one large softbox on the key side, a dim fill
// card, two narrow strip lights behind for the rims, a faint overhead) baked
// with PMREM. Unlike a bright generic room it keeps the ambient low, so blacks
// stay deep and reflections read as defined softbox highlights.
// Panel directions match the directional light rig (CONFIG.character.lights).

import * as THREE from 'three';

export function createStudioEnvironment(renderer, cfg) {
  const scene = new THREE.Scene();
  const geo = new THREE.PlaneGeometry(1, 1);

  // room: very dark, slightly green-tinted to sit in the site's palette
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(20, 20, 20),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.room), side: THREE.BackSide }),
  );
  scene.add(room);

  for (const p of cfg.panels) {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.color).multiplyScalar(p.intensity), side: THREE.DoubleSide });
    const panel = new THREE.Mesh(geo, m);
    panel.scale.set(p.size[0], p.size[1], 1);
    panel.position.set(...p.position);
    panel.lookAt(0, 0, 0);
    scene.add(panel);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, cfg.blur).texture;
  pmrem.dispose();
  scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return env;
}
