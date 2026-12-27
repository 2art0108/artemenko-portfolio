// Responsive layout: one pure function from the viewport size to everything
// the 3D pages need. UI sizes (type, margins, covers) live in style.css.
//
// Two independent axes:
// - width -> breakpoint (phone / tablet / laptop / desktop / wide): sizes;
// - aspect -> composition: 'side' (landscape: text left and right of the
//   figure, the original layout) or 'stacked' (portrait: the figure moves up,
//   text runs in one column below and over it).
// Every value is continuous in the viewport size inside a composition, so
// resizing never jumps within a breakpoint range.

export const BREAKPOINTS = { phone: 320, tablet: 660, laptop: 993, desktop: 1441, wide: 1921 };
const STACKED_BELOW = 1.2; // aspect (width / height)
export const isStacked = (w, h) => w / h < STACKED_BELOW;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const range = (x, a, b, va, vb) => va + (vb - va) * clamp((x - a) / (b - a), 0, 1);

export function breakpointOf(w) {
  let name = 'phone';
  for (const k in BREAKPOINTS) if (w >= BREAKPOINTS[k]) name = k;
  return name;
}

// side margin in px, the same curve as --edge in style.css
export function edgePx(w) {
  if (w >= 1921) return Math.min(64, w * 40 / 1920);
  if (w >= 1441) return range(w, 1441, 1920, 34, 40);
  if (w >= 993) return range(w, 993, 1440, 28, 34);
  if (w >= 660) return range(w, 660, 992, 24, 28);
  return range(w, 320, 659, 16, 24);
}

// top / bottom margin of the header and footer rows (--y-t / --y-b);
// tablet and laptop: the same as the side margin
export const edgeYPx = (w) => edgePx(w) * (w >= 660 && w < 1441 ? 1 : 0.9);

export function computeLayout(w, h, C) {
  const aspect = w / h;
  const bp = breakpointOf(w);
  const stacked = isStacked(w, h);
  const short = h < 500; // phones held sideways
  const tan = Math.tan((C.camera.fov / 2) * Math.PI / 180);
  const edge = edgePx(w);
  const A = C.about, K = C.contact;

  // ---- camera: distance, and how far the figure sits above the centre
  // (fraction of half the view height) ----
  const fit = 2.0 / (aspect * tan); // the figure (hands included) fits the width
  // tablets (and any larger portrait screen): a more compact Works scene
  const compact = w >= 660 && (stacked || w < 993);
  const tall = stacked && w >= 660; // portrait tablet pages
  const W = C.character.worksScale;
  const works = { dist: Math.max(C.camera.distance * (compact ? 1.13 : 1), fit), shift: 0, scale: W };
  const lift = K.characterLift || 0; // the figure rises a little in Contact (world units)
  const page = (P, up = 0) => ({ dist: P.cameraDistance, shift: 0, lift: up, scale: P.characterScale ?? 1 });
  // tablets: Works -> About -> Contact in two equal steps. Each one makes the
  // figure GROW times larger on screen (size ~ scale / distance) and raises it
  // by the same amount.
  const GROW = 1.07, RISE = 0.09;
  const step = (n, P) => {
    const size = (W / works.dist) * GROW ** n;
    if (tall) { const dist = Math.max(14.2, fit); return { dist, shift: RISE * n, lift: 0, scale: size * dist }; }
    const scale = P.characterScale ?? 1;
    return { dist: scale / size, shift: 0, lift: lift * n / 2, scale };
  };
  // portrait phones: the same idea in place, the figure stays centred and only grows
  const PHONE_GROW = 1.06;
  const grow = (n) => ({ dist: works.dist, shift: 0, lift: 0, scale: W * PHONE_GROW ** n });
  const phone = stacked && !tall;
  const about = phone ? grow(1) : compact ? step(1, A) : page(A);
  const contact = phone ? grow(2) : compact ? step(2, K) : page(K, lift);

  // ---- spiral: narrower and slightly smaller posters as the view narrows ----
  const halfW = works.dist * tan * aspect;
  const kx = clamp((compact ? 0.82 : 1.06) * halfW / C.helix.radius, 0.5, 1);
  const helix = { x: kx, z: 1 - (1 - kx) * 0.45, size: 1 - (1 - kx) * 0.42 };

  // ---- text (world units at the text plane; perPx = world units per px) ----
  const kMax = short ? 1.3 : 1;
  const view = (dist, z) => { const hh = tan * (dist - z); return { halfH: hh, halfW: hh * aspect, perPx: 2 * hh / h }; };

  const footer = -1 + 2 * (edgeYPx(w) + 26) / h; // top of the footer row (-1 bottom .. 1 top)
  const floor = [footer, footer + 0.13];
  let aboutText, contactText;
  if (stacked) {
    const z = 1.6; // in front of the figure
    const va = view(about.dist, z), vc = view(contact.dist, z);
    // One column on a very shallow arc (its left edge bows, the lines tilt
    // slightly). It starts at the figure's feet, runs on into the frosted
    // bottom edge and travels over the figure through the whole height; only
    // the edge glass softens it. Tablet: a narrower, centred column.
    const px = tall ? range(w, 660, 1024, 30, 42) : range(w, 320, 659, 21, 34);
    const bow = w * 0.035;
    const width = tall ? w * 0.66 : w - edge * 2 - bow;
    aboutText = {
      z, left: (tall ? -width / 2 - w * 0.015 : edge - w / 2) * va.perPx,
      size: px * va.perPx, label: range(w, 320, 992, 11, 13) * va.perPx,
      wrap: width / px, // em
      bow: bow * va.perPx, bend: 0.45,
      startNy: tall ? -0.48 : -0.52, endNy: 0,
    };
    // Contact: both groups centred, one under the other, below the figure
    const cpx = tall ? range(w, 660, 1024, 24, 32) : range(w, 320, 659, 18, 27);
    const label = range(w, 320, 992, 11, 13);
    const gap = cpx * 1.5 + label * 3.2; // between the two values (src/contact.js)
    contactText = {
      z, left: 0, centred: true, size: cpx * vc.perPx, label: label * vc.perPx,
      startNy: tall ? -0.57 : -1 + 2 * (90 + gap) / h, // phones: a fixed distance above the footer
    };
    aboutText.perPx = va.perPx; contactText.perPx = vc.perPx;
  } else {
    const va = view(about.dist, A.text.z), vc = view(contact.dist, A.text.z);
    const avail = va.halfW - 2.0 * (A.characterScale ?? 1) - edge * va.perPx;
    const k = clamp(avail / 4.1, 0.72, kMax);
    aboutText = { z: A.text.z, size: A.text.size * k, label: Math.max(A.text.labelSize * k, 10 * va.perPx), wrap: Math.min(A.text.maxWidth * Math.max(1, k), avail) / (A.text.size * k), floor: short ? floor : null };
    const room = vc.halfW - K.rail - edge * vc.perPx;
    const kc = clamp(room / 3.65, 0.4, kMax);
    contactText = { z: A.text.z, size: K.size * kc, label: Math.max(A.text.labelSize * kc, 10 * vc.perPx), k: kc };
    aboutText.perPx = va.perPx; contactText.perPx = vc.perPx;
  }

  return { w, h, aspect, bp, stacked, short, edge, tan, works, about, contact, helix, aboutText, contactText };
}
