// Screen-space background gradient, drawn first behind everything. Its
// centre is a light pool close to the character, offset toward the key light
// (CONFIG.background.pool); a slow flowing haze billows through it
// (CONFIG.background.flow); the scene light field (optics) then darkens the left.
// Dark mode: slightly lighter charcoal in the centre easing out to pure black
// at the edges (wide elliptical falloff, no hotspot). Light mode: plain base
// colour (uAmount = 0), so the white stays pure #fff.
// Dithered by half an 8-bit step so the shallow ramp never bands.
//
// Single green palette on every page (colours from theme.js): deep forest
// green gradient with very faint atmospheric patches. The patches are
// domain-warped fbm (ragged, smoke-like edges, not round blurs) with a finer
// mottled layer and faint ridged veins in a cooler hue, all drifting very
// slowly, plus a fine film grain re-seeded every frame. One full-screen pass,
// ~11 value-noise lookups per pixel (uAbout = patch amount, kept at 1).
// (The cursor ripple and its sheen live in the optics pass, src/optics.js.)
//
// Performance: the noise field (pool, haze, patches: everything smooth) is
// rendered into a small half-float target (CONFIG.render.backgroundScale of
// the resolution, ~1/9 of the pixels) and upsampled bilinearly; only the
// dither and film grain run per full-resolution pixel. Same look, the
// full-screen fbm cost (~5 ms/frame at 1440x900 @1.5x) drops ~9x.

import * as THREE from 'three';

