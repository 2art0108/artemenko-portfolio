// Temporary project artwork: 16 procedurally generated posters / covers.
// Replace with real images by returning { texture, aspect } objects from createPosterTextures().

import * as THREE from 'three';

const W = 512; // posters never exceed ~450 device px on screen at 1.5x

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function grain(ctx, w, h, amount = 14) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

function meta(ctx, w, h, color, idx, label) {
  ctx.fillStyle = color;
  ctx.font = '600 15px "Helvetica Neue", Helvetica, Arial, sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillText(`N°${String(idx + 1).padStart(2, '0')}`, 28, h - 28);
  ctx.textAlign = 'right';
  ctx.fillText(label, w - 28, h - 28);
  ctx.textAlign = 'left';
}

const sans = (wgt, px) => `${wgt} ${px}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
const serif = (style, px) => `${style} ${px}px "Didot", "Bodoni 72", "Times New Roman", serif`;

function fitText(ctx, text, maxW, font, startPx) {
  let px = startPx;
  ctx.font = font(px);
  while (ctx.measureText(text).width > maxW && px > 10) {
    px -= 4;
    ctx.font = font(px);
  }
  return px;
}

// ---------------------------------------------------------------------------
// Poster designs: each gets (ctx, w, h, r)
// ---------------------------------------------------------------------------

const designs = [
  {
    // LOGI case (formerly the SWISS / VOID poster): real cover (1024 x 1331
    // WebP from the 1200 x 1560 delivery; its own 0.769 aspect) + app
    // screenshots as delivered (822 x 1782 WebP, copied 1:1). All dark ->
    // white status bar.
    name: 'logi', title: 'LOGI', aspect: 1200 / 1560,
    image: 'assets/cases/logi/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/logi/1.webp', 'assets/cases/logi/2.webp', 'assets/cases/logi/3.webp'],
    statusBar: 'light',
    draw(ctx, w, h) {
      ctx.fillStyle = '#ff3b1f'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 1;
      for (let x = 0; x < w; x += w / 8) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      ctx.save(); ctx.translate(w * 0.18, h * 0.96); ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = '#111'; ctx.font = sans(900, w * 0.42); ctx.fillText('VOID', 0, 0); ctx.restore();
      ctx.fillStyle = '#fff'; ctx.font = sans(700, 26);
      ['Kinetic', 'Type', 'Systems', '— 2026'].forEach((t, i) => ctx.fillText(t, w * 0.62, 90 + i * 32));
      ctx.beginPath(); ctx.arc(w * 0.72, h * 0.55, w * 0.16, 0, Math.PI * 2); ctx.fillStyle = '#111'; ctx.fill();
      meta(ctx, w, h, '#111', 0, 'SWISS SERIES');
    },
  },
  {
    // PEPE case (formerly PRISM): real cover + app screenshots used as
    // delivered (822 x 1782 WebP). statusBar: 'dark' (black glyphs) or 'light'.
    // The procedural art below is only drawn until the cover has loaded.
    name: 'pepe', aspect: 800 / 1040, image: 'assets/cases/pepe/cover.jpg', imageWidth: 800,
    screens: ['assets/cases/pepe/1.webp', 'assets/cases/pepe/2.webp', 'assets/cases/pepe/3.webp'],
    statusBar: 'dark',
    draw(ctx, w, h, r) {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#e9e4ff'); g.addColorStop(1, '#ffd9ec'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.filter = 'blur(60px)';
      ['#7a5cff', '#00e0ff', '#ff4fd8', '#ffe600', '#3dff9e'].forEach((c) => {
        ctx.fillStyle = c; ctx.beginPath();
        ctx.arc(r() * w, r() * h, w * (0.18 + r() * 0.2), 0, Math.PI * 2); ctx.fill();
      });
      ctx.filter = 'none';
      ctx.fillStyle = '#fff'; ctx.font = sans(800, w * 0.26); ctx.fillText('PRISM', 26, h * 0.9);
      grain(ctx, w, h, 18);
      meta(ctx, w, h, '#fff', 1, 'HOLOGRAPHIC');
    },
  },
  {
    // AMO case (formerly the RONDO vinyl poster): real cover (1024 x 1024 WebP
    // from the 1345 px delivery) + app screenshots as delivered (822 x 1782
    // WebP, copied 1:1). Status bar per screen: light screen, green header
    // over a light body, light screen.
    name: 'amo', title: 'AMO', aspect: 1,
    image: 'assets/cases/amo/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/amo/1.webp', 'assets/cases/amo/2.webp', 'assets/cases/amo/3.webp'],
    statusBar: ['dark', { status: 'light', home: 'dark' }, 'dark'],
    draw(ctx, w, h) {
      ctx.fillStyle = '#0d0d0d'; ctx.fillRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2;
      for (let rr = w * 0.44; rr > w * 0.16; rr -= 3) {
        ctx.strokeStyle = `rgba(255,255,255,${0.03 + (rr % 9 === 0 ? 0.05 : 0)})`;
        ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
      }
      const sheen = ctx.createConicGradient(0.6, cx, cy);
      sheen.addColorStop(0, 'rgba(255,255,255,0)'); sheen.addColorStop(0.1, 'rgba(255,255,255,.14)');
      sheen.addColorStop(0.2, 'rgba(255,255,255,0)'); sheen.addColorStop(0.6, 'rgba(255,255,255,0)');
      sheen.addColorStop(0.7, 'rgba(255,255,255,.1)'); sheen.addColorStop(0.8, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen; ctx.beginPath(); ctx.arc(cx, cy, w * 0.44, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff2d55'; ctx.beginPath(); ctx.arc(cx, cy, w * 0.15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0d0d0d'; ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = sans(900, 44); ctx.fillText('RONDO', cx, cy - 26);
      ctx.font = sans(600, 14); ctx.fillText('SIDE A — 33⅓', cx, cy + 40); ctx.textAlign = 'left';
      meta(ctx, w, h, '#888', 2, 'LP / 2026');
    },
  },
  {
    // Concord case (formerly the DOT halftone poster): real cover (1024 x 1331
    // WebP from the 1538 x 2000 delivery; its own 0.769 aspect) + app
    // screenshots resized from 924-925 x 2000 to the 822 x 1782 screen canvas.
    // Every screen: dark header over a light body.
    name: 'concord', title: 'Concord', aspect: 1538 / 2000,
    image: 'assets/cases/concord/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/concord/1.webp', 'assets/cases/concord/2.webp', 'assets/cases/concord/3.webp'],
    statusBar: { status: 'light', home: 'dark' },
    draw(ctx, w, h) {
      ctx.fillStyle = '#ffe14d'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#111';
      const step = 18, fx = w * 0.3, fy = h * 0.35;
      for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
        const d = Math.hypot(x - fx, y - fy) / Math.hypot(w, h);
        const rr = Math.max(0, (1 - d * 1.6)) * step * 0.55;
        ctx.beginPath(); ctx.arc(x + (y / step % 2) * step / 2, y, rr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#111'; ctx.fillRect(0, h * 0.72, w, h * 0.28);
      ctx.fillStyle = '#ffe14d'; ctx.font = sans(900, w * 0.16); ctx.fillText('DOT', 28, h * 0.84);
      ctx.fillText('MATRIX', 28, h * 0.84 + w * 0.13);
      meta(ctx, w, h, '#ffe14d', 3, 'PRINT LAB');
    },
  },
  {
    // DRUK case (formerly the BAUHAUS / FORM poster): real cover (1024 x 1331
    // WebP from the 1538 x 2000 delivery) + app screenshots resized from
    // 923 x 2000 to the 822 x 1782 screen canvas. All screens dark.
    name: 'druk', title: 'DRUK', aspect: 1538 / 2000,
    image: 'assets/cases/druk/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/druk/1.webp', 'assets/cases/druk/2.webp', 'assets/cases/druk/3.webp'],
    statusBar: 'light',
    draw(ctx, w, h) {
      ctx.fillStyle = '#f1ead8'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#e63322'; ctx.beginPath(); ctx.arc(w * 0.35, h * 0.32, w * 0.26, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1d4bd6'; ctx.beginPath(); ctx.moveTo(w * 0.95, h * 0.2); ctx.lineTo(w * 0.95, h * 0.75); ctx.lineTo(w * 0.4, h * 0.75); ctx.fill();
      ctx.fillStyle = '#f5c400'; ctx.fillRect(w * 0.08, h * 0.58, w * 0.38, w * 0.38);
      ctx.fillStyle = '#111'; ctx.fillRect(w * 0.08, h * 0.08, 8, h * 0.8);
      ctx.font = sans(800, 64); ctx.fillText('FORM', w * 0.55, h * 0.88); ctx.fillText('26', w * 0.55, h * 0.88 - 64);
      meta(ctx, w, h, '#111', 4, 'BAUHAUS');
    },
  },
  {
    // SHOW4ME case (formerly the ACID poster): real cover (1024 x 1332 WebP
    // from the 1538 x 2000 delivery; its own 0.769 aspect) + app screenshots
    // resized from 924 x 2000 to the 822 x 1782 screen canvas. Status bar per
    // screen: dark photo (white glyphs), then two light screens (black).
    name: 'show4me', title: 'SHOW4ME', aspect: 1538 / 2000,
    image: 'assets/cases/show4me/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/show4me/1.webp', 'assets/cases/show4me/2.webp', 'assets/cases/show4me/3.webp'],
    statusBar: ['light', 'dark', 'dark'],
    draw(ctx, w, h) {
      ctx.fillStyle = '#c6ff3d'; ctx.fillRect(0, 0, w, h);
      const off = document.createElement('canvas'); off.width = w; off.height = 200;
      const o = off.getContext('2d'); o.fillStyle = '#111'; o.font = sans(900, 190); o.textBaseline = 'top'; o.fillText('ACID', -6, 0);
      for (let row = 0; row < 6; row++) {
        for (let x = 0; x < w; x += 4) {
          const dy = Math.sin(x * 0.012 + row) * 34 + Math.sin(x * 0.04 + row * 2) * 8;
          ctx.drawImage(off, x, 0, 4, 200, x, 40 + row * (h / 6.2) + dy, 4, 160 + row * 6);
        }
      }
      meta(ctx, w, h, '#111', 5, 'RAVE / 03:00');
    },
  },
  {
    // I Can Tesla case (in the former BRUTAL slot; its moire cover was briefly
    // ASVIO's): real cover (1024 x 1024 WebP from the 1295 px delivery) + app
    // screenshots resized from 925 x 2000 to the 822 x 1782 screen canvas.
    // Clean screens (no baked-in bars), all dark -> light overlays.
    name: 'icantesla', title: 'I Can Tesla', aspect: 1,
    image: 'assets/cases/icantesla/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/icantesla/1.webp', 'assets/cases/icantesla/2.webp', 'assets/cases/icantesla/3.webp'],
    statusBar: 'light',
    draw(ctx, w, h) {
      ctx.fillStyle = '#f4f4f4'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0a0a0a';
      const words = ['NO', 'SIGNAL', '404'];
      let y = 30;
      words.forEach((t) => {
        const px = fitText(ctx, t, w - 40, (p) => sans(900, p), 400);
        ctx.textBaseline = 'top'; ctx.fillText(t, 18, y); y += px * 0.86;
      });
      ctx.textBaseline = 'alphabetic';
      ctx.fillRect(18, h * 0.82, w - 36, 14);
      ctx.fillStyle = '#ff3b1f'; ctx.fillRect(18, h * 0.82 + 22, (w - 36) * 0.4, 14);
      meta(ctx, w, h, '#0a0a0a', 6, 'BRUTAL WEB');
    },
  },
  {
    // STRAIT case (formerly the ORBIT rings poster): real cover (1024 x 1024
    // WebP from the 1793 px delivery) + app screenshots resized from 923 x 2000
    // to the exact 822 x 1782 screen canvas (copied 1:1). Per-screen status
    // bar / home indicator: light top over dark bottom, the reverse, all light.
    name: 'strait', title: 'Strait', aspect: 1,
    image: 'assets/cases/strait/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/strait/1.webp', 'assets/cases/strait/2.webp', 'assets/cases/strait/3.webp'],
    statusBar: [{ status: 'dark', home: 'light' }, { status: 'light', home: 'dark' }, 'dark'],
    draw(ctx, w, h) {
      ctx.fillStyle = '#0b1a8c'; ctx.fillRect(0, 0, w, h);
      const cols = ['#ff7a00', '#ff2d6f', '#b04bff', '#2fd3ff', '#f4ff52'];
      for (let i = 0; i < 18; i++) {
        ctx.strokeStyle = cols[i % cols.length]; ctx.lineWidth = 9;
        ctx.beginPath(); ctx.arc(w * 0.5 + i * 6, h * 0.46 - i * 3, 20 + i * 18, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = '#fff'; ctx.font = sans(800, 72); ctx.fillText('ORBIT', 28, h - 70);
      meta(ctx, w, h, '#fff', 7, 'MOTION PACK');
    },
  },
  {
    // Ai Banker case (new project, put in the free SUNSET / Afterglow slot):
    // real cover (1024 x 1331 WebP from the 1538 x 2000 delivery) + clean app
    // screenshots resized from 923 x 2000 to 822 x 1782. Screen 1 is yellow
    // (dark bars), screens 2-3 are dark (light bars).
    name: 'aibanker', title: 'Ai Banker', aspect: 1538 / 2000,
    image: 'assets/cases/aibanker/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/aibanker/1.webp', 'assets/cases/aibanker/2.webp', 'assets/cases/aibanker/3.webp'],
    statusBar: ['dark', 'light', 'light'],
    draw(ctx, w, h) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#120716'); g.addColorStop(0.6, '#3b0f3a'); g.addColorStop(1, '#ff6a3d');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      const sg = ctx.createLinearGradient(0, h * 0.25, 0, h * 0.65);
      sg.addColorStop(0, '#ffe36e'); sg.addColorStop(1, '#ff2d6f');
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(w / 2, h * 0.47, w * 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3b0f3a';
      for (let i = 0; i < 7; i++) ctx.fillRect(0, h * 0.5 + i * (8 + i * 3), w, 3 + i * 2);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = serif('italic 400', 84); ctx.fillText('Afterglow', w / 2, h * 0.86);
      ctx.textAlign = 'left';
      grain(ctx, w, h, 26);
      meta(ctx, w, h, '#ffd2b0', 8, 'OST — VOL.2');
    },
  },
  {
    // SPORTIS case (formerly the WARP checker poster): real cover (1024 x 640
    // WebP from the 1536 x 960 delivery) + app screenshots as delivered
    // (822 x 1782 WebP, copied 1:1). All dark -> white status bar.
    name: 'sportis', title: 'SPORTIS', aspect: 1.6,
    image: 'assets/cases/sportis/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/sportis/1.webp', 'assets/cases/sportis/2.webp', 'assets/cases/sportis/3.webp'],
    statusBar: 'light',
    draw(ctx, w, h) {
      ctx.fillStyle = '#111'; ctx.fillRect(0, 0, w, h);
      const n = 14;
      for (let j = 0; j < n; j++) for (let i = 0; i < n * 1.6; i++) {
        if ((i + j) % 2) continue;
        const f = (v) => Math.pow(v, 1.7);
        const y0 = h * f(j / n), y1 = h * f((j + 1) / n);
        const x0 = w / 2 + (i / (n * 1.6) - 0.5) * w * (0.4 + j / n * 2);
        const x1 = w / 2 + ((i + 1) / (n * 1.6) - 0.5) * w * (0.4 + j / n * 2);
        const x0b = w / 2 + (i / (n * 1.6) - 0.5) * w * (0.4 + (j + 1) / n * 2);
        const x1b = w / 2 + ((i + 1) / (n * 1.6) - 0.5) * w * (0.4 + (j + 1) / n * 2);
        ctx.fillStyle = '#ff1fae';
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1b, y1); ctx.lineTo(x0b, y1); ctx.fill();
      }
      ctx.fillStyle = '#fff'; ctx.font = sans(900, 120); ctx.fillText('WARP', 28, 120);
      meta(ctx, w, h, '#fff', 9, 'GAME / KEY ART');
    },
  },
  {
    // Obmin case (formerly the TOPO contour poster): real cover (1024 x 1331
    // WebP from the 1200 x 1560 delivery; its own 0.769 aspect) + app
    // screenshots as delivered (822 x 1780-1781 WebP, cover-fitted to the
    // 822 x 1782 screen at 1.001x). Status bar per screen: light screen, then
    // dark header over a light body twice.
    name: 'obmin', title: 'Obmin', aspect: 1200 / 1560,
    image: 'assets/cases/obmin/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/obmin/1.webp', 'assets/cases/obmin/2.webp', 'assets/cases/obmin/3.webp'],
    statusBar: ['dark', { status: 'light', home: 'dark' }, { status: 'light', home: 'dark' }],
    draw(ctx, w, h, r) {
      ctx.fillStyle = '#efeee9'; ctx.fillRect(0, 0, w, h);
      const ph = [r() * 6, r() * 6, r() * 6];
      for (let k = 0; k < 46; k++) {
        ctx.strokeStyle = k % 5 === 0 ? '#1a1a1a' : 'rgba(26,26,26,.45)';
        ctx.lineWidth = k % 5 === 0 ? 2 : 1;
        ctx.beginPath();
        for (let x = -10; x <= w + 10; x += 6) {
          const y = k * (h / 40) + Math.sin(x * 0.01 + ph[0] + k * 0.15) * 30 + Math.sin(x * 0.023 + ph[1]) * 18 * Math.sin(k * 0.2 + ph[2]);
          x < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.fillStyle = '#ff4d00'; ctx.fillRect(28, 28, 230, 64);
      ctx.fillStyle = '#fff'; ctx.font = sans(800, 40); ctx.fillText('TERRAIN', 40, 75);
      meta(ctx, w, h, '#1a1a1a', 11, 'CARTOGRAPHY');
    },
  },
  {
    // ASVIO case (formerly the MOIRE poster): real cover (1200 x 1560 WebP as
    // delivered, already lighter than a re-encode; its own 0.769 aspect) + app screenshots
    // resized from 923 x 2000 to the 822 x 1782 screen canvas. All light ->
    // black status bar.
    name: 'asvio', title: 'ASVIO', aspect: 1200 / 1560,
    image: 'assets/cases/asvio/cover.webp', imageWidth: 1200,
    screens: ['assets/cases/asvio/1.webp', 'assets/cases/asvio/2.webp', 'assets/cases/asvio/3.webp'],
    statusBar: 'dark',
    draw(ctx, w, h) {
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'difference';
      [[w * 0.42, h * 0.45], [w * 0.58, h * 0.52]].forEach(([cx, cy]) => {
        for (let rr = 6; rr < w; rr += 14) {
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 6;
          ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
        }
      });
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#0047ff'; ctx.fillRect(0, h - 96, w, 96);
      ctx.fillStyle = '#fff'; ctx.font = sans(800, 50); ctx.fillText('MOIRÉ', 28, h - 34);
      meta(ctx, w, h, '#fff', 12, ' ');
    },
  },
  {
    // EUROBANK case (formerly the Versus sky poster): real cover (1024 x 1332
    // WebP from the 1538 x 2000 delivery; its own 0.769 aspect) + app
    // screenshots resized from 923 x 2000 to the 822 x 1782 screen canvas.
    // All screens are dark -> white status bar / home indicator.
    name: 'eurobank', title: 'Eurobank', aspect: 1538 / 2000,
    image: 'assets/cases/eurobank/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/eurobank/1.webp', 'assets/cases/eurobank/2.webp', 'assets/cases/eurobank/3.webp'],
    statusBar: 'light',
    draw(ctx, w, h, r) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#1e5fff'); g.addColorStop(1, '#a9d1ff'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.filter = 'blur(18px)'; ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (let i = 0; i < 14; i++) {
        ctx.beginPath(); ctx.ellipse(r() * w, h * 0.3 + r() * h * 0.6, 60 + r() * 120, 30 + r() * 50, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.filter = 'none';
      ctx.fillStyle = '#fff'; ctx.font = serif('italic 400', 150); ctx.fillText('Versus', 24, h * 0.3);
      grain(ctx, w, h, 12);
      meta(ctx, w, h, '#fff', 13, 'EDITORIAL');
    },
  },
  {
    // YouFootball case (formerly the PIXEL CULT mosaic): real cover (1024 x 640
    // WebP, downscaled from the 1536 x 960 delivery) + app screenshots as
    // delivered (822 x 1778 WebP, dark UI -> white status bar glyphs).
    name: 'youfootball', title: 'YouFootball', aspect: 1.6,
    image: 'assets/cases/youfootball/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/youfootball/1.webp', 'assets/cases/youfootball/2.webp', 'assets/cases/youfootball/3.webp'],
    statusBar: 'light',
    draw(ctx, w, h) {
      const s = 24;
      for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) {
        const v = Math.sin(x * 0.012) + Math.cos(y * 0.02) + Math.sin((x + y) * 0.008);
        const hue = 150 + v * 40;
        ctx.fillStyle = `hsl(${hue}, 85%, ${45 + v * 12}%)`; ctx.fillRect(x, y, s - 1, s - 1);
      }
      ctx.fillStyle = '#0a0a0a'; ctx.fillRect(28, h / 2 - 60, 460, 120);
      ctx.fillStyle = '#7dff9a'; ctx.font = sans(900, 74); ctx.fillText('PIXEL CULT', 44, h / 2 + 26);
      meta(ctx, w, h, '#0a0a0a', 14, 'THUMBNAIL');
    },
  },
  {
    // Vodiy.ua case (formerly the CHROME Heart poster): real cover (1024 x 1332
    // WebP from the 1538 x 2000 delivery; its own 0.769 aspect) + app
    // screenshots resized from 924 x 2000 to the 822 x 1782 screen canvas.
    // All screens are dark -> white status bar / home indicator.
    name: 'vodiy', title: 'Vodiy.ua', aspect: 1538 / 2000,
    image: 'assets/cases/vodiy/cover.webp', imageWidth: 1024,
    screens: ['assets/cases/vodiy/1.webp', 'assets/cases/vodiy/2.webp', 'assets/cases/vodiy/3.webp'],
    statusBar: 'light',
    draw(ctx, w, h, r) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      ['#1b1b1f', '#d9dde3', '#5c6068', '#ffffff', '#2a2c31', '#b5bac2', '#101012'].forEach((c, i, a) => g.addColorStop(i / (a.length - 1), c));
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      for (let i = 0; i < 24; i++) {
        const x = r() * w, y = r() * h, s = 3 + r() * 14;
        ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.2, y - s * 0.2); ctx.lineTo(x + s, y);
        ctx.lineTo(x + s * 0.2, y + s * 0.2); ctx.lineTo(x, y + s); ctx.lineTo(x - s * 0.2, y + s * 0.2);
        ctx.lineTo(x - s, y); ctx.lineTo(x - s * 0.2, y - s * 0.2); ctx.fill();
      }
      ctx.fillStyle = '#0a0a0a'; ctx.font = sans(900, 96); ctx.fillText('CHROME', 26, h * 0.5);
      ctx.font = serif('italic 400', 96); ctx.fillText('Heart', 26, h * 0.5 + 90);
      meta(ctx, w, h, '#0a0a0a', 15, 'Y2K CAPSULE');
    },
  },
];

export function createPosterTextures(renderer) {
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  return designs.map((d, i) => {
    const canvas = document.createElement('canvas');
    canvas.width = d.imageWidth || W; // real covers at their native width
    canvas.height = Math.round(canvas.width / d.aspect); // keep the cover's own resolution
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    d.draw(ctx, canvas.width, canvas.height, rng(1337 + i * 97));
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    if (d.image) {
      // real cover: replaces the placeholder art once loaded (canvas has the
      // image's own aspect, so it is drawn uncropped)
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        tex.needsUpdate = true;
      };
      img.src = d.image;
    }
    // real screenshots for the project modal (preloaded; modal.js draws them)
    const screens = d.screens?.map((src) => { const im = new Image(); im.decoding = 'async'; im.src = src; return im; });
    return { texture: tex, aspect: d.aspect, name: d.name, title: d.title || d.name.charAt(0).toUpperCase() + d.name.slice(1), fixedAspect: !!d.image, screens, statusBar: d.statusBar };
  });
}
