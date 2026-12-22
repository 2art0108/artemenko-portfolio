// Palette: one dark green theme on every page (the Works midnight blue was
// removed). Sets the scene colours once: background gradient, fog, optics
// frost and grid. The UI accent (acid lime) is the CSS variable --fg.

import * as THREE from 'three';

export function createTheme({ scene, grid, optics, background, palette }) {
  const edge = new THREE.Color(palette.edge);
  scene.background.copy(edge);
  scene.fog.color.copy(edge);
  optics.uniforms.uFrost.value.copy(edge);
  background.uniforms.uEdge.value.copy(edge);
  background.uniforms.uCentre.value.set(palette.centre);
  background.uniforms.uAmount.value = 1;
  grid.setColor(new THREE.Color(0xffffff), new THREE.Color(0xffffff), 1, 0.04);
  return {};
}
