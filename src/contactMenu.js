// Long press on the Contact email / phone (phones only): a small iOS-style
// menu instead of the browser's own link menu. A normal tap is untouched and
// still follows the link.
//
// The browser menu is switched off in style.css (-webkit-touch-callout) and,
// for Android, by cancelling `contextmenu`. Once a press has opened the menu
// its touchend is cancelled, so lifting the finger never follows the link.
// What gets copied is the link's data-copy text, not the mailto: / tel: URL.

const PHONE = '(pointer: coarse) and (max-width: 659px), (pointer: coarse) and (max-height: 499px)'; // same as style.css
const HOLD = 450; // ms
const SLOP = 10; // px the finger may drift while holding
const GAP = 12; // px between the menu and the text
const COPIED = 900; // ms the confirmation stays before the menu closes

const svg = (d) => `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">${d}</svg>`;
const ICON = {
  copy: svg('<path d="M6.5 6.5h8v8h-8z M11.5 6.5v-3h-8v8h3"/>'),
  mail: svg('<path d="M2.5 4.5h13v9h-13z M2.5 5l6.5 5 6.5-5"/>'),
  call: svg('<path d="M4 2.5h2.6l1.2 3.4-1.6 1.2a8.6 8.6 0 0 0 4.7 4.7l1.2-1.6 3.4 1.2V14a1.5 1.5 0 0 1-1.6 1.5A12 12 0 0 1 2.5 4.1 1.5 1.5 0 0 1 4 2.5z"/>'),
  done: svg('<path d="M3.5 9.5l3.5 3.5 7.5-8"/>'),
};
const TEXT = {
  mailto: { copy: 'Copy Email Address', go: 'Send Email', icon: 'mail' },
  tel: { copy: 'Copy Phone Number', go: 'Call', icon: 'call' },
};

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* older browsers: copy from a temporary field */ }
  const f = document.createElement('textarea');
  f.value = text;
  f.readOnly = true;
  f.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  document.body.append(f);
  f.select();
  f.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* not allowed */ }
  f.remove();
  return ok;
}

export function initContactMenu({ links }) {
  const phone = window.matchMedia(PHONE);
  const root = document.createElement('div');
  root.className = 'cmenu';
  root.hidden = true;
  root.innerHTML = `<div class="cmenu__box" role="menu" tabindex="-1">
    <button class="cmenu__item" type="button" role="menuitem"><span aria-live="polite"></span><i></i></button>
    <a class="cmenu__item" role="menuitem" draggable="false"><span></span><i></i></a>
  </div>`;
  document.body.append(root);
  const box = root.firstElementChild;
  const [copyBtn, goLink] = box.children;
  const set = (el, label, icon) => { el.children[0].textContent = label; el.children[1].innerHTML = ICON[icon]; };

  let current = -1; // index of the link the menu belongs to
  let closing = 0;

  function open(i) {
    const a = links[i], T = TEXT[a.protocol.slice(0, -1)];
    clearTimeout(closing);
    current = i;
    set(copyBtn, T.copy, 'copy');
    copyBtn.classList.remove('is-done');
    set(goLink, T.go, T.icon);
    goLink.href = a.href;
    root.hidden = false;
    // centred over the text, above it (below where there is no room), on screen
    const r = a.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
    const above = r.top - GAP - h >= 8;
    box.style.left = `${Math.max(12, Math.min(window.innerWidth - w - 12, (r.left + r.right - w) / 2))}px`;
    box.style.top = `${above ? r.top - GAP - h : Math.min(window.innerHeight - h - 8, r.bottom + GAP)}px`;
    box.style.transformOrigin = above ? '50% 100%' : '50% 0';
    root.classList.add('is-open'); // (layout was just read, so the transition runs)
    box.focus({ preventScroll: true });
    navigator.vibrate?.(8); // Android
  }
  function close() {
    if (current < 0) return;
    current = -1;
    root.classList.remove('is-open');
    clearTimeout(closing);
    closing = setTimeout(() => { root.hidden = true; }, 200); // it keeps catching touches until faded
  }

  // ---- long press ----
  links.forEach((a, i) => {
    a.draggable = false;
    let timer = 0, x = 0, y = 0, held = false;
    const cancel = () => { clearTimeout(timer); timer = 0; };
    a.addEventListener('touchstart', (e) => {
      cancel();
      held = false;
      if (!phone.matches || e.touches.length > 1) return;
      ({ clientX: x, clientY: y } = e.touches[0]);
      timer = setTimeout(() => { held = true; open(i); }, HOLD);
    }, { passive: true });
    a.addEventListener('touchmove', (e) => {
      const p = e.touches[0];
      if (Math.hypot(p.clientX - x, p.clientY - y) > SLOP) cancel();
    }, { passive: true });
    a.addEventListener('touchend', (e) => { cancel(); if (held) e.preventDefault(); }); // no click after a long press
    a.addEventListener('touchcancel', cancel);
    a.addEventListener('click', (e) => { if (held) { e.preventDefault(); held = false; } });
    a.addEventListener('contextmenu', (e) => { if (phone.matches) e.preventDefault(); });
  });

  // ---- menu ----
  copyBtn.addEventListener('click', async () => {
    const i = current;
    if (i < 0 || copyBtn.classList.contains('is-done')) return;
    const ok = await copyText(links[i].dataset.copy);
    if (current !== i) return;
    set(copyBtn, ok ? 'Copied' : "Couldn't copy", ok ? 'done' : 'copy');
    copyBtn.classList.toggle('is-done', ok);
    setTimeout(() => { if (current === i) close(); }, COPIED);
  });
  goLink.addEventListener('click', () => setTimeout(close, 0)); // after the link has been followed
  // outside: the touch is used up here, so nothing underneath reacts to it
  root.addEventListener('touchend', (e) => { if (e.target === root) { e.preventDefault(); close(); } });
  root.addEventListener('click', (e) => { if (e.target === root) close(); });
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  window.addEventListener('resize', close);

  return { get open() { return current >= 0; }, close };
}
