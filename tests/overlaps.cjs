// Runs in the page, for smoke.cjs and webkit.cjs: everything on the city page that lies on top of something else, or sticks out.
module.exports = `function overlaps() {
  const seen = e => { const s = getComputedStyle(e); return e.offsetWidth && s.visibility !== 'hidden' && +s.opacity > .01; }, name = e => (e.id || e.dataset.robot || e.dataset.twin || e.dataset.place || e.textContent.trim()).slice(0, 24);
  const box = (e, k) => { const r = e.getBoundingClientRect(); return { e: name(e), k, l: r.left, r: r.right, t: r.top, b: r.bottom }; };
  const names = [...document.querySelectorAll('#rlabels .rlabel, #rlabels .olabel')].filter(seen).map(e => box(e, e.classList.contains('olabel') ? 'sign' : 'name'));
  const things = [...document.querySelectorAll('.tstate, .tlive, .tdate, #teamLine, #townView, #cityCtl, #tabs, #ctl button, #systems, #cmdForm, .turns, #nav button')].filter(e => seen(e) && (e.id !== 'systems' || document.querySelector('main').classList.contains('sys'))).map(e => box(e, 'part'));
  const all = [...names, ...things], out = [];
  for (const [i, a] of all.entries()) {
    if (a.k !== 'sign' && (a.l < -1 || a.r > innerWidth + 1 || a.t < -1 || a.b > innerHeight + 1)) out.push(a.e + ' sticks out');
    for (const b of all.slice(0, i)) {
      if (a.k === 'sign' && b.k === 'sign') continue;
      if ((a.k === 'sign' && b.k === 'part') || (b.k === 'sign' && a.k === 'part')) continue;      // zoomed in, a house may well be behind the header, which has a shade of its own
      if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) out.push(a.e + ' and ' + b.e);
    }
  }
  return out;
}`;
