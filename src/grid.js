// Spherical panoramic grid: the inside of a large partial sphere, so the
// horizontal (latitude) lines curve like a panorama. Drawn with an
// anti-aliased line shader and faded out toward its top and bottom.

import * as THREE from 'three';

export function createGrid(cfg) {
  const span = Math.PI * cfg.coverage;
  const geo = new THREE.SphereGeometry(cfg.radius, 96, 48, 0, Math.PI * 2, (Math.PI - span) / 2, span);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uCols: { value: cfg.columns },
      uRows: { value: cfg.rows },
      uOpacity: { value: cfg.opacity },
      uColor: { value: new THREE.Color(0x000000) },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uFadeX: { value: new THREE.Vector2(...cfg.edgeFade.x) },
      uFadeY: { value: new THREE.Vector2(...cfg.edgeFade.y) },
      uFadeFloor: { value: cfg.edgeFade.floor },
      uRise: { value: 0 }, // row offset (0..1), the latitude lines drift up
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uCols, uRows, uOpacity;
      uniform vec3 uColor;
      uniform vec2 uResolution, uFadeX, uFadeY;
      uniform float uFadeFloor, uRise;
      varying vec2 vUv;
      float line(float v, float width) {
        float d = abs(fract(v - 0.5) - 0.5) / fwidth(v);
        return 1.0 - min(d / width, 1.0);
      }
      void main() {
        // (the cursor ripple bends the grid in the optics pass)
        float g = max(line(vUv.x * uCols, 1.0), line(vUv.y * uRows - uRise, 1.0));
        float fade = smoothstep(0.0, 0.32, vUv.y) * smoothstep(1.0, 0.68, vUv.y);
        // soft screen-space gradient toward the left/right and top/bottom edges
        vec2 s = abs(gl_FragCoord.xy / uResolution * 2.0 - 1.0);
        // wide, gradual falloff that never reaches zero: the
        // grid stays partially visible at the very edge (uFadeFloor)
        vec2 k = vec2(smoothstep(uFadeX.x, uFadeX.y, s.x), smoothstep(uFadeY.x, uFadeY.y, s.y));
        float screenFade = mix(1.0, uFadeFloor, k.x) * mix(1.0, uFadeFloor, k.y);
        gl_FragColor = vec4(uColor, g * uOpacity * fade * screenFade);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -1;
  let spin = 0; // scroll-driven extra rotation (rad/s)
  return {
    object: mesh,
    // motion: scroll speed (signed). The extra spin follows it through its own
    // slow spring, so it builds smoothly and coasts down after scrolling stops.
    update(dt, motion = 0) {
      spin += (motion * cfg.scrollSpin - spin) * (1 - Math.exp(-cfg.spinEase * dt));
      mesh.rotation.y += (cfg.rotationSpeed + spin) * dt;
      // latitude lines rise continuously (wrapped to one row: seamless)
      const u = mat.uniforms.uRise;
      u.value = (u.value + (cfg.riseSpeed || 0) * dt) % 1;
    },
    setResolution(w, h) {
      mat.uniforms.uResolution.value.set(w, h);
    },
    // theme blend (called only during theme transitions)
    setColor(a, b, m, opacity) {
      mat.uniforms.uColor.value.lerpColors(a, b, m);
      mat.uniforms.uOpacity.value = opacity;
    },
  };
}