export function createBackground(cfg, about) {
  const B = about.background;
  const uniforms = {
    uEdge: { value: new THREE.Color(0xffffff) }, // = scene background colour
    uCentre: { value: new THREE.Color(cfg.centre) },
    uAmount: { value: 0 }, // 0 light .. 1 dark
    uAspect: { value: 16 / 9 },
    uRadius: { value: cfg.radius },
    // light pool: the gradient's centre sits just right of / above the
    // character (toward the key light) and is brighter, so the background
    // light gathers around the figure instead of spreading across the frame
    uPoolAt: { value: new THREE.Vector2(...cfg.pool.at) },
    uPoolBoost: { value: cfg.pool.boost },
    uFlow: { value: new THREE.Vector3(...cfg.flow.color) },
    uFlowCfg: { value: new THREE.Vector3(cfg.flow.speed, cfg.flow.scale, cfg.flow.warp) },
    uAbout: { value: 1 },
    uTime: { value: 0 },
    uPatch: { value: new THREE.Vector3(...B.patch) },
    uPatch2: { value: new THREE.Vector3(...B.patch2) },
    uGrain: { value: B.grain }, // film grain amplitude (display space)
  };
  // low-resolution field pass (drawn by render() before the scene)
  const fieldMaterial = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uEdge, uCentre, uPatch, uPatch2;
      uniform float uAmount, uAspect, uRadius, uAbout, uTime, uGrain, uPoolBoost;
      uniform vec2 uPoolAt;
      uniform vec3 uFlow, uFlowCfg;
      varying vec2 vUv;

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
                   mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0, amp = 0.5;
        for (int i = 0; i < 4; i++) {
          v += vnoise(p) * amp;
          p = mat2(1.6, 1.2, -1.2, 1.6) * p; // rotate + scale: no grid artefacts
          amp *= 0.5;
        }
        return v / 0.9375;
      }

      void main() {
        vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
        // light pool around the character (centre offset toward the key)
        vec2 pp = (vUv - 0.5 - uPoolAt) * vec2(uAspect, 1.0);
        float r = length(pp) / (uRadius * uAspect * 0.5);
        // smooth falloff with no visible spot (squared smoothstep)
        float g = 1.0 - smoothstep(0.0, 1.0, r);
        g *= g;
        vec3 col = uEdge + (uCentre - uEdge) * g * uAmount * uPoolBoost;

        // Flowing haze: one large, domain-warped value-noise layer (3 lookups)
        // drifting slowly, so the green light billows through the pool like
        // slow smoke. Broad and soft by construction (no fine detail, no
        // streaks); strongest in the pool, fading out toward the edges.
        {
          float ft = uTime * uFlowCfg.x;
          vec2 fq = pp * uFlowCfg.y;
          vec2 fw = vec2(vnoise(fq * 0.7 + vec2(ft, 3.7)), vnoise(fq * 0.7 + vec2(8.3, -ft * 0.8))) - 0.5;
          float f = vnoise(fq + fw * uFlowCfg.z + vec2(ft * 1.2, -ft * 0.7));
          float haze = smoothstep(0.2, 0.85, f);
          col += uFlow * haze * (0.3 + 0.7 * g) * uAmount;
        }

        if (uAbout > 0.001) {
          // Organic atmosphere: domain-warped fbm (so the patches have ragged,
          // smoke-like edges instead of round blurs), a finer mottled layer
          // inside them, and faint ridged veins in the cooler hue. All slow.
          vec2 q = p * 1.6;
          vec2 w = vec2(vnoise(q * 1.1 + vec2(uTime * 0.010, 1.7)),
                        vnoise(q * 1.1 + vec2(5.2, -uTime * 0.008))) - 0.5;
          vec2 qw = q + w * 0.9;
          float n = fbm(qw + vec2(uTime * 0.011, -uTime * 0.007));
          float fine = vnoise(qw * 7.0 - uTime * 0.02) - 0.5; // mottling
          float n2 = fbm(q * 0.9 + w * 0.6 + vec2(7.3 - uTime * 0.006, 2.1 + uTime * 0.004));
          float ridge = 1.0 - abs(2.0 * vnoise(qw * 2.4 + 3.1) - 1.0); // veins
          float m1 = smoothstep(0.40, 0.78, n + fine * 0.10);
          float m2 = smoothstep(0.50, 0.86, n2 + fine * 0.08);
          col += uPatch * m1 * (0.55 + 0.45 * g) * (0.8 + 0.4 * fine) * uAbout;
          col += uPatch2 * (m2 + pow(ridge, 6.0) * 0.35 * m1) * uAbout;
        }

        gl_FragColor = vec4(col, 1.0); // linear, half-float target
      }`,
  });
  const field = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType, // the patches are ~1/255 bright: 8 bits would band
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const fieldScene = new THREE.Scene();
  const fieldQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fieldMaterial);
  fieldQuad.frustumCulled = false;
  fieldScene.add(fieldQuad);
  const fieldCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  uniforms.tField = { value: field.texture };

  // full-resolution composite in the scene: upsampled field + dither + grain
  const material = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 1.0, 1.0); // full screen, far plane
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tField;
      uniform float uAmount, uTime, uGrain;
      varying vec2 vUv;
      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      void main() {
        vec3 col = texture2D(tField, vUv).rgb;
        // triangular dither (about +-0.5/255) against banding
        float dn = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453)
                 + fract(sin(dot(gl_FragCoord.xy, vec2(39.3468, 11.135))) * 24634.6345) - 1.0;
        // applied in (approximate) display space so the grain is one 8-bit
        // step everywhere, including near black
        // fine film grain on top (display space, re-seeded every frame)
        float gr = hash12(gl_FragCoord.xy + fract(uTime * 7.31) * 517.0) - 0.5;
        vec3 d = pow(max(col, 0.0), vec3(1.0 / 2.2)) + dn * (0.5 / 255.0) * uAmount + gr * uGrain;
        col = pow(max(d, 0.0), vec3(2.2));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return {
    object: mesh,
    uniforms,
    setAspect(a) { uniforms.uAspect.value = a; },
    // field target size (device px of the scene x CONFIG.render.backgroundScale)
    setSize(w, h) { field.setSize(Math.max(2, Math.round(w)), Math.max(2, Math.round(h))); },
    // draws the low-res field; call before rendering the scene
    render(renderer) {
      if (!mesh.visible) return;
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(field);
      renderer.render(fieldScene, fieldCamera);
      renderer.setRenderTarget(prev);
    },
  };
}
