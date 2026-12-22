// Edge optics: a "thick glass" band along the top and bottom of the viewport.
// Progressive blur + lens stretch + rippled refraction + RGB split, ramping in
// from CONFIG.optics.start toward the edge. Scroll energy stretches the blur.
//
// Performance: this is the only full-screen pass and it writes straight to
// the canvas (incl. sRGB output). The blur samples the scene target's
// mip chain (regenerated each frame, nearly free on the GPU) with a small
// 8-tap disc on top to hide mip blockiness, so it costs 24 lookups in the
// edge band (was 84 at full resolution) and a single lookup elsewhere.
//
// Cursor ripple (src/ripple.js): applied here, first, as a screen-space
// refraction of the whole scene image, so the background, grid, character
// and About/Contact text all bend in the wake (the HTML UI sits above the
// canvas and is never touched). Posters write alpha 0 into the scene target
// (src/helix.js); the alpha at the pixel and at the displaced lookup masks
// the ripple off, so posters stay crisp (the character in front of a poster
// writes alpha 1 and still ripples). Pixels outside the wake's bounding box
// skip it entirely. A faint sheen (crests brighter) adds the water light.


import * as THREE from 'three';
import { RIPPLE_GLSL } from './ripple.js';

export function createOpticsMaterial(cfg, rippleUniforms, rippleCfg, light) {
  const S = light.screen;
  const axis = new THREE.Vector2(...S.axis).normalize();
  return new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDiffuse: { value: null },
      // About / Contact text: its own full-resolution layer (premultiplied)
      tText: { value: null },
      uText: { value: 0 }, // 1 while there is text to draw
      uTextFade: { value: 0 }, // 1: text melts away inside the edge band (portrait, where it would smear behind the header / footer)
      uTextLod: { value: 0 }, // log2(text / scene resolution): same blur width
      uResolution: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uVelocity: { value: 0 },
      uStart: { value: cfg.start },
      uCentre: { value: cfg.centre },
      uFalloff: { value: cfg.falloff },
      uMaxLod: { value: cfg.blur },
      uChroma: { value: cfg.chroma },
      uDistortion: { value: cfg.distortion },
      uRipple: { value: cfg.ripple },
      uFrost: { value: new THREE.Color(0xffffff) }, // theme background (glass tint)
      uRipAmp: { value: rippleCfg.amp }, // device px, set on resize
      uRipSheen: { value: rippleCfg.sheen },
      // scene light (CONFIG.light): screen-space field from the upper right
      uLightAxis: { value: axis },
      uLightField: { value: new THREE.Vector4(S.left, S.right, S.from, S.to) },
      ...rippleUniforms, // shared objects, updated once per frame
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse, tText;
      uniform float uText, uTextLod, uTextFade;
      uniform vec2 uResolution;
      uniform float uTime, uVelocity, uStart, uMaxLod, uChroma, uDistortion, uRipple, uCentre, uFalloff;
      uniform vec3 uFrost;
      uniform float uRipAmp, uRipSheen;
      uniform vec2 uLightAxis;
      uniform vec4 uLightField;
      varying vec2 vUv;
      ${RIPPLE_GLSL}


      // 8-tap rotated disc (unit radius)
      const vec2 TAPS[8] = vec2[8](
        vec2( 0.92,  0.18), vec2( 0.31,  0.86), vec2(-0.55,  0.62), vec2(-0.95, -0.05),
        vec2(-0.42, -0.71), vec2( 0.29, -0.88), vec2( 0.80, -0.47), vec2( 0.05,  0.05)
      );

      void main() {
        // cursor ripple: displaced lookup, masked off the posters (alpha 0)
        vec2 rdir;
        float rh = ripple(gl_FragCoord.xy, rdir);
        vec2 suv = vUv;
        float rm = 0.0;
        if (rh != 0.0) {
          vec2 off = rdir * rh * uRipAmp / uResolution;
          rm = textureLod(tDiffuse, vUv, 0.0).a;
          rm *= textureLod(tDiffuse, vUv + off * rm, 0.0).a;
          suv = vUv + off * rm;
        }

        float d = abs(vUv.y - 0.5) * 2.0;
        // vertical ramp toward top/bottom x horizontal window around the centre column
        float hx = 1.0 - smoothstep(uCentre, uFalloff, abs(vUv.x - 0.5) * 2.0);
        float e = smoothstep(uStart, 1.0, d) * hx;
        vec3 col;
        vec3 tc = vec3(0.0), ta = vec3(0.0); // text colour and coverage, per channel (RGB split)

        if (e < 0.0005) {
          col = textureLod(tDiffuse, suv, 0.0).rgb;
          if (uText > 0.0) { vec4 t = textureLod(tText, suv, 0.0); tc = t.rgb; ta = vec3(t.a); }
        } else {
          float side = sign(vUv.y - 0.5);
          float e2 = e * e;
          vec2 uv = suv;

          // Lens: pull samples back toward the centre -> content magnifies and
          // smears as it approaches the edge, like looking through a glass rim.
          uv.y -= side * e2 * uDistortion;
          uv.x = 0.5 + (uv.x - 0.5) * (1.0 - e2 * 0.07);
          // Uneven glass: low-frequency rippled refraction.
          uv.x += (sin(uv.y * 26.0 + uTime * 0.7) * 0.6 + sin(uv.y * 63.0 - uTime * 1.1 + uv.x * 9.0) * 0.4) * uRipple * e;
          uv.y += sin(uv.x * 18.0 + uTime * 0.5) * uRipple * 0.6 * e;

          float speed = clamp(abs(uVelocity) * 6.0, 0.0, 1.5);
          float lod = e2 * uMaxLod * (1.0 + speed * 0.25);
          // disc radius matched to the mip footprint, stretched vertically by scroll speed
          vec2 radius = exp2(lod) / uResolution * vec2(1.0, 1.0 + speed * 1.4) * 1.1;

          // Chromatic refraction: split outward (vertical) and radially.
          vec2 ca = (vec2(0.0, side) * 0.8 + (vUv - 0.5) * 0.6) * e2 * uChroma;

          vec3 acc = vec3(0.0);
          for (int i = 0; i < 8; i++) {
            vec2 p = uv + TAPS[i] * radius;
            acc.r += textureLod(tDiffuse, p + ca, lod).r;
            acc.g += textureLod(tDiffuse, p, lod).g;
            acc.b += textureLod(tDiffuse, p - ca, lod).b;
            if (uText > 0.0) {
              float tl = lod + uTextLod * min(lod, 1.0); // (sharp where there is no blur)
              vec4 r = textureLod(tText, p + ca, tl), g = textureLod(tText, p, tl), b = textureLod(tText, p - ca, tl);
              tc += vec3(r.r, g.g, b.b) * 0.125;
              ta += vec3(r.a, g.a, b.a) * 0.125;
            }
          }
          float tf = 1.0 - uTextFade * smoothstep(0.12, 0.6, e);
          tc *= tf; ta *= tf;
          col = acc * 0.125;
          // Faint frost toward the theme background so the edge reads as glass.
          col = mix(col, uFrost, e2 * e * 0.08);
        }
        // water light: crests catch light more than troughs darken
        if (rm > 0.0) col = max(col + uRipSheen * rm * (max(rh, 0.0) * 1.3 + min(rh, 0.0) * 0.4) * (0.7 + 0.3 * rdir.y), 0.0);

        // Scene light: brightness field along the light axis, from the
        // upper-right key down into the shadowed left. Posters (alpha 0) are
        // lit by their world position in their own shader instead, so they
        // are masked out here (MSAA edge alpha blends the two smoothly).
        float lt = smoothstep(uLightField.z, uLightField.w, dot(vUv - 0.5, uLightAxis));
        float field = mix(uLightField.x, uLightField.y, lt);
        float opaque = textureLod(tDiffuse, suv, 0.0).a;
        col *= mix(1.0, field, opaque);
        col = col * (1.0 - ta) + tc; // the text keeps full brightness everywhere

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}
