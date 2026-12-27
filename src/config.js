// Central tuning knobs for the hero. Everything visual is driven from here.

export const CONFIG = {
  render: {
    maxPixelRatio: 1.5,
    maxPixelRatioSmall: 2, // phones and tablets (<= 992px): small, dense screens
    // canvas and About / Contact text: the display's own density up to these
    // limits, independent of the scene resolution above
    canvasRatio: 2, canvasRatioPhone: 3, canvasMaxPixels: 8.5e6,
    maxFps: 60,
    msaa: 4, // samples on the offscreen scene target
    // Performance guards (see README "Performance"):
    // hard cap on rendered pixels (device px of the scene target / canvas):
    // large or high-DPI displays get a lower pixel ratio instead of 4K+ passes
    maxPixels: 4.5e6, // up to ~1730 x 1080 keeps 1.5x; 2560 x 1440 gets ~1.1x (was 1.5x = 8.3 M px)
    // adaptive resolution: GPU time per frame (timer query; frame interval as
    // a fallback) is averaged; above budgetMs the render scale steps down,
    // well below it steps back up (never above 1, never below minScale)
    adaptive: { enabled: true, budgetMs: 11, minScale: 0.6, minScaleNoTimer: 0.75, step: 0.1 },
    // the slow background haze is rendered at this fraction of the
    // resolution (half-float) and upsampled; grain and dither stay full-res
    backgroundScale: 1 / 3,
    // while the project modal is fully open the scene behind its 120px blur
    // is frozen anyway: stop rendering it after the overlay has faded in (s)
    modalFreezeAfter: 0.6,
  },

  // Scene light: one soft key from the upper-right corner, the left side of
  // the scene falling into shadow. Shared by the optics pass (screen-space
  // light field over everything except the posters),
  // the posters (lit by their world position, src/helix.js) and the
  // character's light rig (key direction). No rays or glow: the transition
  // is a smooth gradient only.
  light: {
    // screen field: brightness multiplier across the frame along the light
    // axis (upper-right -> lower-left); `left` at the far-left edge, `right`
    // in the upper-right corner, centre column ~0.9 (character stays lit)
    // whole scene ~12% darker, evenly (was left 0.1 / right 1.2)
    screen: { left: 0.088, right: 1.06, axis: [1, 0.32], from: -0.45, to: 0.4 }, // shadow reaches in toward the character
    // posters: same gradient in world space (x, y along `axis`), so a poster
    // darkens smoothly as it travels from the right into the left side
    posters: { left: 0.18, right: 1.0, axis: [1, 0.25], from: -3.0, to: 3.0 }, // ~11% darker (was 0.2 / 1.12)
  },

  camera: {
    fov: 32,
    distance: 14,
    parallax: 0.5, // mouse-driven camera drift (world units)
  },

  character: {
    // Swap this for your own GLB/GLTF, e.g. './assets/character.glb'.
    // If it fails to load, `fallback` is tried, then a procedural mannequin.
    // Character v3 "Pink Steppers" (Meshy export, same Mixamo rig as v2, one
    // PBR material),
    // web version of assets/character-v3.glb (33.4 -> 5.1 MB): textures at
    // 2048 px in WebP (normal map lossless), unused embedded clip removed,
    // geometry / rig untouched (tools/optimize-character.py). The pose and
    // motion are procedural (mode 'pose').
    url: './assets/character-v3-web.glb',
    // textures larger than this are downscaled on load (GPU memory: the 4K
    // colour + normal maps were ~170 MB of VRAM; the figure never covers
    // more than ~1350 px on screen, so 2048 is the level the GPU samples anyway)
    maxTextureSize: 2048,
    // whole-body backward tilt (degrees) about the character's own lateral
    // axis through the body centre, on top of the pose: the upper body goes
    // back and the legs rise forward together (leg pose untouched)
    tilt: 16, // was 10 -> 14
    height: 5.0, // the model is auto-scaled to this height (world units, measured in the rest pose)
    yOffset: 0.12, // raised (was -0.15)
    rotationY: 0, // base yaw (radians) if your model doesn't face the camera
    // Turn toward the cursor anywhere on screen (radians at the viewport edge).
    // baseYaw: resting three-quarter turn toward screen-left (head and body
    // face the same way). body: the whole figure turns in place (stays
    // centred), slowly. head: the chest / neck / head turn on top of the body,
    // independently, with a wider range and a slightly quicker response.
    // response = critically damped spring rate (higher = quicker, never overshoots).
    look: {
      baseYaw: -0.52, // ~30 deg toward screen-left (turned a little further clockwise; pose unchanged)
      // only the whole figure follows the cursor (smooth critically damped
      // spring, limited range); the head no longer tracks on its own and
      // keeps its posed side turn (animation.neck / head)
      // yaw: range toward the side the figure already faces (more profile);
      // front: smaller range back toward the camera, so the three-quarter
      // view never becomes frontal (baseYaw -0.52 + 0.06 = -0.46 at most)
      body: { yaw: 0.24, front: 0.06, pitch: 0.03, response: 1.4 },
      head: { yaw: 0, pitch: 0, response: 2.3 },
    },
    // Procedural levitation pose (src/character.js, createPoseDriver).
    // Model space: +x = the character's left, +y = up, +z = toward the camera.
    // Torso / neck / head: [pitch, yaw, roll] in degrees about model x / y / z,
    // accumulating down the spine (negative pitch leans back).
    // Limbs: target directions for the upper and lower segment (normalised
    // in code). The upper segment swings onto its direction, then twists
    // about its own axis (capped at maxTwist) so the rig's elbow / knee hinge
    // lies in the bend plane; the lower segment then bends purely about that
    // hinge, so joints always bend the anatomical way. hand / foot: extra
    // bend about the same hinge (degrees: wrist extension / pointed toes).
    animation: {
      mode: 'pose',
      torso: {
        // character v3 (Pink Steppers): the reference levitation pose,
        // mirrored horizontally to suit the key light from the upper right.
        // The pelvis tips the whole upper body ~10 deg further back than
        // upright (the legs are targeted in model space, so they stay
        // forward), hips and chest counter-turned (gentle torso twist), plus
        // a small sideways tilt, so nothing reads as seated.
        hips: [-23, 7, -5], // ~15 deg further back than upright (was -18)
        spine: [2, -4, 3],
        spine1: [1, -4, 2],
        spine2: [0, -3, 2],
      },
      // head turned ~45 deg toward the character's own right relative to
      // the torso, fixed: it does not follow the cursor (only the whole
      // figure does, look.body). Split between neck and head so the neck
      // and hood do not deform; neck pitch keeps the gaze near level
      neck: [7, -19, -2],
      head: [4, -22, -3],
      // clavicles [pitch, yaw, roll] relative to rest: drawn slightly back
      // (open chest), only a trace of lift: the arms are not raised high, so
      // the shoulders and chest do not deform
      shoulders: { left: [0, 7, 2], right: [0, -7, -3] },
      arms: {
        // intermediate height: upper arms reach out to the sides and slightly
        // down (~17-21 deg below horizontal), elbows well away from the
        // torso and bent ~90 deg so the forearms rise forward and up; palms
        // relaxed (neutral wrist), left and right slightly different
        left: { upper: [0.92, -0.3, 0.24], lower: [0.1, 0.76, 0.64], hand: 4 },
        // right: a little lower (~27 deg below horizontal), elbow out to the
        // side and away from the torso, bent ~97 deg. These directions keep
        // the upper arm in its natural roll (twist ~9 deg, was ~27): no
        // shoulder or texture stretching
        right: { upper: [-0.85, -0.45, 0.3], lower: [0.04, 0.68, 0.73], hand: 2 },
      },
      legs: {
        // clearly asymmetric, thighs slightly apart and a little forward
        // (balances the backward lean). Right: thigh forward and down (~60
        // deg hip flexion) with the knee bent well back (~115 deg). Left:
        // long, with a soft ~45 deg bend. Feet stay aligned with the knees.
        // foot: relaxed plantar flex (degrees); toeOut: slight outward turn
        left: { upper: [0.22, -0.9, 0.38], lower: [0.1, -0.88, -0.46], foot: 22, toeOut: 6 },
        right: { upper: [-0.24, -0.48, 0.84], lower: [-0.12, -0.52, -0.85], foot: 26, toeOut: 6 },
        // idle thigh drift may only spread the legs (never bring the thighs
        // closer than the pose above); spread: extra slow outward swing
        // (degrees, each thigh on its own period)
        spread: 4,
      },
      maxTwist: 95, // degrees: cap on upper arm / thigh twist
      // Zero-gravity drift: every part sways on its own slow, incommensurate
      // sines (degrees; speed in Hz). Scroll speeds the drift up a little.
      drift: {
        // thighs (legs) kept small: rotations near the hip deform the mesh
        torso: 2, head: 2, shoulders: 2.4, arms: 4.5, elbows: 6, hands: 6,
        fingers: 5, legs: 2.5, knees: 4, ankles: 4, speed: 0.11, // quicker: reads as falling (0.075 -> 0.095 -> 0.11)
      },
      // slow circular drift of each limb segment (degrees of the cone; each
      // segment on its own period and phase, slightly elliptical so the loops
      // precess instead of repeating) and gentle bend / extend of elbows and
      // knees (fraction of the way toward straight, +/-)
      circle: { arms: 4.5, forearms: 6, thighs: 2, shins: 3 },
      flex: { elbows: 0.14, knees: 0.08 },
      // independent wrist twist (about the forearm) and clavicle rotation
      // on top of the drift above (degrees)
      rotate: { wrists: 9, shoulders: 2.5 },
      // fingers: extra relaxed curl per finger [index, middle, ring, pinky,
      // thumb] (degrees per joint) x per-segment factor
      fingers: { curl: [2, 4, 6, 8, 2], segment: [1, 1.1, 0.8] }, // open palms, softly curved
      breath: { amp: 0.7, rate: 0.2 }, // slow chest rise (degrees, Hz, real time)
      carry: { limbs: 7, hips: 3 }, // degrees the limbs / hips trail the vortex at full carry
      scrollBoost: 0.9, // extra drift speed at full scroll speed
      velocityRef: 0.04,
      rise: 4.0,
      fall: 1.4,
    },
    // Previous character, used if the model above fails to load (it plays
    // its own embedded idle clip; everything else is shared).
    fallback: {
      url: './assets/artem-character.glb',
      animation: {
        // 'loop': the embedded clip plays continuously as the only limb motion
        // (scroll speeds it up); 'scrub': scroll scrubs a short segment
        // (segment / restAt / scrub / maxRate / amplitude, earlier placeholder).
        mode: 'loop',
        clip: 'Zero_Gravity_Idle', // index or name of the clip to use (7.97 s loop)
        speed: 1, // normal playback rate
        scrollBoost: 0.9, // extra playback rate at full scroll speed
        velocityRef: 0.04, // scroll speed that gives the full boost
        rise: 4.0, // how fast the boost builds while scrolling (per second)
        fall: 1.4, // how gently it settles back to normal speed (per second)
        lockRoot: true, // cancel the hips' horizontal travel (keeps the figure centred)
      },
    },
    // Scroll inertia: the faster the carousel spins, the more the figure is
    // swept along (yaw with the spin, roll into it, sway grows), then drifts
    // back to idle. Spring: stiffness / damping (zeta ~0.75, slight float).
    vortex: {
      velocityRef: 0.12, // scroll speed (above idle) that gives ~76% carry
      stiffness: 2.6, damping: 2.4,
      yaw: 0.2, roll: 0.07, // radians at full carry (no spinning)
      swayGrow: 1.4, swayQuicken: 0.9,
    },
    // Works screen scale (was 1.08, now +5%). The three page sizes step up by
    // one even on-screen ratio (+6.5% each): Works < About < Contact. Before,
    // Works -> About was +6.3% and About -> Contact +10.5%.
    // About / Contact scales: about.characterScale, contact.characterScale.
    worksScale: 1.134,
    // whole-body drift on the pivot (limb motion comes from the pose driver / clip)
    float: {
      amplitude: 0.17, speed: 0.5, // main bob (world units, rad/s; amplitude was 0.11)
      drift: 0.065, // slower secondary drift layered on the bob (was 0.045)
      // subtle whole-body rotation (radians), slow and out of phase
      sway: { yaw: 0.045, roll: 0.02, pitch: 0.012, speed: 0.23 },
    },
    // Airflow over the clothing during the fall (src/character.js, vertex
    // shader): soft travelling waves rising up the body, displacing the
    // fabric along its normal and tilting the shading normal a little.
    // Masked by skin weights: head, hands / fingers and feet (sneakers) are
    // excluded, the neck only partly. amp: displacement as a fraction of the
    // body height; normal: shading tilt; freq: waves per body height; speed:
    // radians per second.
    cloth: { amp: 0.0028, normal: 0.17, freq: 7, speed: 2.0, exclude: { full: ['Head', 'Hand', 'Foot', 'ToeBase'], partial: ['Neck'] } },
    // Per-region finish (src/character.js, fragment shader). Regions come from
    // a per-vertex mask built at load from the skin weights, the base colour
    // texture and the rest position: skin = warm, non-dark texels on the
    // head / neck / hands; glasses = near-black head texels in the eye band
    // at the front of the face; sneakers = pink texels on the feet.
    // rough: roughness multiplier (glasses / sneakers: target value);
    // spec / env: direct / reflected specular gain; normal: normal-map
    // strength; sharpen: texture mip bias (negative = crisper); sat: colour
    // saturation; glassesBand: rest-pose [yMin, yMax, zMin] (object units)
    materials: {
      skin: { rough: 0.8, normal: 1.35, sharpen: -0.7, spec: 1.15 },
      glasses: { rough: 0.05, spec: 2.4, env: 3.0, glassesBand: [1.738, 1.798, 0.04] },
      sneakers: { rough: 0.14, spec: 1.9, env: 2.2, normal: 0.45, sat: 1.25, value: 0.95 },
    },
    // Character-only tone mapping (src/character.js, in the material shader):
    // 'neutral' (Khronos PBR Neutral: keeps base colours, rolls highlights
    // off), 'agx', 'aces', or null for none. exposure scales before the curve.
    // roughnessLift: raises the material's roughness toward 1 by this
    // fraction (shader only, textures untouched), so the cloth reads matte
    // instead of leathery while keeping broad directional highlights
    render: { toneMapping: 'neutral', exposure: 1.25, roughnessLift: 0.22 },
    // Lighting (src/main.js). Only the character is lit in the main scene.
    lights: {
      environment: 0.42, // studio reflections strength (subtle specular on jacket, glasses, pants)
      // procedural studio HDR (src/studio.js): panel colour x intensity is
      // the emitted radiance; positions are directions from the character
      studio: {
        room: 0x040706, // near-black walls: no ambient wash
        blur: 0.04,
        panels: [
          { color: 0xfff0e0, intensity: 8, size: [5, 5], position: [6, 7, 4] }, // key softbox (upper right, matches the key light)
          { color: 0xdde8ff, intensity: 0.5, size: [6, 5], position: [-7, 1, 5] }, // fill card
          { color: 0xe4f4ea, intensity: 5, size: [1.2, 9], position: [-5, 2, -7] }, // rim strip L
          { color: 0xe6eeff, intensity: 4, size: [1.2, 9], position: [6, 2, -7] }, // rim strip R
          { color: 0xffffff, intensity: 1.2, size: [6, 6], position: [0, 9, 0] }, // overhead
        ],
      },
      hemi: { sky: 0xf4f1ec, ground: 0x0d1f17, intensity: 0.05 }, // only a trace of ambient
      key: { color: 0xfff0e0, intensity: 3.7, position: [6, 8, 3] }, // warm, from the scene's upper-right key (CONFIG.light)
      fill: { color: 0xdde5f0, intensity: 0.28, position: [-6, 1, 4] }, // subtle, slightly cool, shadow side (scene's dark left)
      rimL: { color: 0xdff5e8, intensity: 1.8, position: [-4, 5, -6] }, // soft rims from behind
      rimR: { color: 0xe6eeff, intensity: 1.4, position: [5, 3, -6] },
    },
  },

  helix: {
    count: 25, // posters
    height: 16.8, // loop height (world units): posters wrap by exactly this
    radius: 4.1, // equator radius at idle (~65% of the 1920px viewport incl. posters)
    // Loose staggered-checkerboard layout over the cylinder (computed once).
    layout: {
      seedJitter: 0.6, // irregularity of the golden-ratio seed (fraction of a slot)
      relax: 16, // evening-out iterations (more = more uniform, but too many re-forms rows)
      yWeight: 0.8, // <1 allows a bit more vertical than horizontal spacing
      finalJitter: 0.2, // stable leftover irregularity (fraction of mean spacing)
    },
    // Motion per unit of scroll phase (both scale together with scroll speed).
    // A high rise relative to rotation makes each poster's path a steep helix
    // (pitch = risePerPhase / revolutionsPerPhase per turn).
    revolutionsPerPhase: 1.5, // rotation (2.3 -> 1.8 -> 1.5)
    risePerPhase: 27, // vertical travel, world units (18 -> 23 -> 27) -> pitch 18 per turn (7.8 -> 12.8 -> 18)
    hoverScale: 0.18, // hovered poster enlargement (+18%)
    recycleFade: 1.4, // posters shrink away over this distance before wrapping (world units)
    size: 1.45, // base poster size (area-normalised), world units
    // Stable per-poster variation, assigned by hash (no periodic pattern).
    offsets: {
      radius: 0.2, // depth spread +- (world units)
      scale: [1, 0.86, 1.12], // size variants
    },
    aspectVariation: 0.2, // crop some posters to new ratios (0 = native)
    depthScale: { front: 0.86, back: 1.1 }, // softens near/far size difference
    // Depth shading (per pixel, by view depth across the helix: 0 = front, 1 = back).
    // Posters stay at full brightness up to `start`, then darken smoothly to `back`.
    // Blur: from `blurStart` it grows smoothly to `blur` (mip levels, ~2^blur
    // texels of softening) at the very back; the front stays fully sharp.
    shade: { start: 0.3, back: 0.36, blurStart: 0.35, blur: 2.4 },
    // Focus rotation (src/helix.js): slots pick their project at the hidden
    // wrap. threshold: cos of the equator-crossing angle that counts as
    // front-bound (0.6 = within ~53 deg of the camera); neighbours: nearest
    // slots that may never show the same project; choice: a front-bound slot
    // picks among this many longest-waiting projects the one whose other copy
    // is farthest away (1 = strict order, larger = better duplicate spread);
    // heightWeight: vertical offset counts this much more than angular offset
    // when spreading duplicates.
    focus: { threshold: 0.6, neighbours: 6, choice: 2, heightWeight: 1.6 },
    // Ellipsoidal envelope: radius(y) = radius * sqrt(1 - taper * (y / radiusY)^2)
    // narrows the helix toward top and bottom. Scroll speed drives one elastic
    // spring that widens the equator and squashes the height (more spherical,
    // never a sphere: at full speed it is still ~1.5:1 tall).
    envelope: {
      radiusY: 6.6, // vertical semi-axis of the taper curve (world units)
      taper: 0.55, // 0 = straight cylinder, 1 = full ellipse
      minScale: 0.35, // floor for off-screen posters near the poles
      tilt: 0.6, // how much posters lean to follow the curved surface
      fast: { radius: 1.1, height: 0.91, radiusY: 0.82 }, // multipliers at full speed (reduced again: 1.18 -> 1.135 -> 1.1)
      velocityRef: 0.074, // scroll speed that gives ~76% of the fast shape (0.05 x 1.22 x 1.22)
      stiffness: 14, // spring stiffness (per second^2)
      damping: 0.62, // damping ratio: <1 = elastic overshoot (less than before, so peaks don't overshoot as far)
    },
    // velocity-driven elastic bending (posters rest perfectly flat)
    bend: {
      curvature: 0.14, // max horizontal curvature (1 / world units)
      cup: 0.07, // max vertical bow at the top/bottom edges (world units)
      velocityRef: 0.067, // scroll speed that gives ~76% of the max bend (0.045 x 1.22 x 1.22)
      stiffness: [26, 44], // spring stiffness range (per poster)
      damping: 0.62, // damping ratio: <1 = slight elastic overshoot
    },
  },

  hover: {
    slowdown: 0.32, // gallery speed while a poster is hovered (never a full stop: posters keep drifting through the cursor)
    slowEase: 3.5, // how quickly speed eases down/up (per second)
    releaseEase: 12, // faster resume when scroll releases the focus (per second)
    focusEase: 6, // cursor-on-poster smoothing (per second)
    // cursor on the hovered poster shifts the whole helix along its trajectory
    // (helix phase; ~0.1 world units at the poster edge). Moves the poster
    // toward the cursor, so it is self-stabilising.
    trajectoryShift: 0, // off: it held the hovered poster under the cursor; posters now pass through (was 0.0034)
    ease: 7, // hover scale easing (per second; softer, so passing posters swell and settle); amount = helix.hoverScale
    // click on a poster opens the project modal: press + release within
    // `time` seconds, moving no more than `threshold` px (posters can't be dragged)
    click: { threshold: 6, touchThreshold: 10, time: 0.45 },
    touchBand: 0.8, // the same limit as `band` for taps (posters are smaller on phones)
    band: 0.6, // ignore posters inside the top/bottom optics (|NDC y| above this)
    // scroll priority: hover detection off above `off` scroll speed (phase/s
    // above idle), back on only below `on` and `quiet` s after the last wheel
    gate: { off: 0.012, on: 0.004, quiet: 0.25 },
  },

  // touch (main.js): the finger drags the gallery / the About text 1:1 and
  // releases it with inertia. slop = px before a press becomes a drag;
  // follow = velocity smoothing (per second)
  touch: { slop: 8, follow: 28, maxBoost: 0.7, aboutMaxSpeed: 26 },

  motion: {
    idleSpeed: 0.011, // helix phase per second (1.0 = full loop)
    // scroll speed and acceleration, second +22% round (0.000072 / 0.32 ->
    // 0.000088 / 0.39 -> now). maxBoost is the clamp on wheel energy, so it
    // sets the top speed under aggressive scrolling and is raised with the
    // sensitivity. The helix velocity references are scaled by the same factor
    // (envelope / bend), so speed doesn't by itself widen the shape.
    // sharper rounds: faster response and shorter coast each time; the
    // sensitivity rises with them so a flick still carries the gallery a
    // similar distance in the shorter time (0.000107 -> 0.000134 -> now)
    wheelSensitivity: 0.00017,
    maxBoost: 0.475,
    boostDecay: 2.8, // how quickly wheel energy bleeds off (per second; 1.35 -> 1.9 -> 2.8: shorter deceleration)
    response: 16, // how quickly velocity follows the target (6.7 -> 10 -> 16: reaches speed sooner; the coast is boostDecay)
  },

  // Background (one palette on every page: the former About green).
  // Deep forest green easing from a slightly lighter centre to an almost
  // black edge; radius = where it reaches the edge colour (1.0 = corners).
  // The UI accent (acid lime) lives in style.css (--fg).
  background: {
    // darker and less green (was edge 0x010402, centre 0x0b1f15)
    edge: 0x010202, centre: 0x08130f,
    radius: 0.8, // light pool radius (was a frame-wide 1.15): light gathers near the character
    // pool centre offset from the screen centre (uv; +x right, +y up), toward
    // the upper-right key; boost = brightness of the pool's centre
    pool: { at: [0.06, 0.05], boost: 1.45 }, // was 1.55
    // flowing haze: a slow, organic, large-scale gradient of green light
    // drifting through the pool (src/background.js). color = linear RGB added
    // at full strength; speed = drift (noise units/s); scale = feature size
    // (higher = smaller billows); warp = how much the flow curls.
    flow: { color: [0.003, 0.009, 0.0065], speed: 0.035, scale: 1.1, warp: 1.3 }, // less green (was [0.0035, 0.0145, 0.009])
  },

  grid: {
    // Spherical shell (was a cylinder): latitude lines bow like a panorama.
    // smaller sphere (was 24) with a taller span (was 0.62): the camera sits
    // closer to the shell, so lines bow much more along both axes and the
    // scene reads as enclosed in a curved, spherical space
    radius: 17,
    coverage: 0.72, // vertical span of the shell, as a fraction of a full sphere (0..1)
    columns: 40, // ~2.7 units per cell at the equator
    rows: 15, // ~2.6 units per cell -> close to square
    opacity: 0.16,
    edgeFade: { x: [0.12, 1.05], y: [0.18, 1.05], floor: 0.42 }, // screen-space fade: starts / ends (0 centre, 1 edge), floor = visibility kept at the edge
    rotationSpeed: 0.036, // rad / second, idle meridian spin (0.0196 -> 0.03 -> 0.036: free fall)
    // continuous upward drift of the latitude lines (rows per second), so the
    // figure reads as falling slowly through the space
    riseSpeed: 0.18, // was 0.09 -> 0.15
    scrollSpin: 0.36, // extra rad/s per unit of scroll speed (gallery excess / About motion; was 0.22)
    spinEase: 1.8, // per second: how smoothly the extra spin builds and coasts down
  },

  optics: {
    start: 0.6, // 0 = centre line, 1 = top/bottom edge: where the effect begins
    // horizontal localisation: full strength around the centre column,
    // fading out toward the left/right edges (fractions of half-width)
    centre: 0.28, // full strength up to here
    falloff: 0.92, // zero beyond here
    blur: 4.5, // max mip level sampled at the very edge (~2^4.5 px blur)
    chroma: 0.011,
    distortion: 0.085,
    ripple: 0.004,
  },

  fog: { near: 16, far: 40 },

  // Cursor water wake (src/ripple.js, applied in src/optics.js): refracts
  // the whole scene image except the posters, plus a faint sheen. CSS pixels.
  ripple: {
    enabled: false, // removed: no cursor water wake (set true to bring it back)
    speedRef: 1200, // cursor speed (px/s) for full strength
    speedEase: 10, // per second, smoothing of the measured speed
    life: 0.62, // s, how long a wake point lasts (smoothstep fade: lingers, then dissolves)
    follow: 28, // per second, path smoothing (rounds sharp turns into arcs)
    strength: 1,
    radius: 42, // px, wake half-width near the cursor (widens with age; 26 -> 31 -> 42, wake length unchanged)
    amp: 23, // px, max refraction offset (was 18; applied in the optics pass to everything but posters)
    dragFade: 7, // per second: wake fades out while the project modal is open and back in after it closes
    wavelength: 34, // px, ripple spacing
    sheen: 0.02, // background light/dark ripple amount (linear)
  },

  // About mode (src/about.js).
  about: {
    duration: 1.8, // s, Works <-> About transition
    motionScale: 0.018, // About scroll speed (world/s) -> character dance / music brightness
    cameraDistance: 12.2, // closer than Works (14), full body still in frame
    characterScale: 1.0525, // figure scale in About (was 1, +5.25%): one even step above Works
    text: {
      color: 0xececea, // body text stays white
      accent: 0xc6ff00, // section labels (acid lime, same as the About UI)
      size: 0.27, // em height, world units (~42px on a 1080px-tall screen)
      lineHeight: 1.12, // x size
      maxWidth: 3.9, // wrap width, world units
      labelSize: 0.085, // mono section labels
      startY: 1.75, // first line's height at scroll 0
      paraGap: 0.1,
      sectionGap: 0.75,
      z: -0.6, // text surface sits just behind the character
      // Rails, one per side: [ny, inner-edge distance from the figure's axis]
      // (ny -1 = bottom of the screen, 1 = top; world units at the text
      // surface). Concave (inward-curving) on both sides: each rail is
      // closest to the figure around mid-height and curves away toward the
      // top and bottom, like ")(" around the character. The closest points
      // keep ~0.3 clearance from the animated silhouette measured at the
      // text plane (left: body / near arm up to ~1.37; right: raised hand up
      // to ~1.66 between ny 0.2 and 0.6), so text never overlaps the figure
      // as it scrolls. Samples of d = d0 + k * ((ny - c) / 1.4)^2:
      // left d0 1.68, k 0.84, c 0; right d0 1.98, k 0.72, c 0.2 (curvature
      // doubled from k 0.42 / 0.36; closest points unchanged). Every line's
      // inner edge sits exactly on its side's rail (one continuous curve).
      paths: {
        left: [[-1.40, 2.520], [-0.93, 2.051], [-0.47, 1.775], [0.00, 1.680], [0.47, 1.775], [0.93, 2.051], [1.40, 2.520]],
        right: [[-1.40, 2.920], [-0.93, 2.449], [-0.47, 2.145], [0.00, 1.995], [0.47, 2.007], [0.93, 2.176], [1.40, 2.509]],
      },
      // extra text-only optics near the top/bottom edges (on top of the global pass)
      edge: { start: 0.55, stretch: 0.3, widen: 0.04, refractX: 0.01, refractY: 0.04 },
      depthCurve: 0.9, // surface recedes toward top/bottom
      tilt: 0.16, // rad, outer ends turn away (convex wall around the figure)
      tiltCurve: 0.14,
      pitch: 0.12, // rad, lines lean back toward top/bottom
      introRise: 2.4, // lines rise in from below by this much on entry
    },
    scroll: { sensitivity: 0.017, decay: 3.0, bounce: 9, maxSpeed: 9 },
    // edge optics widen to cover the side text; start lower so the head stays sharp
    optics: { start: 0.7, startStacked: 0.78, centre: 0.6, falloff: 1.25, distortion: 0.115, chroma: 0.0135, ripple: 0.0058 },
    background: {
      patch: [0.0025, 0.0085, 0.0062], // linear RGB (less green, was [0.003, 0.013, 0.008]), atmospheric patches (very faint; reduced for a cleaner backdrop)
      patch2: [0.0025, 0.006, 0.0095], // a cooler second hue for the "cosmic" feel
      grain: 0.011, // film grain amplitude (display space, ~±1.5 of 255)
    },
  },

  // Contact mode (src/contact.js): same scene, closest camera (the character
  // is largest: Works 14 > About 12.2 > Contact 10.6), posters and About text
  // hidden. Placeholder details, to be replaced with the real ones.
  contact: {
    cameraDistance: 10.6,
    // character scale in Contact (blended with the camera move). With the
    // arms no longer raised high it no longer needs to shrink: 0.96 keeps
    // the Works -> About -> Contact progression growing (it was 0.86, which
    // made the figure smaller and lower in Contact than in About).
    // 0.974 (was 0.96, +1.5%): About grows more, so About -> Contact is now
    // the same even on-screen step as Works -> About (see character.worksScale).
    characterScale: 0.974,
    // upward move into Contact (world units, blended with the transition),
    // in step with the growth, like the rise into About
    characterLift: 0.14,
    email: ['2ART0108@GMAIL.COM'], // right of the character, one line (shown in the headline caps)
    phone: ['+38 (050) 838 21 56'], // left of the character, one line (one array entry = one line, never wrapped)
    labels: { email: 'EMAIL', phone: 'WHATSAPP / VIBER / TELEGRAM' },
    size: 0.29, // em height, world units: the email (12.4 em) fits on one line between the rail and the screen edge at 16:9 (was 0.44 on two lines)
    lineHeight: 1.04,
    y: 0.25, // block centre height (world units)
    rail: 1.7, // inner-edge distance from the figure's axis
    // phone block (label + number) moved further left: 40px at 1920x1080
    // (0.238 world units at the text plane, Contact camera)
    phoneShift: 0.238,
    introRise: 1.4, // lines rise in from below by this much
    drift: 0.02, // slow vertical float
  },

  // Project modal (src/modal.js): opens on a poster click.
  modal: {
    screens: 4, // temporary screenshots per project
    screenPixels: 1782, // screen canvas height (px): native height of the real screenshots (3x)
    fov: 26,
    fill: 0.8, // device height / viewport height (landscape); was 0.86
    phoneWidth: 0.76, // the same limit on phones
    portraitWidth: 0.7, // portrait screens: the device is at most this fraction of the viewport width
    // device tilt toward the cursor (rad). The angle grows with the cursor's
    // distance from the phone centre (offset over half the viewport, as an
    // ellipse, capped at 1) raised to `curve`: subtle near the centre, up to
    // x / y at the viewport edge. ease: angle smoothing; slideEase: easing to
    // neutral during a screenshot slide and back after (both per second)
    tilt: { x: 0.08, y: 0.126, curve: 1.4, ease: 4, slideEase: 9 }, // another -17% (was x 0.096, y 0.152; before that 0.12 / 0.19)
    enterEase: 3.6, // device rises and turns in on open (per second)
    exitTime: 0.28, // close: the entrance in reverse, sped up to this time (s), then unmount
    exitDrop: 0.14, // close: downward travel (entrance rises 0.35)
    // PREV / NEXT areas: reach = active width per side in device widths from
    // the device edge; gap = px kept between the label's edge and the device;
    // solid = fraction of the reach where the label stays fully white; it
    // then fades to minOpacity at the outer limit (then a quick fade to 0);
    // band = active height
    // (fraction of the viewport, centred)
    nav: { reach: 1, gap: 16, solid: 0.72, minOpacity: 0.35, band: 0.5 },
    slideTime: 0.6, // screenshot slide (s)
    // placeholder phone (world units); the final GLB replaces it
    device: { width: 0.72, height: 1.51, depth: 0.078, corner: 0.11, bezel: 0.022, screenCorner: 0.13 }, // display radius 0.13 x display width = 0.088 (was 0.14), concentric with the body corner (0.11 - bezel), so the bezel is even all round
    deviceUrl: null, // e.g. 'assets/iphone.glb'
    screenMesh: 'Screen', // GLB mesh that receives the screenshots
    // description under the title ({name} = project). Empty = hidden (removed
    // for now); the old placeholder text was:
    // '{name} is a placeholder project: a mobile product concept covering interface, motion and visual system. Temporary screenshots.'
    description: '',
  },
};
