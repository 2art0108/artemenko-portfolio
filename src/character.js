// Central character. Fully isolated: the rest of the scene only talks to
// the { object, update(dt, t) } handle returned by createCharacter().
// To use your own figure, set CONFIG.character.url to a GLB/GLTF file.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

function fitToHeight(root, height, yOffset) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const s = height / (size.y || 1);
  root.scale.multiplyScalar(s);
  root.updateMatrixWorld(true);
  box.setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  root.position.sub(center);
  root.position.y += yOffset;
}

// Character-only tone mapping. The scene renders into an offscreen target, so
// three.js applies no tone mapping there (and the background must keep its
// exact colours anyway). The character's own materials therefore compress
// their highlights in-shader: exposure, then a filmic curve, so bright cloth
// rolls off instead of clipping while blacks and base colours stay intact.
// Only the shader changes; textures, colour spaces and geometry are untouched.
const TONE = { neutral: 'NeutralToneMapping', agx: 'AgXToneMapping', aces: 'ACESFilmicToneMapping' };
function applyCharacterLook(material, look, cloth, mats) { // look = CONFIG.character.render, cloth = CONFIG.character.cloth, mats = CONFIG.character.materials (region mask present)
  const fn = TONE[look.toneMapping];
  if (!fn) return null;
  const uniforms = {
    uCharExposure: { value: look.exposure }, uRoughLift: { value: look.roughnessLift || 0 },
    uClothTime: { value: 0 }, uClothAmp: { value: 0 }, uClothNormal: { value: cloth?.normal || 0 },
    uClothFreq: { value: (cloth?.freq || 0) * 6.2832 }, uClothSpeed: { value: cloth?.speed || 0 }, uClothScale: { value: 1 },
  };
  if (mats) {
    const S = mats.skin || {}, G = mats.glasses || {}, K = mats.sneakers || {};
    Object.assign(uniforms, {
      uSkinRough: { value: S.rough ?? 1 }, uSkinNormal: { value: S.normal ?? 1 }, uSkinSharpen: { value: S.sharpen ?? 0 }, uSkinSpec: { value: S.spec ?? 1 },
      uGlassRough: { value: G.rough ?? 0.5 }, uGlassSpec: { value: G.spec ?? 1 }, uGlassEnv: { value: G.env ?? 1 },
      uSnkRough: { value: K.rough ?? 0.5 }, uSnkSpec: { value: K.spec ?? 1 }, uSnkEnv: { value: K.env ?? 1 },
      uSnkNormal: { value: K.normal ?? 1 }, uSnkSat: { value: K.sat ?? 1 }, uSnkValue: { value: K.value ?? 1 },
    });
  }
  material.userData.look = uniforms; // live tuning handle
  // three.js only adds the tone-mapping functions to a program when the
  // renderer's own tone mapping is on (it is off here), so bring them in,
  // with their exposure uniform renamed to the character's own.
  const pars = THREE.ShaderChunk.tonemapping_pars_fragment.replace(/toneMappingExposure/g, 'uCharExposure');
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    if (mats) {
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'attribute vec3 aMat;\nvarying vec3 vMat;\nvoid main() {\n\tvMat = aMat;');
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `varying vec3 vMat; // x skin, y glasses, z sneakers
uniform float uSkinRough, uSkinNormal, uSkinSharpen, uSkinSpec, uGlassRough, uGlassSpec, uGlassEnv;
uniform float uSnkRough, uSnkSpec, uSnkEnv, uSnkNormal, uSnkSat, uSnkValue;
void main() {`)
        // skin: crisper base colour (negative mip bias); sneakers: richer pink
        .replace('#include <map_fragment>', `#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	if ( vMat.x > 0.001 ) sampledDiffuseColor = mix( sampledDiffuseColor, texture( map, vMapUv, uSkinSharpen ), vMat.x );
	diffuseColor *= sampledDiffuseColor;
#endif
	float snkL = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, max( mix( vec3( snkL ), diffuseColor.rgb, uSnkSat ) * uSnkValue, 0.0 ), vMat.z );`)
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n\tmetalnessFactor *= 1.0 - max( vMat.y, vMat.z );')
        .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;',
          'mapN.xy *= normalScale * max( 0.0, 1.0 + ( uSkinNormal - 1.0 ) * vMat.x + ( uSnkNormal - 1.0 ) * vMat.z - vMat.y );'))
        // glossy glasses and patent sneakers: stronger highlights and reflections
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
	reflectedLight.directSpecular *= 1.0 + ( uSkinSpec - 1.0 ) * vMat.x + ( uGlassSpec - 1.0 ) * vMat.y + ( uSnkSpec - 1.0 ) * vMat.z;
	reflectedLight.indirectSpecular *= 1.0 + ( uGlassEnv - 1.0 ) * vMat.y + ( uSnkEnv - 1.0 ) * vMat.z;`);
    }
    if (cloth) shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${CLOTH_GLSL}\nvoid main() {`)
      // wave + shading tilt, after the normal is skinned (skinMatrix exists)
      .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
	float clothW = 0.0;
	#ifdef USE_SKINNING
	if (aCloth > 0.0) {
		vec3 cg;
		clothW = clothWave(position * uClothScale, cg) * aCloth;
		vec3 g = (skinMatrix * vec4(cg, 0.0)).xyz / uClothFreq;
		objectNormal = normalize(objectNormal - g * uClothNormal * aCloth);
	}
	#endif`)
      // displacement along the (skinned) normal, after skinning
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n\ttransformed += objectNormal * clothW * uClothAmp;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${pars}\nuniform float uRoughLift;\nvoid main() {`)
      // matte the cloth a little: roughness eased toward 1 (texture untouched)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\tfloat roughPre = roughnessFactor;\n\troughnessFactor = mix(roughnessFactor, 1.0, uRoughLift);' + (mats
        // skin keeps its texture roughness (no cloth lift), a little smoother;
        // glasses and sneakers get their own glossy values
        ? '\n\troughnessFactor = mix(roughnessFactor, roughPre * uSkinRough, vMat.x);\n\troughnessFactor = mix(roughnessFactor, uGlassRough, vMat.y);\n\troughnessFactor = mix(roughnessFactor, uSnkRough, vMat.z);'
        : ''))
      .replace('#include <tonemapping_fragment>', `gl_FragColor.rgb = ${fn}( gl_FragColor.rgb );`);
  };
  material.customProgramCacheKey = () => `character-look-${fn}${cloth ? '-cloth' : ''}${mats ? '-mats' : ''}`;
  material.needsUpdate = true;
  return uniforms;
}

// Airflow over the clothing (free fall): two soft travelling waves rising up
// the body (air streaming past from below) in rest-pose coordinates, so the
// pattern sticks to the fabric. Returns the wave (-1..1) and its gradient.
const CLOTH_GLSL = /* glsl */ `
attribute float aCloth;
uniform float uClothTime, uClothAmp, uClothNormal, uClothFreq, uClothSpeed, uClothScale;
float clothWave(vec3 p, out vec3 g) {
  vec3 d1 = normalize(vec3(0.22, 1.0, 0.12));
  vec3 d2 = normalize(vec3(-0.35, 1.0, -0.25));
  float f1 = uClothFreq, f2 = uClothFreq * 1.63;
  float wob = sin(p.x * f1 * 0.37 + uClothTime * 0.41) * 0.8; // slow lateral meander
  float a1 = dot(p, d1) * f1 - uClothTime * uClothSpeed + wob;
  float a2 = dot(p, d2) * f2 - uClothTime * uClothSpeed * 1.37 + 1.7;
  g = d1 * cos(a1) * 0.62 * f1 + d2 * cos(a2) * 0.38 * f2;
  return sin(a1) * 0.62 + sin(a2) * 0.38;
}
`;

// Per-vertex material regions (x skin, y glasses, z sneakers) for the
// per-region finish in applyCharacterLook. Built once at load from the skin
// weights (head / neck / hands, head, feet), the base colour texture sampled
// at each vertex's UV (skin = warm mid tones, glasses = near black, sneakers
// = saturated pink) and, for the glasses, the rest-pose eye band at the front
// of the face (so the beard, brows and hair stay matte).
function addRegionMask(mesh, mats) {
  const geo = mesh.geometry, map = mesh.material?.map, img = map?.image;
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, uv = geo.attributes.uv, pos = geo.attributes.position;
  if (!si || !sw || !uv || !img || !mesh.skeleton) return false;
  const N = 1024;
  let px;
  try {
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(N, N) : Object.assign(document.createElement('canvas'), { width: N, height: N });
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0, N, N);
    px = cx.getImageData(0, 0, N, N).data;
  } catch (e) { console.warn('character: region mask skipped', e); return false; }
  const group = mesh.skeleton.bones.map((b) => {
    const n = b.name.replace(/^mixamorig:?/, '').replace(/^(Left|Right)/, '');
    return /^Head/.test(n) ? 1 : /^Neck/.test(n) ? 2 : /^Hand/.test(n) ? 3 : /^(Foot|ToeBase|Toe)/.test(n) ? 4 : 0;
  });
  const band = mats.glasses?.glassesBand || [Infinity, -Infinity, 0];
  const out = new Float32Array(si.count * 3);
  const fr = (x) => x - Math.floor(x);
  for (let i = 0; i < si.count; i++) {
    let head = 0, skinW = 0, foot = 0;
    for (let k = 0; k < 4; k++) {
      const gi = group[si.getComponent(i, k)], w = sw.getComponent(i, k);
      if (gi === 1) head += w;
      if (gi >= 1 && gi <= 3) skinW += w;
      if (gi === 4) foot += w;
    }
    if (skinW < 0.05 && foot < 0.05) continue;
    const x = Math.min(N - 1, Math.floor(fr(uv.getX(i)) * N));
    const yv = fr(uv.getY(i));
    const y = Math.min(N - 1, Math.floor((map.flipY ? 1 - yv : yv) * N));
    const j = (y * N + x) * 4, r = px[j] / 255, g = px[j + 1] / 255, b = px[j + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const sat = mx ? (mx - mn) / mx : 0;
    let hue = 0;
    if (mx > mn) {
      hue = mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
      hue = (hue * 60 + 360) % 360;
    }
    const skinCol = (hue >= 330 || hue < 45) && sat > 0.12 && sat < 0.8 && lum > 0.08 && lum < 0.9;
    const pink = (hue > 300 || hue < 20) && sat > 0.35;
    const py = pos.getY(i), pz = pos.getZ(i);
    out[i * 3] = skinCol ? Math.min(1, skinW) : 0;
    out[i * 3 + 1] = lum < 0.09 && head > 0.5 && py >= band[0] && py <= band[1] && pz > band[2] ? 1 : 0;
    out[i * 3 + 2] = pink ? Math.min(1, foot) : 0;
  }
  geo.setAttribute('aMat', new THREE.BufferAttribute(out, 3));
  return true;
}

// Per-vertex cloth mask from the skin weights: 1 on clothing, 0 on the head,
// hands / fingers and feet (sneakers), soft across the borders.
function addClothMask(mesh, cloth) {
  const geo = mesh.geometry, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  if (!si || !sw || !mesh.skeleton) return false;
  const ex = cloth.exclude || {};
  const match = (name, list) => (list || []).some((n) => name.replace(/^mixamorig:?/, '').startsWith(n));
  const weightOf = mesh.skeleton.bones.map((b) => {
    const n = b.name.replace(/^mixamorig:?/, '').replace(/^(Left|Right)/, '');
    return match(n, ex.full) ? 1 : match(n, ex.partial) ? 0.5 : 0;
  });
  const mask = new Float32Array(si.count);
  for (let i = 0; i < si.count; i++) {
    let e = 0;
    for (let k = 0; k < 4; k++) e += weightOf[si.getComponent(i, k)] * sw.getComponent(i, k);
    const x = Math.min(1, Math.max(0, (e - 0.15) / 0.6)); // soft border
    mask[i] = 1 - x * x * (3 - 2 * x);
  }
  geo.setAttribute('aCloth', new THREE.BufferAttribute(mask, 1));
  geo.computeBoundingBox();
  return geo.boundingBox.max.y - geo.boundingBox.min.y || 1; // rest height (object units)
}

// Downscale a texture whose largest side exceeds max (GPU + RAM: a 4096
// map with mips is ~85 MB of VRAM, 2048 is ~21 MB). Done once on load; the
// original decoded bitmap is released.
function limitTexture(t, max) {
  const img = t?.image;
  const w = img?.width, h = img?.height;
  if (!max || !w || !h || Math.max(w, h) <= max) return;
  const k = max / Math.max(w, h);
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  img.close?.();
  t.image = c;
  t.needsUpdate = true;
}

async function loadGLTF(cfg, renderer) {
  const gltf = await new GLTFLoader().loadAsync(cfg.url);
  const model = gltf.scene;
  const aniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  let cloth = null;
  model.traverse((o) => {
    if (o.isMesh) {
      o.frustumCulled = false; // skinned meshes have stale bounds
      if (o.material) {
        o.material.fog = false;
        // sharper texture sampling at grazing angles (sampler setting only)
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) {
          const t = o.material[k];
          limitTexture(t, cfg.maxTextureSize);
          if (t && t.anisotropy < aniso) { t.anisotropy = aniso; t.needsUpdate = true; }
        }
        const h = o.isSkinnedMesh && cfg.cloth ? addClothMask(o, cfg.cloth) : false;
        const m = o.isSkinnedMesh && cfg.materials ? addRegionMask(o, cfg.materials) : false;
        const u = cfg.render ? applyCharacterLook(o.material, cfg.render, h ? cfg.cloth : null, m ? cfg.materials : null) : null;
        if (u && h) { // amplitude as a fraction of the rest height, in object units
          u.uClothScale.value = 1 / h;
          u.uClothAmp.value = cfg.cloth.amp * h;
          cloth = u;
        }
      }
    }
  });

  // 'pose': procedural skeleton pose + drift (embedded clips are ignored);
  // 'loop' / 'scrub': play the embedded clip. The pose is only applied on the
  // first update, so the height fit below measures the rest pose.
  const mode = cfg.animation.mode;
  let driver = null;
  if (mode === 'pose') driver = createPoseDriver(model, cfg.animation);
  else if (gltf.animations.length) driver = (mode === 'loop' ? createLoopDriver : createScrollDriver)(model, gltf.animations, cfg.animation);

  // Wrap so fitting / floating never fights the model's own transforms.
  const pivot = new THREE.Group();
  const tilt = new THREE.Group(); // whole-body backward tilt about the body centre
  const inner = new THREE.Group();
  inner.add(model);
  tilt.add(inner);
  pivot.add(tilt);
  fitToHeight(inner, cfg.height, cfg.yOffset);
  tilt.rotation.x = -(cfg.tilt || 0) * Math.PI / 180; // negative = top goes back, legs forward
  model.rotation.y += cfg.rotationY || 0;
  return { pivot, driver, cloth };
}

// Procedural levitation pose (mode 'pose'). Works on a Mixamo skeleton in
// model space (+x = character's left, +y up, +z toward the camera), so the
// pose does not depend on each bone's local axes:
// - torso / neck / head: model-space rotations, accumulating down the spine
//   (each bone's rotation is expressed in the rest frame and carried by its
//   parents: local = parentRest^-1 * R * rest);
// - limbs: target directions. The upper segment swings onto its direction,
//   then twists about its own axis (capped) so the rig's rest hinge (from
//   the rest bend of elbow / knee) lies in the desired bend plane; the lower
//   segment then bends about that hinge only, so elbows and knees always bend
//   the anatomical way and the skin never wraps around the joint.
// Every part drifts on its own slow, incommensurate sines (zero gravity).
// Shoulders, wrists, fingers (curl about each hand's own curl axis, taken
// from the rig's rest curl) and ankles drift too, each on its own channel
// and pace (distal parts a little quicker), so nothing moves in sync.
// Scroll 'carry' (-1..1) makes the limbs trail the vortex a little.
// The cursor look (spine2 / neck / head) is layered on top every frame.
const DEG = Math.PI / 180;
function createPoseDriver(model, a) {
  const V = THREE.Vector3, Q = THREE.Quaternion;
  const find = (n) => {
    let b = null;
    model.traverse((o) => { if (!b && o.isBone && (o.name === n || o.name.endsWith('mixamorig' + n) || o.name.endsWith(':' + n))) b = o; });
    if (!b) throw new Error(`pose: bone "${n}" not found`);
    return b;
  };
  model.updateMatrixWorld(true);
  const invModel = model.getWorldQuaternion(new Q()).invert();
  const worldQ = (o) => invModel.clone().multiply(o.getWorldQuaternion(new Q()));

  const NAMES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
    'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
    'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
  const B = {};
  const restL = new Map(), restW = new Map(), parentRestW = new Map();
  for (const n of NAMES) {
    const b = (B[n] = find(n));
    restL.set(b, b.quaternion.clone());
    restW.set(b, worldQ(b));
    parentRestW.set(b, worldQ(b.parent));
  }
  const AXIS = new V(0, 1, 0); // Mixamo / glTF bones point along local +y
  const restDir = (b) => AXIS.clone().applyQuaternion(restW.get(b));

  // rest hinge of each 2-segment limb, stored in the upper bone's local frame
  const limbs = {};
  for (const [key, up, lo, end] of [
    ['armL', 'LeftArm', 'LeftForeArm', 'LeftHand'], ['armR', 'RightArm', 'RightForeArm', 'RightHand'],
    ['legL', 'LeftUpLeg', 'LeftLeg', 'LeftFoot'], ['legR', 'RightUpLeg', 'RightLeg', 'RightFoot'],
  ]) {
    let h = new V().crossVectors(restDir(B[up]), restDir(B[lo])).normalize();
    // legs: the rest legs are almost straight, so their slight rest bend
    // gives an unreliable hinge (legs twist and feet splay out). Derive the
    // knee hinge from the rest foot direction instead: the knee bends
    // toward where the toes point, so feet stay aligned with the knees.
    let toe = null;
    if (key.startsWith('leg')) try { toe = find(up.replace('UpLeg', 'ToeBase')); } catch { /* no toe bone: keep the rest-bend hinge */ }
    if (toe) {
      const toModel = model.matrixWorld.clone().invert();
      const fwd = toe.getWorldPosition(new V()).applyMatrix4(toModel)
        .sub(B[end].getWorldPosition(new V()).applyMatrix4(toModel));
      const u = restDir(B[up]);
      fwd.addScaledVector(u, -fwd.dot(u)).normalize();
      h = new V().crossVectors(u, fwd.negate()).normalize();
    }
    limbs[key] = { up: B[up], lo: B[lo], end: B[end], hinge: h.applyQuaternion(restW.get(B[up]).clone().invert()) };
  }

  // fingers: curl axis per hand from the rest curl of index / middle / ring
  // (sum of base x tip cross products, so straighter fingers weigh less)
  const optional = (n) => { try { return find(n); } catch { return null; } };
  const dirW = (b) => AXIS.clone().applyQuaternion(worldQ(b));
  const fingers = [];
  const FC = a.fingers || {};
  for (const side of ['Left', 'Right']) {
    const curlAxis = (names) => {
      const ax = new V();
      for (const f of names) {
        const b1 = optional(`${side}Hand${f}1`), b3 = optional(`${side}Hand${f}3`);
        if (b1 && b3) ax.add(new V().crossVectors(dirW(b1), dirW(b3)));
      }
      return ax.lengthSq() > 1e-8 ? ax.normalize() : null;
    };
    const hand = curlAxis(['Index', 'Middle', 'Ring']);
    const thumb = curlAxis(['Thumb']);
    const list = [['Index', hand, 0], ['Middle', hand, 1], ['Ring', hand, 2], ['Pinky', hand, 3], ['Thumb', thumb, 4]];
    for (const [f, ax, i] of list) {
      if (!ax) continue;
      for (let seg = 1; seg <= 3; seg++) {
        const b = optional(`${side}Hand${f}${seg}`);
        if (!b) continue;
        fingers.push({
          b, restL: b.quaternion.clone(),
          axisL: ax.clone().applyQuaternion(worldQ(b).invert()),
          curl: (FC.curl?.[i] ?? 0) * (FC.segment?.[seg - 1] ?? 1),
          seed: 40 + i * 3 + (side === 'Left' ? 0 : 17), lag: seg * 0.35,
          amp: i === 4 ? 0.6 : 1,
        });
      }
    }
  }
  const fq = new THREE.Quaternion();

  const posedW = new Map();
  const parentW = (b) => posedW.get(b.parent) || parentRestW.get(b);
  const setWorld = (b, W) => { b.quaternion.copy(parentW(b).clone().invert().multiply(W)); posedW.set(b, W); };
  const keep = (b) => { b.quaternion.copy(restL.get(b)); posedW.set(b, parentW(b).clone().multiply(restL.get(b))); };
  const rotRest = (b, R) => {
    const L = parentRestW.get(b).clone().invert().multiply(R).multiply(restW.get(b));
    b.quaternion.copy(L);
    posedW.set(b, parentW(b).clone().multiply(L));
  };
  const eul = new THREE.Euler();
  const qFromDeg = (d) => new Q().setFromEuler(eul.set(d[0] * DEG, d[1] * DEG, d[2] * DEG, 'YXZ'));
  const maxTwist = (a.maxTwist ?? 95) * DEG;
  const tmp = new V(), tmp2 = new V();
  let lastTwist = {};

  function solveLimb(key, du, dl, endBend, endRoll = 0) {
    const L = limbs[key];
    // 1. swing the upper segment onto its direction
    let W = parentW(L.up).clone().multiply(restL.get(L.up));
    W = new Q().setFromUnitVectors(AXIS.clone().applyQuaternion(W), du).multiply(W);
    // 2. twist about it so the hinge lies in the bend plane (du x dl)
    const n = tmp.crossVectors(du, dl);
    if (n.lengthSq() > 1e-6) {
      n.normalize();
      const h = L.hinge.clone().applyQuaternion(W);
      const tw = THREE.MathUtils.clamp(Math.atan2(du.dot(tmp2.crossVectors(h, n)), h.dot(n)), -maxTwist, maxTwist);
      lastTwist[key] = tw / DEG;
      W = new Q().setFromAxisAngle(du, tw).multiply(W);
    }
    setWorld(L.up, W);
    // 3. bend the lower segment about the hinge onto its direction
    let W2 = W.clone().multiply(restL.get(L.lo));
    W2 = new Q().setFromUnitVectors(AXIS.clone().applyQuaternion(W2), dl).multiply(W2);
    setWorld(L.lo, W2);
    // 4. hand / foot: rest relative to the lower segment, plus a bend about
    // the limb hinge (wrist extension / pointed toes)
    const hinge = L.hinge.clone().applyQuaternion(W).normalize();
    const W3 = new Q().setFromAxisAngle(dl, endRoll * DEG) // small side-to-side roll
      .multiply(new Q().setFromAxisAngle(hinge, endBend * DEG))
      .multiply(W2.clone().multiply(restL.get(L.end)));
    setWorld(L.end, W3);
  }

  // drift: two incommensurate sines per channel, fixed random-ish phases
  const D = a.drift;
  const wob = (t, seed) => Math.sin(t * 6.2832 * (0.6 + 0.8 * ((seed * 0.618) % 1)) + seed * 2.3) * 0.65
    + Math.sin(t * 6.2832 * 1.618 * (0.6 + 0.5 * ((seed * 0.371) % 1)) + seed * 5.1) * 0.35;
  const drift3 = (t, seed, amp) => [wob(t, seed) * amp, wob(t, seed + 11) * amp, wob(t, seed + 23) * amp];
  const add = (d, w) => [d[0] + w[0], d[1] + w[1], d[2] + w[2]];
  const lagQ = new Q();
  const dir = (v, t, seed, amp) => { // target direction, wobbling in a small cone
    const d = new V(...v).normalize();
    const w = drift3(t, seed, amp * DEG);
    return d.applyEuler(eul.set(w[0], w[1], w[2])).applyQuaternion(lagQ).normalize();
  };

  // slow circular drift: offset the direction around a small cone (two
  // perpendicular sines, slightly different rates: elliptical, precessing)
  const pa = new V(), pb = new V(), UPV = new V(0, 1, 0), FWD = new V(0, 0, 1);
  // The cone's reference axis comes from the limb's constant posed
  // direction (base), then is projected perpendicular to the current d. It
  // used to be picked from the wobbling d itself (up vs forward at
  // |d.y| = 0.9), which flipped the basis whenever a limb hovered near that
  // threshold (the left thigh / shin) and made the lower leg twitch.
  const ref0 = new V();
  const circ = (d, t, seed, amp, base) => {
    if (!amp) return d;
    const b = ref0.set(...base).normalize();
    pa.crossVectors(b, Math.abs(b.y) < 0.9 ? UPV : FWD).normalize();
    pa.addScaledVector(d, -pa.dot(d)).normalize(); // perpendicular to d, continuous
    pb.crossVectors(d, pa);
    const f = 6.2832 * (0.55 + 0.5 * ((seed * 0.618) % 1)), ph = seed * 1.7;
    const r = amp * DEG;
    return d.addScaledVector(pa, Math.sin(t * f + ph) * r).addScaledVector(pb, Math.cos(t * f * 1.09 + ph) * r * 0.8).normalize();
  };
  // gentle bend / extend: move the lower segment toward (or away from) the
  // upper one's direction, keeping the bend plane
  const flex = (dl, du, k) => dl.addScaledVector(tmp.subVectors(du, dl), k).normalize();
  const CI = a.circle || {}, FX = a.flex || {}, RO = a.rotate || {};
  const limbDirs = (S, t, s0, ampU, ampL, cu, cl, fk) => {
    const du = circ(dir(S.upper, t, s0, ampU), t * 0.8, s0 + 50, cu, S.upper);
    const dl = circ(dir(S.lower, t * 1.07, s0 + 1, ampL), t * 0.93, s0 + 51, cl, S.lower);
    return [du, flex(dl, du, wob(t * 0.9, s0 + 60) * fk)];
  };

  // thighs: the idle drift may spread the legs but never bring a thigh
  // closer to the midline than its posed direction. The sideways component
  // (model x; side = +1 left, -1 right) is soft-clamped (smooth, no kink)
  // to the pose value, a slow outward-only swing is added, and y / z are
  // rescaled so the direction stays unit length with x exactly as set.
  const spreadOnly = (du, base, side, t, seed, spreadDeg = 0) => {
    const bx = base[0] / Math.hypot(...base);
    const o = side * (du.x - bx), k = 0.02;
    const soft = 0.5 * (o + Math.sqrt(o * o + k * k)) - 0.5 * k; // >= 0, ~o when o >> k
    const wave = (0.5 - 0.5 * Math.cos(t * 6.2832 * (0.5 + 0.3 * ((seed * 0.618) % 1)) + seed)) * Math.sin(spreadDeg * DEG);
    const x = THREE.MathUtils.clamp(bx + side * (soft + wave), -0.95, 0.95);
    const yz = Math.hypot(du.y, du.z) || 1, f = Math.sqrt(1 - x * x) / yz;
    du.set(x, du.y * f, du.z * f);
  };

  let clock = 0;
  let boost = 0;
  let real = 0; // real-time clock (breath)
  const { chain, applyLook } = rig(model);

  function pose(t, carry) {
    posedW.clear();
    const T = a.torso, C = a.carry || { limbs: 0, hips: 0 };
    // limbs trail the vortex: their targets turn against the spin a little
    lagQ.setFromEuler(eul.set(0, -carry * C.limbs * DEG, carry * C.limbs * 0.4 * DEG, 'YXZ'));
    const breath = Math.sin(real * 6.2832 * (a.breath?.rate ?? 0)) * (a.breath?.amp ?? 0);
    rotRest(B.Hips, qFromDeg(add(add(T.hips, drift3(t, 1, D.torso)), [0, carry * C.hips, -carry * C.hips * 0.6])));
    rotRest(B.Spine, qFromDeg(add(T.spine, drift3(t, 2, D.torso * 0.7))));
    rotRest(B.Spine1, qFromDeg(add(add(T.spine1, drift3(t, 3, D.torso * 0.7)), [breath, 0, 0])));
    rotRest(B.Spine2, qFromDeg(add(T.spine2, drift3(t, 4, D.torso * 0.7))));
    rotRest(B.Neck, qFromDeg(add(a.neck, drift3(t, 5, D.head * 0.6))));
    rotRest(B.Head, qFromDeg(add(a.head, drift3(t, 6, D.head))));
    // shoulders (clavicles): small independent shrug / roll, a bit slower
    // shoulders (clavicles): relaxed base offset, then an independent slow
    // shrug / roll per side plus a slow rotation loop
    const SH = a.shoulders || { left: [0, 0, 0], right: [0, 0, 0] };
    const sr = RO.shoulders || 0;
    rotRest(B.LeftShoulder, qFromDeg(add(add(SH.left, drift3(t * 0.85, 31, D.shoulders)),
      [Math.sin(t * 4.1 + 0.3) * sr, 0, Math.cos(t * 3.7 + 0.3) * sr])));
    rotRest(B.RightShoulder, qFromDeg(add(add(SH.right, drift3(t * 0.9, 34, D.shoulders)),
      [Math.sin(t * 3.5 + 2.2) * sr, 0, Math.cos(t * 3.9 + 2.2) * sr])));
    const A = a.arms, G = a.legs;
    const th = t * 1.3; // wrists / ankles a little quicker than the limbs
    const wr = RO.wrists || 0;
    const [aLu, aLl] = limbDirs(A.left, t, 7, D.arms, D.elbows, CI.arms, CI.forearms, FX.elbows || 0);
    solveLimb('armL', aLu, aLl, A.left.hand + wob(th, 9) * D.hands, wob(th, 27) * D.hands * 0.7 + wob(th * 0.8, 71) * wr);
    const [aRu, aRl] = limbDirs(A.right, t, 10, D.arms, D.elbows, CI.arms, CI.forearms, FX.elbows || 0);
    solveLimb('armR', aRu, aRl, A.right.hand + wob(th, 13) * D.hands, wob(th, 29) * D.hands * 0.7 + wob(th * 0.75, 73) * wr);
    const [lLu, lLl] = limbDirs(G.left, t, 14, D.legs, D.knees, CI.thighs, CI.shins, FX.knees || 0);
    spreadOnly(lLu, G.left.upper, 1, t, 14, G.spread);
    solveLimb('legL', lLu, lLl, G.left.foot + wob(th, 16) * D.ankles, (G.left.toeOut || 0) + wob(th, 35) * D.ankles * 0.4);
    const [lRu, lRl] = limbDirs(G.right, t, 17, D.legs, D.knees, CI.thighs, CI.shins, FX.knees || 0);
    spreadOnly(lRu, G.right.upper, -1, t, 17, G.spread);
    solveLimb('legR', lRu, lRl, G.right.foot + wob(th, 19) * D.ankles, -(G.right.toeOut || 0) + wob(th, 37) * D.ankles * 0.4);
    // fingers: a relaxed cascade (pinky curls most) plus a slow, per-finger
    // drift that ripples base to tip
    const tf = t * 1.6;
    for (const F of fingers) {
      const ang = (F.curl + wob(tf - F.lag, F.seed) * D.fingers * F.amp) * DEG;
      F.b.quaternion.copy(F.restL).multiply(fq.setFromAxisAngle(F.axisL, ang));
    }
  }

  return {
    hasLook: chain.length > 0,
    get debug() { return { mode: 'pose', clock, twist: { ...lastTwist }, rate: 1 + boost }; },
    update(dt, velocity, yaw = 0, pitch = 0, carry = 0) {
      const target = Math.min(1, Math.abs(velocity) / a.velocityRef) * a.scrollBoost;
      boost += (target - boost) * (1 - Math.exp(-(target > boost ? a.rise : a.fall) * dt));
      clock += Math.min(dt, 0.1) * D.speed * (1 + boost);
      real += Math.min(dt, 0.1);
      pose(clock, carry);
      applyLook(yaw, pitch);
    },
  };
}

// Scroll-scrubbed animation (mode 'scrub', used by the earlier placeholder).
// Two actions are blended: a frozen rest pose and a short motion segment.
// Scroll velocity moves the playhead through the segment (ping-pong, signed)
// and raises the motion weight; when scrolling stops the weight eases back
// to the rest pose. The root bone's horizontal translation is locked so the
// figure stays centred.
function createScrollDriver(model, animations, a) {
  const clip = typeof a.clip === 'string'
    ? THREE.AnimationClip.findByName(animations, a.clip)
    : animations[a.clip] || animations[0];
  const fps = 30;
  const mixer = new THREE.AnimationMixer(model);
  mixer.timeScale = 0; // time is driven manually

  const restFrame = Math.round(a.restAt * fps);
  const restClip = THREE.AnimationUtils.subclip(clip, 'rest', restFrame, restFrame + 1, fps);
  const rest = mixer.clipAction(restClip).play();
  const motion = mixer.clipAction(clip).play();

  const { root, chain, applyLook } = rig(model);

  const [s0, s1] = a.segment;
  const len = s1 - s0;
  let playhead = a.restAt - s0; // seconds into a ping-pong cycle of length 2*len
  let weight = 0;

  const apply = () => {
    const m = ((playhead % (2 * len)) + 2 * len) % (2 * len);
    motion.time = s0 + (m < len ? m : 2 * len - m);
    rest.time = 0;
    motion.setEffectiveWeight(weight);
    rest.setEffectiveWeight(1 - weight);
    mixer.update(0);
  };

  apply();
  const rootRest = root ? root.position.clone() : null;

  return {
    hasLook: chain.length > 0,
    // yaw/pitch in radians (total across the chain)
    update(dt, velocity, yaw = 0, pitch = 0) {
      const speed = Math.abs(velocity);
      const target = Math.min(1, speed / a.velocityRef) * a.amplitude;
      const rate = target > weight ? a.rise : a.fall;
      weight += (target - weight) * (1 - Math.exp(-rate * dt));
      playhead += THREE.MathUtils.clamp(velocity * a.scrub, -a.maxRate, a.maxRate) * dt;
      apply();
      if (root && a.lockRoot) {
        root.position.x = rootRest.x;
        root.position.z = rootRest.z;
      }
      applyLook(yaw, pitch);
    },
  };
}

// Root bone + the bones that share the turn toward the cursor.
function rig(model) {
  let root = null;
  model.traverse((o) => { if (!root && o.isBone && /hips$/i.test(o.name)) root = o; });
  // Look-at chain: the turn toward the cursor is shared across these bones
  // (weights sum to 1) and layered on top of the animated pose every frame.
  const chain = [];
  for (const [re, w] of [[/spine2$/i, 0.15], [/neck$/i, 0.35], [/head$/i, 0.5]]) {
    let bone = null;
    model.traverse((o) => { if (!bone && o.isBone && re.test(o.name)) bone = o; });
    if (bone) chain.push({ bone, w, base: bone.quaternion.clone(), last: new THREE.Quaternion(0, 0, 0, 0) });
  }
  // Layer the look on the animated pose. The mixer skips bones whose
  // value didn't change, so restore the base pose ourselves if the bone
  // still holds last frame's result (otherwise the turn would accumulate).
  const applyLook = (yaw, pitch) => {
    for (let i = 0; i < chain.length; i++) {
      const c = chain[i];
      if (c.bone.quaternion.equals(c.last)) c.bone.quaternion.copy(c.base);
      else c.base.copy(c.bone.quaternion);
      c.bone.rotateY(yaw * c.w);
      c.bone.rotateX(-pitch * c.w);
      c.last.copy(c.bone.quaternion);
    }
  };
  return { root, chain, applyLook };
}

// Looping clip (e.g. an idle) played in real time as the only limb motion.
// Scroll keeps driving it: scroll speed eases the playback rate up (and it
// settles back to normal speed once scrolling stops), so the figure reacts
// to the gallery without a second, procedural layer on its limbs.
function createLoopDriver(model, animations, a) {
  const clip = typeof a.clip === 'string'
    ? THREE.AnimationClip.findByName(animations, a.clip) || animations[0]
    : animations[a.clip] || animations[0];
  const mixer = new THREE.AnimationMixer(model);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopRepeat, Infinity).play();
  action.time = (a.startAt || 0) % clip.duration;
  mixer.update(0);

  const { root, chain, applyLook } = rig(model);
  const rootRest = root ? root.position.clone() : null;
  let boost = 0;

  return {
    hasLook: chain.length > 0,
    get debug() {
      return { clip: clip.name, duration: clip.duration, time: action.time, running: action.isRunning(), weight: action.getEffectiveWeight(), rate: a.speed + boost };
    },
    update(dt, velocity, yaw = 0, pitch = 0) {
      const target = Math.min(1, Math.abs(velocity) / a.velocityRef) * a.scrollBoost;
      const rate = target > boost ? a.rise : a.fall;
      boost += (target - boost) * (1 - Math.exp(-rate * dt));
      mixer.update(Math.min(dt, 0.1) * (a.speed + boost));
      if (root && a.lockRoot) {
        root.position.x = rootRest.x;
        root.position.z = rootRest.z;
      }
      applyLook(yaw, pitch);
    },
  };
}

// Fallback: a clay mannequin frozen mid-jump.
function createMannequin(cfg) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.55, metalness: 0.05 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xff2d55, roughness: 0.4 });
  const g = new THREE.Group();
  const limb = (len, r, m = mat) => {
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 8, 16), m);
    mesh.position.y = -len / 2;
    const joint = new THREE.Group();
    joint.add(mesh);
    return joint;
  };
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.7, 8, 16), mat);
  torso.position.y = 0.55; g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 32, 16), mat);
  head.position.y = 1.32; g.add(head);

  const armL = limb(0.62, 0.11); armL.position.set(0.42, 1.0, 0); armL.rotation.z = 2.5; g.add(armL);
  const armR = limb(0.62, 0.11); armR.position.set(-0.42, 1.0, 0); armR.rotation.z = -2.2; armR.rotation.x = 0.3; g.add(armR);
  const legL = limb(0.75, 0.14); legL.position.set(0.18, 0.12, 0); legL.rotation.z = 0.35; legL.rotation.x = -0.6; g.add(legL);
  const legR = limb(0.75, 0.14); legR.position.set(-0.18, 0.12, 0); legR.rotation.z = -0.2; legR.rotation.x = 0.4; g.add(legR);
  [legL, legR].forEach((leg) => {
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.38), accent);
    shoe.position.set(0, -0.95, 0.08); leg.add(shoe);
  });

  const pivot = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(g);
  pivot.add(inner);
  fitToHeight(inner, cfg.height, cfg.yOffset);
  return { pivot, driver: null };
}

export async function createCharacter(cfg, renderer) {
  // primary model, then the fallback model (own url + animation, everything
  // else shared), then the procedural mannequin
  let result = null;
  let source = 'mannequin';
  const candidates = [['primary', cfg]];
  if (cfg.fallback) candidates.push(['fallback', { ...cfg, ...cfg.fallback }]);
  for (const [name, c] of candidates) {
    try {
      if (!c.url) throw new Error('no url');
      result = await loadGLTF(c, renderer);
      source = name;
      break;
    } catch (err) {
      console.warn(`[character] ${name} model unavailable (${c.url}):`, err.message);
    }
  }
  if (!result) result = createMannequin(cfg);
  const { pivot, driver, cloth } = result;
  const F = cfg.float;
  const L = cfg.look;
  const bones = !!driver?.hasLook;
  // Two critically damped followers (natural ease-in / ease-out, no
  // overshoot): the whole body turns slowly, the head on top of it a little
  // quicker and further, so the head leads and the body catches up.
  const spring = (s, target, w, dt) => {
    s.v += (w * w * (target - s.x) - 2 * w * s.v) * dt;
    s.x += s.v * dt;
  };
  const bodyYaw = { x: 0, v: 0 }, bodyPitch = { x: 0, v: 0 };
  // Scroll 'carry': a soft, slightly under-damped spring toward the
  // (saturated) scroll speed, so the figure is swept along by the vortex
  // and drifts back to idle when scrolling stops, without snapping.
  const V = cfg.vortex;
  const carry = { x: 0, v: 0 };
  let swayClock = 0;
  const headYaw = { x: 0, v: 0 }, headPitch = { x: 0, v: 0 };

  return {
    object: pivot,
    // debug: clip name, playhead, running state (window.__hero.character.animation)
    get animation() { return driver?.debug || null; },
    source, // which model loaded: primary / fallback / mannequin
    // pointer: NDC over the whole viewport (-1..1)
    update(dt, t, pointer, velocity) {
      dt = Math.min(dt, 0.05); // no jump after a stalled frame
      if (cloth) cloth.uClothTime.value = t; // airflow over the clothing
      // toward the side the figure faces: full range; back toward the
      // camera: L.body.front (never a frontal view)
      const toSide = Math.sign(pointer.x) === Math.sign(L.baseYaw || 0);
      spring(bodyYaw, pointer.x * (toSide || L.body.front == null ? L.body.yaw : L.body.front), L.body.response, dt);
      spring(bodyPitch, pointer.y * L.body.pitch, L.body.response, dt);
      spring(headYaw, pointer.x * L.head.yaw, L.head.response, dt);
      spring(headPitch, pointer.y * L.head.pitch, L.head.response, dt);
      const carryTarget = Math.tanh(velocity / V.velocityRef);
      carry.v += (V.stiffness * (carryTarget - carry.x) - V.damping * carry.v) * dt;
      carry.x += carry.v * dt;
      const energy = Math.min(1, Math.abs(carry.x));
      // chest / neck / head turn on top of the body
      if (driver) driver.update(dt, velocity, bones ? headYaw.x : 0, bones ? headPitch.x : 0, carry.x);
      // Weightless float, on the pivot only (the skeleton belongs to the
      // clip and the cursor look): a slow main bob plus a slower, offset
      // drift, so the motion never reads as a mechanical sine.
      pivot.position.y = Math.sin(t * F.speed) * F.amplitude + Math.sin(t * F.speed * 0.41 + 1.3) * F.drift + (this.lift || 0);
      // Subtle body rotation: incommensurate slow sways in yaw / roll / pitch,
      // added to (never replacing) the cursor turn and the scroll lean.
      // While carried, the sway grows and quickens a little (its own clock,
      // so a speed change never jumps the phase).
      const S = F.sway;
      swayClock += dt * (1 + energy * V.swayQuicken);
      const ts = swayClock, grow = 1 + energy * V.swayGrow;
      const swayYaw = (Math.sin(ts * S.speed) * S.yaw + Math.sin(ts * S.speed * 0.57 + 2.1) * S.yaw * 0.4) * grow;
      const swayRoll = Math.sin(ts * S.speed * 1.31 + 0.7) * S.roll * grow;
      const swayPitch = Math.sin(ts * S.speed * 0.83 + 1.9) * S.pitch * grow;
      // whole figure: resting three-quarter turn + slow body follow (the
      // mannequin has no head bones, so it takes the head turn here too)
      const yaw = bodyYaw.x + (bones ? 0 : headYaw.x);
      const pitch = bodyPitch.x + (bones ? 0 : headPitch.x * 0.3);
      // carried: turns with the spin (capped by tanh) and tilts into it
      pivot.rotation.y = (L.baseYaw || 0) + yaw + swayYaw + carry.x * V.yaw;
      pivot.rotation.z = swayRoll + carry.x * V.roll;
      const lean = THREE.MathUtils.clamp(velocity * 0.8, -0.12, 0.12);
      pivot.rotation.x += ((-pitch + lean + swayPitch) - pivot.rotation.x) * Math.min(1, dt * 2);
    },
  };
}
