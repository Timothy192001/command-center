// The four screens (home, where you talk to Jarvis, the neural map, projects, the AI City), everything around them (telemetry, systems, dock, sheets)
// and the conversation with Jarvis and the robots. What there is to show comes from app.js, what is said
// from jarvis.js, and hearing and speaking from voice.js. The 3D is in orb.js, neural.js, city.js and office.js;
// on a device without 3D the same things are there as plain buttons.
'use strict';      // also keeps the functions in here to themselves
// On a slow connection the worker of the version before this one may hand out its old copy of app.js, board.js or web.js, and with
// those nothing in here starts. Then the page is loaded again: as soon as this version's own worker takes over, which has all the
// files, or else once after 11 seconds, when the old one no longer hands out old copies.
{
  const again = own => { if (!window.Hud?.up) try { if (!own && sessionStorage.getItem('cc-again')) return; sessionStorage.setItem('cc-again', 1); location.reload(); } catch (e) {} };
  navigator.serviceWorker?.addEventListener('controllerchange', () => again(true)); setTimeout(again, 11e3);
  setTimeout(() => { const t = document.getElementById('toast'); if (!window.Hud?.up) { t.textContent = 'Loading the new version\u2026'; t.classList.add('show'); } }, 1500);
}
{
const $ = id => document.getElementById(id), { esc, WEB } = App, S = () => App.state;
const main = $('main'), pager = $('pager'), sheet = $('sheet'), voiceBox = $('voice');
const STILL = matchMedia('(prefers-reduced-motion: reduce)').matches;
const COARSE = matchMedia('(pointer: coarse)').matches;      // a finger: a phone or a tablet
const wide = () => main.clientWidth >= 900;                      // the same width as in app.css
const plural = (n, one, more = one + 's') => n + ' ' + (n === 1 ? one : more);
const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };
// Replaces what is in `el` only when it is really different, so nothing blinks and the focus stays.
const drawn = new WeakMap();
function draw(el, html) { if (drawn.get(el) !== html) { drawn.set(el, html); el.innerHTML = html; } }

/* ---------- the four pages ----------
   The browser does the swiping. A page that is not on screen is out of reach, and its 3D stands still. */
const PAGES = ['home', 'neural', 'projects', 'office'], TITLES = { home: 'Home', neural: 'Neural Map', projects: 'Projects', office: 'AI City' }, pageOf = id => document.querySelector(`.page[data-page="${id}"]`);
let page = 'home', gliding = false, restT, restX;      // gliding: a button leads to `page`, and the strip is on its way there
function mark(id) {
  const left = page === 'home' && id !== 'home'; page = id; main.dataset.page = id; if (left) leave();
  for (const b of document.querySelectorAll('[data-goto]')) if (b.dataset.goto === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  [...$('dots').children].forEach((d, i) => d.classList.toggle('on', PAGES[i] === id));
  // What a swipe to either side leads to, next to the dots.
  for (const [b, to] of [[$('goPrev'), PAGES[PAGES.indexOf(id) - 1]], [$('goNext'), PAGES[PAGES.indexOf(id) + 1]]]) { b.style.visibility = to ? '' : 'hidden'; if (to) { b.dataset.goto = to; b.removeAttribute('aria-current'); put(b.querySelector('span'), TITLES[to]); } }
}
const under = () => PAGES[Math.round(pager.scrollLeft / pager.clientWidth)] || page;      // the page that is in view
function settle() {
  // WebKit now and then forgets a glide that starts in the middle of another one (two quick taps), and stops at the wrong page.
  // Once the strip has come to rest there, it is put right.
  if (gliding && under() !== page) {
    if (pager.scrollLeft !== restX) { restX = pager.scrollLeft; restT = setTimeout(settle, 140); return; }
    pager.scrollTo({ left: pageOf(page).offsetLeft, behavior: 'instant' });
  }
  gliding = false; const at = under(); if (at !== page) mark(at); if ('onscrollsnapchange' in pager) near(PAGES.indexOf(page));
  for (const id of PAGES) pageOf(id).inert = id !== page;
  const hash = page === 'home' ? '' : '#' + page;
  if (document.getElementById(location.hash.slice(1))?.closest('.page') !== pageOf(page)) history.replaceState(null, '', hash || location.pathname + location.search);
  engines();
}
function goto(id, now = STILL) {
  if (!PAGES.includes(id)) return;
  pageOf(id).inert = false; gliding = true; near(); mark(id); closeDrawer();
  pager.scrollTo({ left: pageOf(id).offsetLeft, behavior: now ? 'instant' : 'smooth' });
  clearTimeout(restT); if (now) settle(); else restT = setTimeout(settle, 800);
}
const step = dir => goto(PAGES[PAGES.indexOf(page) + dir]);
// A swipe leads to the next page. In Chromium a very quick one goes past it, in spite of scroll-snap-stop, so there a page further away
// than the next one is no place to stop at, except on the way of a button. Safari, on an iPhone too, stops at every page by itself.
const near = at => PAGES.forEach((id, i) => { pageOf(id).style.scrollSnapAlign = at === undefined || Math.abs(i - at) < 2 ? '' : 'none'; });
for (const type of ['touchstart', 'wheel']) pager.addEventListener(type, () => {
  if (gliding) gliding = false; else if ('onscrollsnapchange' in pager) near(PAGES.indexOf(page));      // a finger on the strip decides where it goes from here
}, { passive: true });
// If the page was busy while a finger went across it, the browser may hand over the whole swipe at once, and not scroll at all. It counts all the same.
{
  let from = null; const one = e => e.changedTouches[0];
  pager.addEventListener('touchstart', e => { from = e.touches?.length === 1 && !e.target.closest('canvas,input,select,textarea') ? { x: one(e).clientX, y: one(e).clientY, left: pager.scrollLeft, page } : null; }, { passive: true });
  pager.addEventListener('touchcancel', () => { from = null; }, { passive: true });      // the browser scrolls it by itself
  pager.addEventListener('touchend', e => {
    const f = from; from = null; if (!f) return; const dx = one(e).clientX - f.x, dy = one(e).clientY - f.y; if (Math.abs(dx) < 60 || Math.abs(dx) < 1.6 * Math.abs(dy)) return;
    setTimeout(() => { if (!gliding && page === f.page && pager.scrollLeft === f.left && f.left === pageOf(page).offsetLeft) step(dx < 0 ? 1 : -1); }, 160);
  }, { passive: true });
}
pager.addEventListener('scroll', () => {
  const at = under(); if (!gliding && at !== page) mark(at);
  clearTimeout(restT); restT = setTimeout(settle, 140);
}, { passive: true });
$('dots').innerHTML = PAGES.map(id => `<i data-goto="${id}"></i>`).join('');
document.addEventListener('click', e => { const b = e.target.closest('[data-goto]'); if (b) goto(b.dataset.goto); });
addEventListener('hashchange', () => { const p = document.getElementById(location.hash.slice(1))?.closest('.page')?.dataset.page; if (p && p !== page) goto(p); });

// The header and the dock lie on top of the pages, so a swipe that starts there has to be passed on.
for (const el of [$('tele'), $('dock')]) {
  let from = null, flicked = 0;
  el.style.touchAction = 'pan-y';
  el.addEventListener('pointerdown', e => { from = e.pointerType === 'touch' && !e.target.closest('input,select,#answer') ? { x: e.clientX, y: e.clientY, at: e.timeStamp } : null; });
  el.addEventListener('pointerup', e => {
    const dx = from && e.clientX - from.x, dy = from && e.clientY - from.y;
    if (from && Math.abs(dx) > 48 && Math.abs(dx) > 1.6 * Math.abs(dy) && e.timeStamp - from.at < 700) { flicked = e.timeStamp; step(dx < 0 ? 1 : -1); }
    from = null;
  });
  el.addEventListener('click', e => { if (flicked && e.timeStamp - flicked < 400) { e.preventDefault(); e.stopImmediatePropagation(); } flicked = 0; }, true);
}

/* ---------- 3D ---------- */
let neural, city, office, orb;      // undefined: not started yet. null: not possible here
const make = f => { try { return window.THREE ? f() || null : null; } catch (e) { console.warn(e); return null; } };
function engines() {
  if (page === 'home') setTimeout(startOrb);      // a moment later: first the microphone has to open, within the tap that led here
  if (page === 'neural') startNeural();
  if (page === 'office') startTown();
  const awake = !document.hidden && !document.body.classList.contains('pfull');
  neural?.run(awake && page === 'neural'); if (awake && page === 'neural') gauges();
  city?.run(awake && page === 'office' && town === 'city'); office?.run(awake && page === 'office' && town === 'office');
  orb?.run(awake && page === 'home');
}
function startOrb() {
  if (orb !== undefined) return;
  orb = make(() => Orb.mount($('orbCv'), { reduce: STILL })); if (!orb) $('vOrb').classList.add('flat');
  engines(); mooded();
}
function startNeural() {
  if (neural !== undefined) return;
  neural = make(() => Neural.mount($('neuralCv'), { labels: $('dlabels'), onOpen: openDomain, onFlick: step, onChange: motion, reduce: STILL }));
  if (!neural) pageOf('neural').classList.add('flat');
  frame(); scenes();
}
function startCity() {
  if (city !== undefined) return;
  city = make(() => City.mount($('officeCv'), { labels: $('rlabels'), onPick: openRobot, onOffice: openOffice, onPlace: openPlace, onFlick: step, onView: moved => { $('cityFit').disabled = !moved; }, reduce: STILL }));
  if (!city) $('cityTown').classList.add('flat');
  showTown(); frame(); scenes(); systems();
}
/* The city page shows the city or the small office, one at a time. Each is built once, when it is first asked for, and keeps its own
   canvas. The one you don't see stands still, so going back and forth never makes another WebGL context. */
let town = 'city';
const scene = () => town === 'office' ? office : city;
function startOffice() {
  if (office !== undefined) return;
  office = make(() => Office.mount($('deskCv'), { labels: $('desks'), onPick: openRobot, onOffice: openOffice, reduce: STILL }));
  if (!office) $('deskTown').classList.add('flat');
  frame(); scenes();
}
const startTown = () => town === 'office' ? startOffice() : startCity();
function showTown() {
  for (const b of $('townView').children) b.setAttribute('aria-pressed', b.dataset.town === town);
  $('cityTown').inert = town !== 'city'; $('deskTown').inert = town !== 'office';
  $('cityCtl').hidden = town !== 'city' || city === null;
}
function setTown(to) {
  if (to === town) return;
  scene()?.focus(null); if (TALKS(shown)) closeSheet();
  town = S().hud.town = to; App.save(); showTown(); startTown(); engines();
}
$('townView').addEventListener('click', e => { const b = e.target.closest('[data-town]'); if (b) setTown(b.dataset.town); });
// What the scenes show. Without 3D: the same names, in a list.
function scenes() {
  const { domains, robots, projects } = App.world();
  if (neural) neural.set(domains);
  else if (neural === null) draw($('dlabels'), domains.map(d => `<button type="button" class="dlabel" data-domain="${d.id}" data-go="domain:${d.id}" style="--c:${d.color}"><b>${d.label}</b><small>${esc(d.sub)}</small><em>${esc(gist(d))}</em></button>`).join(''));
  const map = Crew.city(robots, projects), rooms = Crew.offices(robots).map(o => ({ ...o, name: roomName(o.name), label: roomName(o.label) }));
  if (office) office.set(robots, rooms);
  else if (office === null) draw($('desks'), rooms.map(o => `<button type="button" class="olabel" data-office="${o.id}" data-go="office:${o.id}" style="--c:${o.color}"><b>${o.label}</b><small>${o.line}</small></button>` + o.robots.map(r => robotTile(r, o.color)).join('')).join(''));
  if (city) city.set(map);
  else if (city === null) draw($('rlabels'), map.places.map(o => `<button type="button" class="olabel" data-place="${o.id}"${o.office ? ` data-office="${o.office}"` : ''} data-go="${o.office ? 'office:' + o.office : 'place:' + o.id}" style="--c:${o.color}"><b>${o.label}</b><small>${o.line}</small></button>` + (o.office ? o.robots.map(r => robotTile(r, o.color)).join('') : '')).join(''));
}
const robotTile = (r, color) => `<button type="button" class="rlabel" data-robot="${esc(r.id)}" data-state="${r.state}" data-go="robot:${esc(r.id)}" style="--c:${color}"><b>${esc(r.name)}</b><small>${STATE[r.state]}</small><em>${esc(r.line)}</em></button>`;
const roomName = name => name.replace(/HQ$/, q => name === name.toUpperCase() ? 'OFFICE' : 'Office');      // in the small office it is a room, not a building
function gist(d) {
  const n = d.projects.filter(Board.VIEWS.current).length;
  return d.live ? plural(d.live, 'job') + ' running now' : d.review ? plural(d.review, 'thing') + ' to review' : n ? plural(n, 'project') : d.waiting ? d.waiting + ' waiting' : d.projects.length ? Crew.QUIET.toLowerCase() : 'nothing posted yet';
}

// The part of the scenes that nothing covers, so that they can put themselves in the middle of it.
function frame() {
  const box = { top: $('tele').offsetHeight - 12, right: wide() && main.classList.contains('sys') ? 292 : 0, bottom: $('dock').offsetHeight - 16, left: 0 };
  if (sheet.open && !sheet.classList.contains('out')) {
    if (sheet.classList.contains('side')) box.right = Math.max(box.right, sheet.offsetWidth + 40); else box.bottom = Math.max(box.bottom, sheet.offsetHeight + 6);
  }
  const strip = main.clientHeight > 620 ? 24 : 0;      // the instruments in the corners keep a strip of their own, where there is room for one
  $('hudfx').style.inset = `${box.top + 4}px ${box.right + 8}px ${$('dock').offsetHeight - 12}px 8px`; $('hudfx').classList.toggle('slim', !strip);
  neural?.inset({ ...box, top: box.top + strip, bottom: box.bottom + strip }); city?.inset(box); office?.inset(box);
}
for (const id of ['tele', 'dock']) new ResizeObserver(() => {
  if (document.body.classList.contains('typing')) return;
  document.documentElement.style.setProperty('--' + id, $(id).offsetHeight + 'px'); frame();
}).observe($(id));
let was = 0;
new ResizeObserver(() => {
  const w = main.clientWidth; if (!w || document.body.classList.contains('typing')) return;
  if (was && (was >= 900) !== wide()) drawer(wide() && S().hud.systems !== false, false);
  if (w !== was) pager.scrollTo({ left: pageOf(page).offsetLeft, behavior: 'instant' });
  if (w !== was) invite();
  was = w; frame(); neural?.resize(); city?.resize(); office?.resize(); orb?.resize();
}).observe(main);
document.addEventListener('visibilitychange', engines);

// PAN, PAUSE and REVERSE
function motion(m = neural?.state() || { pan: false, paused: true, dir: 1 }) {
  $('btnPan').setAttribute('aria-pressed', m.pan); $('btnPause').setAttribute('aria-pressed', m.paused); $('btnReverse').setAttribute('aria-pressed', m.dir < 0);
  word();
}
$('btnPan').addEventListener('click', () => { neural?.pan(!neural.state().pan); motion(); });
$('btnPause').addEventListener('click', () => { neural?.pause(!neural.state().paused); motion(); });
$('btnReverse').addEventListener('click', () => { neural?.reverse(); motion(); });

// The city's own buttons, for whoever has no two fingers free. The fingers and the mouse do the same.
$('cityOut').addEventListener('click', () => city?.zoom(1 / 1.6)); $('cityIn').addEventListener('click', () => city?.zoom(1.6));
$('cityTurn').addEventListener('click', () => city?.turn()); $('cityFit').addEventListener('click', () => city?.home());

/* ---------- telemetry ---------- */
const two = n => String(n).padStart(2, '0'), WORDS = { listening: 'LISTENING', thinking: 'THINKING', speaking: 'SPEAKING' };
let touched = Date.now(), sending = false;
const mood = () => sending && voice.state === 'idle' ? 'thinking' : voice.state;
function word() {
  const m = mood(), rest = m === 'idle' && (Date.now() - touched > 90e3 || (!STILL && page === 'neural' && !!neural?.state().paused));
  put($('hudWord'), WORDS[m] || (rest ? 'IDLE' : 'STANDING BY'));
  $('hudState').dataset.mood = rest ? 'rest' : m;
}
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { touched = Date.now(); word(); }, { capture: true, passive: true });
// The instruments around the neural map: which way it faces, how close it is, how fast it is drawn, and where the board came from.
let gaugeT;
function gauges() {
  clearTimeout(gaugeT); const awake = page === 'neural' && !document.hidden; if (!awake) return;
  const g = neural?.gauges(), { board } = App.about();
  if (g) { put($('gAz'), String(g.az).padStart(3, '0') + '\u00b0'); put($('gEl'), (g.el < 0 ? '\u2212' : '+') + String(Math.abs(g.el)).padStart(2, '0') + '\u00b0'); put($('gZoom'), g.zoom.toFixed(1) + '\u00d7'); put($('gFps'), g.running ? String(g.fps) : '--'); put($('gNodes'), String(g.nodes)); }
  put($('gBoard'), board.from === 'GitHub' && !board.problem ? 'LIVE' : board.from ? 'SAVED COPY' : 'LOADING');
  if (!STILL) gaugeT = setTimeout(gauges, 250);
}
function clock() {
  const d = new Date(), h = d.getHours();
  put($('clock'), [h, d.getMinutes(), d.getSeconds()].map(two).join(':'));
  put($('date'), [d.toLocaleDateString('en-US', { weekday: 'short' }), d.getDate(), d.toLocaleDateString('en-US', { month: 'short' })].join(' ').toUpperCase());
  const hello = (h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening') + (S().voice.name ? ', ' + S().voice.name : '');
  put($('hello'), hello); put($('vHello'), hello);
  word();
  setTimeout(clock, 1000 - Date.now() % 1000);
}

/* ---------- SYSTEMS ---------- */
function facts() {
  const { board } = App.about(), can = voice.can();
  return {
    ...App.world(), crew: App.world().robots, board, office: city !== null && !!window.THREE,
    wake: !can.wake ? 'no' : S().voice.wake ? 'on' : 'off', speech: can.listen, voice: !can.speak ? 'no' : S().voice.mute ? 'muted' : can.voice,
    offline: !WEB ? 'desktop' : navigator.serviceWorker?.controller ? 'saved' : 'no',
  };
}
function systems() {
  const rows = Crew.systems(facts());
  if ($('sysList').children.length !== rows.length) $('sysList').innerHTML = rows.map(r => `<li><button type="button" data-sys="${r.id}"><span>${r.name}</span><em class="badge"></em><small></small></button></li>`).join('');
  rows.forEach((r, i) => {
    const b = $('sysList').children[i].firstElementChild, badge = b.querySelector('.badge');
    badge.dataset.b = r.badge; put(badge, r.badge); put(b.querySelector('small'), r.note); b.title = r.note;
    b.onclick = () => { if (!wide()) closeDrawer(); act(r.go); };
    b.onpointerenter = b.onfocus = () => put($('sysNote'), r.note);
  });
  const n = badge => rows.filter(r => r.badge === badge).length;
  put($('sysNote'), [n('LIVE') + ' live', n('ON CALL') + ' on call', n('STANDBY') + ' on standby'].join(' \u00b7 '));
}
// keep: remember it for next time. Only a wide screen does; on a phone it is a drawer that starts closed.
function drawer(open, keep = true) {
  main.classList.toggle('sys', open); $('systems').inert = !open;
  for (const b of [$('btnSystems'), $('navSystems')]) b.setAttribute('aria-expanded', open);
  if (keep && wide()) { S().hud.systems = open; App.save(); }
  if (open && !wide()) $('sysClose').focus({ preventScroll: true });
  frame();
}
const closeDrawer = () => { if (!wide() && main.classList.contains('sys')) drawer(false); };
for (const b of [$('btnSystems'), $('navSystems')]) b.addEventListener('click', () => drawer(!main.classList.contains('sys')));
$('sysClose').addEventListener('click', () => { drawer(false); (wide() ? $('btnSystems') : $('navSystems')).focus({ preventScroll: true }); });
$('shade').addEventListener('click', closeDrawer);
$('openSettings').addEventListener('click', () => { closeDrawer(); openSettings(); });

/* ---------- what everything says ---------- */
const STATE = { working: 'working', review: 'needs you', standby: 'standby' }, LANES = { review: 'Needs my review', running: 'Running now', ready: 'Ready to ship' };
const domainOf = id => Crew.DOMAINS.find(d => d.id === id), colorOf = id => domainOf(id)?.color || 'var(--cy)';
const item = (go, color, title, more, text) => `<button type="button" class="item" data-go="${esc(go)}" style="--c:${color}"><i></i><b>${esc(title)}</b><em>${esc(more)}</em>${text ? `<span>${esc(text)}</span>` : ''}</button>`;
const pctOf = n => n === null || n === undefined ? '' : n + '%';
// A task that belongs to no project leads to whoever does it.
const triageItem = x => item(x.kind === 'project' ? 'project:' + x.id : 'robot:' + x.robots[0], colorOf(x.domain), x.title, x.live ? (x.live > 1 ? x.live + ' running' : 'running') : pctOf(x.pct), x.why);
const NOTHING = { review: 'Nothing is waiting for you.', running: 'Nothing is running right now.', ready: 'Nothing is ready to go out yet.' };

// The brief as it stands on the projects page, where a greeting is already over it.
const today = b => b.parts.filter(p => p.id !== 'hello').map(p => p.text).join(' ') || b.text;

/* ---------- the plan ----------
   At the top of the projects page: a greeting, which list, and everything in it, with what needs you and what is running first.
   A tap on one of them opens it in place. */
let unfolded = '';
const keyOf = x => x.kind + ':' + x.id, planned = () => { const { robots, triage, projects } = App.world(); return { robots, triage, projects, ...Crew.priorities({ projects }, robots, App.listed, Infinity, triage) }; };
function plan() {
  const { robots, triage, projects, items, counts } = planned(), which = App.listed, working = robots.filter(r => r.state === 'working').length, asking = triage.review.length;
  draw($('planLine'), `<b style="--c:var(--ok)">${working}</b> ${working === 1 ? 'AI' : 'AIs'} working \u00b7 ` + (asking ? `<b style="--c:var(--am)">${asking}</b> ${asking === 1 ? 'thing needs' : 'things need'} you` : 'nothing needs you'));
  for (const b of $('planLists').children) { b.setAttribute('aria-pressed', b.dataset.hv === which); put(b.querySelector('b'), String(counts[b.dataset.hv])); }
  const html = items.map(x => row(x, robots, projects)).join('') || `<li class="none"><p>${which === 'completed' ? 'Nothing is completed yet.' : which === 'all' || !counts.all ? 'Nothing is on the board yet.' : Crew.QUIET + '.'}</p>${which === 'current' && counts.all ? '<button type="button" data-hv="all">Show everything</button>' : ''}</li>`;
  if (drawn.get($('planList')) !== html) { const at = $('planList').contains(document.activeElement) && document.activeElement.dataset.fold; draw($('planList'), html); if (at) [...$('planList').querySelectorAll('[data-fold]')].find(b => b.dataset.fold === at)?.focus({ preventScroll: true }); }
}
function row(x, robots, projects) {
  const key = keyOf(x), open = key === unfolded, p = x.kind === 'project' && projects.find(p => p.id === x.id), g = p && Board.progress(p), team = robots.filter(r => (x.robots || []).includes(r.id)), fact = (name, text) => text && text !== x.why ? `<dt>${name}</dt><dd>${esc(text)}</dd>` : '';
  const facts = p ? fact('Next', p.next) + fact('Held up by', p.blocker) + (g.total ? `<dt>Steps</dt><dd>${g.done} of ${g.total} done</dd>` : '') + fact('About', p.notes && p.notes.length < 220 ? p.notes : '') : '';
  return `<li data-tone="${x.tone}"${open ? ' class="open"' : ''}><button type="button" class="prow" data-fold="${esc(key)}" aria-expanded="${open}"><i></i><b>${esc(x.title)}</b><em>${esc(x.word)}${x.live > 1 ? ' \u00d7' + x.live : ''}</em><span>${esc(x.why)}</span>${x.pct === null || x.pct === undefined ? '' : `<small><u style="width:${x.pct}%"></u><s>${x.pct}%</s></small>`}</button>
    <div class="pfold"${open ? '' : ' inert'}><div><p>${esc(x.why)}</p>${facts ? `<dl>${facts}</dl>` : ''}${team.length ? `<div class="chips who">${team.map(r => chip('robot:' + r.id, r.name + ' \u00b7 ' + STATE[r.state], r.color)).join('')}</div>` : ''}
    <div class="chips">${p ? chip('project:' + p.id, 'Open project') : chip('robot:' + x.robots[0], 'See who does it')}<button type="button" data-about="${esc(x.title)}">Ask Jarvis</button></div></div></div></li>`;
}
$('projects').addEventListener('click', e => {
  const b = e.target.closest('[data-fold],[data-hv],[data-about]'); if (!b) return;
  if (b.dataset.about) return openVoice('Tell me about ' + b.dataset.about);
  if (b.dataset.hv) { unfolded = ''; App.list(b.dataset.hv); plan(); if (!b.isConnected) $('planLists').querySelector('[aria-pressed=true]').focus({ preventScroll: true }); return; }
  // Opened in place, so that it can grow. What is noted down as drawn is what plan() would draw now.
  const li = b.closest('li'), key = b.dataset.fold; unfolded = unfolded === key ? '' : key;
  for (const l of $('planList').children) { const on = l === li && !!unfolded, f = l.querySelector('[data-fold]'); if (!f) continue; l.classList.toggle('open', on); f.setAttribute('aria-expanded', on); l.querySelector('.pfold').inert = !on; }
  const { robots, projects, items } = planned(); drawn.set($('planList'), items.map(x => row(x, robots, projects)).join(''));
  if (unfolded) setTimeout(() => { if (li.isConnected && li.classList.contains('open')) { const box = li.getBoundingClientRect(), low = $('dock').getBoundingClientRect().top; if (box.bottom > low) $('board').scrollBy({ top: Math.min(box.bottom - low + 6, box.top - $('tele').offsetHeight), behavior: STILL ? 'instant' : 'smooth' }); } }, STILL ? 0 : 260);
});

function everything() {
  const { robots, triage } = App.world(), w = S().weather, working = robots.filter(r => r.state === 'working').length, asking = triage.review.length;
  put($('hudLine'), [working + (working === 1 ? ' AI' : ' AIs') + ' working', asking ? asking + (asking === 1 ? ' needs you' : ' need you') : 'nothing needs you', w && Math.round(w.temp) + '\u00b0 in ' + w.place.split(',')[0]].filter(Boolean).join(' \u00b7 '));
  // In the city: how many are at work, and how many of them all want something from you.
  const beacons = robots.filter(r => r.beacon).length;
  draw($('teamLine'), `<b style="--c:var(--ok)">${working}</b> working \u00b7 ${beacons ? `<b style="--c:var(--am)">${beacons}</b> ${beacons === 1 ? 'needs' : 'need'} you` : `<b>${robots.filter(r => r.state === 'standby').length}</b> on standby`}`);
  for (const b of $('tri').children) { const n = triage[b.dataset.tri].length; put(b.firstElementChild, String(n)); b.dataset.n = n; }
  put($('deckTown').firstElementChild, String(working)); $('deckTown').dataset.n = working;
  if (!talking.brief) put($('brief'), today(Jarvis.brief(about())) + (S().sample ? '\n\nThe checklist and email below are examples. Edit or delete them.' : ''));
  plan(); scenes(); systems();
  if (sheet.open && shown && !shown.keep) fill();
}

/* ---------- sheets ----------
   One sheet that slides up on a phone and stands at the right on a computer, where the scene next to it can still be used. */
let shown = null, opener = null;
const TALKS = s => s?.kind === 'robot' || s?.kind === 'office' || s?.kind === 'place';      // the sheets you can ask something in
function openSheet(s) {
  if (sheet.open && TALKS(shown)) quiet();      // you turned to something else: that robot stops listening and talking
  if (!sheet.open) opener = document.activeElement;
  shown = s; sheet.dataset.kind = s.kind; sheet.classList.remove('out');
  $('shBody').innerHTML = '<div class="log" aria-live="polite"></div><div class="info"></div>';
  $('shAsk').hidden = !s.ask; $('shText').value = '';
  if (s.ask) { $('shText').placeholder = 'Ask ' + s.ask; $('shText').setAttribute('aria-label', 'Ask ' + s.ask); }
  fill(); $('shBody').scrollTop = 0; whereabouts();
  const side = sheet.open ? sheet.classList.contains('side') : wide();
  sheet.classList.toggle('side', side); main.classList.toggle('beside', side);
  if (!sheet.open) { if (side) sheet.show(); else sheet.showModal(); $('shTitle').focus({ preventScroll: true }); }      // the title is read out first
  frame();
}
function fill() {
  const { title, sub, color, html, ready } = shown.draw(), info = $('shBody').querySelector('.info');
  put($('shTitle'), title); put($('shSub'), sub || ''); sheet.style.setProperty('--c', color || 'var(--cy)');
  if (drawn.get(info) !== html) { const open = info.querySelector('.older')?.open; draw(info, html); if (open) info.querySelector('.older')?.setAttribute('open', ''); ready?.(info); whereabouts(); }
}
function closeSheet() {
  if (!sheet.open || sheet.classList.contains('out')) return;
  const done = () => { if (sheet.classList.contains('out')) { sheet.classList.remove('out'); sheet.close(); } };
  sheet.classList.add('out');
  if (STILL) done(); else { sheet.addEventListener('animationend', done, { once: true }); setTimeout(done, 320); }
}
sheet.addEventListener('close', () => {
  const s = shown; shown = null; sheet.style.transform = ''; main.classList.remove('beside');
  if (TALKS(s) && !s.left) ended(); else showing = false;
  if (s?.kind === 'robot' || s?.kind === 'office' || s?.kind === 'place') scene()?.focus(null);
  if (s?.kind === 'domain') neural?.focus(null);
  // This comes a moment later. Whoever is typing somewhere else by then is left alone.
  const at = document.activeElement; if (opener?.isConnected && !opener.closest('[inert]') && (!at || at === document.body || sheet.contains(at))) opener.focus({ preventScroll: true });
  frame();
});
sheet.addEventListener('cancel', e => { e.preventDefault(); closeSheet(); });
sheet.addEventListener('click', e => { const r = sheet.getBoundingClientRect(); if (e.target === sheet && (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right)) closeSheet(); });
$('shClose').addEventListener('click', closeSheet);
// Pull it down to close it.
for (const grip of [$('grip'), sheet.querySelector('.shhead')]) {
  let y = null, at = 0;
  grip.addEventListener('pointerdown', e => { if (wide() || e.target.closest('button')) return; y = e.clientY; at = e.timeStamp; grip.setPointerCapture(e.pointerId); });
  grip.addEventListener('pointermove', e => { if (y !== null) sheet.style.transform = `translateY(${Math.max(0, e.clientY - y)}px)`; });
  const end = e => {
    if (y === null) return;
    const dy = e.clientY - y, fast = dy / Math.max(1, e.timeStamp - at) > .5; y = null;
    if (e.type === 'pointerup' && (dy > 110 || (dy > 24 && fast))) closeSheet(); else sheet.style.transform = '';
  };
  grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
}

const chip = (go, label, color) => `<button type="button" data-go="${esc(go)}"${color ? ` style="--c:${color}"` : ''}>${esc(label)}</button>`;
const taskItem = (t, robots, projects) => { const r = robots.find(r => r.id === t.robot), p = projects.find(p => p.id === t.project); return item(p ? 'project:' + p.id : 'robot:' + t.robot, r?.color || 'var(--cy)', t.title, r?.short || '', p?.name || ''); };
const projectItem = p => item('project:' + p.id, colorOf(Crew.domainOf(p)), p.name, pctOf(Board.progress(p).pct), p.blocker ? 'Blocked: ' + p.blocker : p.next || p.status);
// The projects in a sheet: the current ones, and the older ones folded up below them.
function projectList(title, list) {
  const rows = l => l.slice(0, 8).map(projectItem).join('') + (l.length > 8 ? `<p class="note">and ${l.length - 8} more</p>` : ''), now = list.filter(Board.VIEWS.current), old = list.filter(p => !now.includes(p));
  return !list.length ? '' : `<h3>${title}</h3>${rows(now) || `<p class="note">${Crew.QUIET}.</p>`}${old.length ? `<details class="older"><summary>${plural(old.length, 'older project')}</summary>${rows(old)}</details>` : ''}`;
}
const meter = (name, n) => `<div class="meter"><span>${esc(name)}</span><div class="bar"><i style="width:${n || 0}%"></i></div><span>${n === null ? 'not set' : n + '%'}</span></div>`;

function openDomain(id) {
  if (!domainOf(id)) return;
  closeVoice(); if (page === 'neural') neural?.focus(id);
  openSheet({ kind: 'domain', id, draw() {
    const { domains, robots, projects } = App.world(), d = domains.find(x => x.id === id), s = S(), being = st => d.tasks.filter(t => t.status === st);
    const today = s.lists.daily.filter(i => !i.done), order = { h: 0, m: 1, l: 2 }, mail = [...s.emails].sort((a, b) => order[a.p] - order[b.p]);
    const part = (name, list, max = 5) => list.length ? `<h3>${name}</h3>${list.slice(0, max).join('')}${list.length > max ? `<p class="note">and ${list.length - max} more</p>` : ''}` : '';
    const own = id === 'comm' ? part('Priority emails', mail.map(m => item('section:mail', m.p === 'h' ? 'var(--hot)' : m.p === 'm' ? 'var(--am)' : 'var(--bl)', m.sub, { h: 'urgent', m: 'soon', l: 'later' }[m.p], m.from)))
      : id === 'memory-cortex' ? part('On your list today', today.map(i => item('section:lists', 'var(--cy)', i.t, '', ''))) : '';
    return { title: d.label, sub: d.sub, color: d.color, html: `
      <p class="row"><span class="badge" data-b="${d.badge}">${d.badge}</span><span class="note">${esc(gist(d))}</span></p>
      ${part('Needs you', being('review').map(t => taskItem(t, robots, projects)))}
      ${part('Running now', being('working').map(t => taskItem(t, robots, projects)))}
      ${own}
      ${projectList('Projects', d.projects)}
      ${part('Waiting its turn', being('queued').map(t => taskItem(t, robots, projects)))}
      ${d.projects.length || d.tasks.length || own ? '' : '<p class="note">Nothing is on the board for this yet. A project shows up here when its "domain" in projects.json is ' + d.id + '.</p>'}
      ${d.robots.length ? `<h3>Who works on it</h3><div class="chips">${d.robots.map(r => chip('robot:' + r.id, r.name + ' \u00b7 ' + STATE[r.state], r.color)).join('')}</div>` : ''}
      <div class="chips">${id === 'comm' ? chip('voice:', 'Talk to Jarvis') : ''}${id === 'memory-cortex' ? chip('brief:', 'Brief me') : ''}${chip('page:projects', 'Open the projects page')}</div>` };
  } });
}

// One of the three headquarters: who belongs there and what each of them is working on. A question goes to the one who leads it.
function openOffice(id) {
  const find = () => Crew.offices(App.world().robots).find(o => o.id === id), first = find(); if (!first) return;
  closeVoice(); if (page === 'office') scene()?.focus('office:' + id);
  const lead = first.robots[0];
  openSheet({ kind: 'office', id, who: lead.id, ask: lead.name, draw() {
    const o = find(); if (!o) return { title: first.name, html: '' };
    return { title: page === 'office' && town === 'office' ? roomName(o.label) : o.label, sub: `${plural(o.robots.length, 'AI')} \u00b7 ${o.line}`, color: o.color, html: `
      ${o.robots.map(r => `<button type="button" class="item desk" data-go="robot:${esc(r.id)}" data-state="${r.state}" style="--c:${r.color}"><i></i><b>${esc(r.name)}</b><em>${STATE[r.state]}</em><span>${r.live.length > 1 ? r.live.slice(0, 4).map(t => esc(t.title)).join('<br>') + (r.live.length > 4 ? `<br>and ${r.live.length - 4} more` : '') : esc(r.line)}</span>${r.review.length && r.state !== 'review' ? `<span class="due">Needs you: ${esc(r.review[0].text)}</span>` : ''}${r.state === 'working' && r.next.length ? `<span>Next up: ${esc(r.next[0].title)}</span>` : ''}</button>`).join('')}
      <p class="note">Tap one of them to see everything it does and to ask it something. The box below asks ${esc(lead.name)}.</p>` };
  } });
}

// One of the places in the city where the work is done: what is made there, and who is on it. The box asks whoever works there, or Jarvis.
function openPlace(id) {
  const find = () => { const { robots, projects } = App.world(); return Crew.city(robots, projects).places.find(p => p.id === id); }, first = find(); if (!first) return;
  if (first.office) return openOffice(first.office);
  closeVoice(); if (page === 'office') scene()?.focus('place:' + id);
  const lead = first.robots[0] || App.world().robots.find(r => r.id === 'jarvis') || { id: 'jarvis', name: 'Jarvis' };
  openSheet({ kind: 'place', id, who: lead.id, ask: lead.name, draw() {
    const o = find(); if (!o) return { title: first.name, html: '' }; const { robots } = App.world(), live = o.jobs.filter(j => j.kind === 'live'), next = o.jobs.filter(j => j.kind !== 'live');
    const job = j => { const r = robots.find(r => r.id === j.robot); return item(j.project ? 'project:' + j.project : 'robot:' + j.robot, r?.color || o.color, j.text, r?.short || '', j.name); }, part = (name, list) => list.length ? `<h3>${name}</h3>${list.slice(0, 5).map(job).join('')}${list.length > 5 ? `<p class="note">and ${list.length - 5} more</p>` : ''}` : '';
    return { title: o.label, sub: o.line, color: o.color, html: `
      ${part('Being worked on', live)}
      ${part('Next in line', next)}
      ${projectList('Projects', o.projects)}
      ${o.projects.length || o.jobs.length ? '' : '<p class="note">Nothing on the board belongs here yet. As soon as something does, somebody walks over and gets to work.</p>'}
      ${o.robots.length ? `<h3>Who works here</h3><div class="chips">${o.robots.map(r => chip('robot:' + r.id, r.name + ' \u00b7 ' + STATE[r.state], r.color)).join('')}</div>` : ''}
      <p class="note">The box below asks ${esc(lead.name)}.</p>` };
  } });
}

// Where somebody is in the city right now. It changes all the time, so it is kept apart from the rest of the sheet.
function whereabouts() { const el = shown?.kind === 'robot' && sheet.open && $('shBody').querySelector('.where'); if (el) { const text = town === 'city' && city?.where(shown.id) || ''; put(el, text); el.hidden = !text; } }
setInterval(whereabouts, 1000);

// key: which one of them, if there are several of the same AI in the city.
function openRobot(id, key) {
  if (!App.world().robots.some(r => r.id === id)) return;
  closeVoice(); if (page === 'office') scene()?.focus(town === 'office' ? id : key || id);
  const name = App.world().robots.find(r => r.id === id).name;
  openSheet({ kind: 'robot', id, ask: name, draw() {
    const r = App.world().robots.find(r => r.id === id); if (!r) return { title: name, html: '' };
    const day = Board.day(r.updated), rows = (title, list) => list.length ? `<h3>${title}</h3>${list.slice(0, 5).map(t => { const p = r.projects.find(p => p.id === t.project) || App.project(t.project); return item(p ? 'project:' + p.id : 'section:ai', r.color, t.title, '', p?.name || ''); }).join('')}${list.length > 5 ? `<p class="note">and ${list.length - 5} more</p>` : ''}` : '';
    const chips = [
      r.key && r.next.length && !r.live.some(t => t.here) && `<button type="button" data-start="${r.key}" style="--c:${r.color}">${WEB ? 'Copy & open its next task' : 'Start its next task'}</button>`,
      r.key && `<button type="button" data-site="${r.key}" style="--c:${r.color}">Open ${esc(App.AGENTS[r.key].name)}</button>`,
      r.silent && '<button type="button" data-howto>Copy status instructions</button>',
    ];
    return { title: r.name, sub: [STATE[r.state], Crew.OFFICES.find(o => o.id === r.office)?.name, r.runsOn && 'runs on ' + r.runsOn, day && 'reported ' + day.toLocaleDateString([], { month: 'short', day: 'numeric' })].filter(Boolean).join(' \u00b7 '), color: r.color, html: `
      <p class="lede">${esc(r.line)}</p><p class="where" hidden></p>
      ${r.project ? meter(r.project.name, r.project.pct) : ''}
      ${r.review.map(x => `<p class="ask">${esc(x.text)}</p>`).join('')}
      <div class="chips">${chips.filter(Boolean).join('')}</div>
      ${rows('Working on', r.live)}${rows('Next in line', r.next)}
      ${projectList('Its projects', r.projects)}
      <div class="chips">${chip('office:' + r.office, 'See the whole ' + Crew.OFFICES.find(o => o.id === r.office).name, r.color)}</div>
      <h3>About</h3><p class="note">${esc(r.role || 'No description yet.')}${r.done ? ` ${plural(r.done, 'task')} finished.` : ''}${r.silent ? ' It has not posted any status yet. Copy the instructions above, paste them to it, and it goes to work.' : ''}</p>` };
  } });
}

function openTriage(id = 'review') {
  if (!LANES[id]) return;
  closeVoice();
  openSheet({ kind: 'triage', id, draw() {
    const { triage } = App.world();
    return { title: 'PRIORITIES', sub: 'worked out from the shared board and your queues', color: { review: 'var(--am)', running: 'var(--ok)', ready: 'var(--pu)' }[id], html: `
      <div class="tabs" role="group" aria-label="Priorities">${Object.entries(LANES).map(([k, name]) => `<button type="button" data-go="triage:${k}" aria-pressed="${k === id}">${name} ${triage[k].length}</button>`).join('')}</div>
      <div>${triage[id].map(triageItem).join('') || `<p class="note">${NOTHING[id]}</p>`}</div>` };
  } });
}

// Buttons that lead somewhere say so in data-go="kind:id".
document.addEventListener('click', e => {
  const b = e.target.closest('[data-go],[data-start],[data-site],[data-howto]'); if (!b) return;
  const { go, start, site } = b.dataset;
  if (go) { const [type, id] = go.split(':'); act({ type, id }); }
  else if (start) act({ type: 'start', to: start });
  else if (site) App.openSite(site);
  else { const r = App.world().robots.find(r => r.id === shown?.id); if (r) copy(Crew.howToPost(r), `Copied. Paste it to ${r.name}, and the city shows what it is doing.`); }
});
function copy(text, said) {
  let done; try { done = navigator.clipboard.writeText(text); } catch (e) { done = Promise.reject(e); }
  done.then(() => App.toast(said), () => App.toast('This browser didn\u2019t allow copying.'));
}
$('tri').addEventListener('click', e => { const b = e.target.closest('[data-tri]'); if (b) openTriage(b.dataset.tri); });

// Puts something on the projects page in view, between the header and the dock.
function bring(el) {
  if (!el) return;
  const board = $('board'); goto('projects');
  requestAnimationFrame(() => board.scrollTo({ top: board.scrollTop + el.getBoundingClientRect().top - board.getBoundingClientRect().top - $('tele').offsetHeight - 6, behavior: STILL ? 'instant' : 'smooth' }));
}
const SECTIONS = { triage: 'projects', projects: 'projects', weather: 'weather', lists: 'lists', mail: 'mail', ai: 'ai' };

/* ---------- doing what was asked ----------
   The kinds of things Jarvis can offer or do are listed in jarvis.js. */
// from: which conversation the button that asks for it belongs to.
function act(d, from) {
  const s = S();
  switch (d?.type) {
    case 'page': closeVoice(); closeSheet(); App.list(d.list); goto(d.id); break;
    case 'domain': openDomain(d.id); break;
    case 'robot': openRobot(d.id); break;
    case 'office': openOffice(d.id); break;
    case 'place': openPlace(d.id); break;
    case 'triage': openTriage(d.id); break;
    case 'project': { closeVoice(); closeSheet(); const card = App.card(d.id); if (card) bring(card); else App.toast('That project is not on the board any more.'); break; }
    case 'section': closeVoice(); closeSheet(); App.list(d.list); bring($(SECTIONS[d.id] || 'projects')); break;
    case 'systems': closeVoice(); closeSheet(); drawer(true); break;
    case 'settings': closeVoice(); openSettings(); break;
    case 'about': openSettings('about'); break;
    case 'voice': if (d.set) setVoice(d.set); else openVoice(); break;
    case 'ask': voice.unlock(); respond(d.text, from || (shown?.ask ? inSheet : page === 'home' ? inVoice : inDock), true).then(again); break;
    case 'mic': voice.unlock(); voice.set({ recognition: true }); listen(from || (shown?.ask ? inSheet : inVoice)); break;      // forget that it was blocked
    case 'dictate': dictate((from || (shown?.ask ? inSheet : inVoice)) === inVoice ? $('vText') : $('shText')); break;
    case 'aloud': quiet(); voice.unlock(); voice.say(d.text, { pitch: d.pitch }).then(ok => { if (!ok && voice.state === 'idle') App.toast(SILENT); }); break;
    case 'audio': audio(true); break;
    case 'brief': closeSheet(); if (page === 'home') { respond('brief me', inVoice, true).then(again); break; } goto('projects'); speakBrief(); break;      // on the voice screen it is simply his next answer
    case 'refresh': App.refresh().then(ok => App.toast(ok ? 'The newest board from GitHub is showing.' : 'GitHub didn\u2019t answer, so this is the last saved copy.')); break;
    case 'send': App.send(d.to, d.text); break;
    case 'start': { const why = App.startNext(d.to); if (why) App.toast(why); break; }
    case 'queue': App.queue(d.to, d.text); break;
    case 'add': App.add(d.list, d.text); break;
    case 'tick': App.tick(d.list, d.id); break;
    case 'hush': quiet(); break;
    case 'close': closeVoice(); break;
    case 'motion': {
      const { pan, pause, reverse } = d.set || {}, m = neural?.state(); if (!m) break;
      if (pan !== undefined) neural.pan(pan); if (pause !== undefined) neural.pause(pause); if (reverse) neural.reverse();
      motion(); break;
    }
  }
}

/* ---------- the conversation ----------
   The same for the voice screen, a robot's sheet and the command bar; only the place where it shows differs. */
const talking = { brief: false }, said = {}, last = {};      // said: what was talked about with an AI, last: the subject of the previous answer. Both per robot, '' is Jarvis
let turn = 0, stop = null, speaker = '';
// Leaving the voice screen or closing a robot's sheet ends the conversation, unless the answer itself led away to show you something: then he finishes his sentence.
let showing = false, acting = false;
const leave = () => { clearTimeout(dictated); clearTimeout(next); if (!acting) quiet(); };
function ended() { if (showing) showing = false; else quiet(); }
function quiet() { turn++; stop?.abort(); stop = null; voice.cancel(); voice.hush(); voice.think(false); }
const about = (robot = '') => ({ ...App.about(), name: S().voice.name, llm: !!AI.saved(), systems: Crew.systems(facts()), voice: { mute: S().voice.mute, rate: S().voice.rate }, last: last[robot] || null, places: Crew.city(App.world().robots, App.world().projects).places.map(p => ({ id: p.id, name: p.name, line: p.line, jobs: p.jobs.filter(j => j.kind === 'live').map(j => ({ robot: j.robot, text: j.name || j.text })), projects: p.projects.filter(Board.VIEWS.current).map(x => x.name) })) });
function buttons(host, list = []) {
  host.replaceChildren(...list.map(a => { const b = document.createElement('button'); b.type = 'button'; b.textContent = a.label; b.onclick = () => act(a.do, host.id === 'vActs' ? inVoice : host.id === 'replyActs' ? inDock : inSheet); return b; }));
}
const inVoice = {
  robot: () => '',
  asked(text) { put($('vYou'), text); put($('vSays'), ''); buttons($('vActs')); },
  says(text, list) { put($('vSays'), text); buttons($('vActs'), list); if (!list) $('vSays').parentNode.scrollTop = 1e6; else $('vSays').parentNode.scrollTop = 0; },
};
const inDock = {
  robot: () => '',
  asked() { $('answer').hidden = false; put($('reply'), '\u2026'); buttons($('replyActs')); },
  says(text, list) { $('answer').hidden = false; put($('reply'), text); buttons($('replyActs'), list); },
};
const inSheet = {
  robot: () => shown?.who || shown?.id || '',
  asked(text) {
    const log = $('shBody').querySelector('.log'), line = who => { const p = document.createElement('p'); p.className = who; log.append(p); return p; };
    line('me').textContent = text; this.line = line('it'); this.line.textContent = '\u2026';
    this.acts = document.createElement('div'); this.acts.className = 'chips'; log.append(this.acts); this.line.scrollIntoView({ block: 'nearest' });
  },
  says(text, list) { if (!this.line) return; put(this.line, text); buttons(this.acts, list); (list?.length ? this.acts : this.line).scrollIntoView({ block: 'nearest' }); },
};

const PITCH = { claude: -.04, chatgpt: .08, 'real-estate-leads': .14, 'marketplace-flipper': .2, 'kalshi-forecaster': .04, quant: -.1, 'trade-research': -.07, 'sermon-builder': -.13, 'ai-study-coach': .17 };      // so the robots don't all sound like Jarvis
// What he said did not come out, for instance because the phone wanted a tap of its own. Then the answer gets a button that says it in that tap.
const IPHONE = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const SILENT = IPHONE ? 'Nothing came out. Switch off silent mode, turn the volume up, and tap again.' : 'Nothing came out. Check the volume of this device, and try again.';
function spokenAt(place, mine, ok, text, pitch, shownText, actions = []) {
  if (ok || mine !== turn || S().voice.mute || !voice.can().speak || document.hidden) return;
  place.says(shownText, [{ label: '\u25b6 Play it aloud', do: { type: 'aloud', text, pitch } }, ...actions]);
}
async function respond(raw, place, spoken) {
  const text = String(raw || '').trim(); if (!text) return;
  quiet();
  const mine = ++turn, robot = place.robot(), c = about(robot), a = robot && robot !== 'jarvis' ? Jarvis.ask(robot, text, c) : Jarvis.answer(text, c), pitch = S().voice.pitch + (PITCH[robot] || 0);
  last[robot] = a.about; speaker = robot;
  place.asked(text);
  if (a.known || !AI.saved()) {
    const silent = spoken && S().voice.mute && place !== inVoice && a.run?.type !== 'voice';      // the voice screen shows it by itself
    place.says(a.text, silent ? [...a.actions || [], { label: 'Audio is off. Turn it on', do: { type: 'audio' } }] : a.actions);
    const after = a.run?.type === 'close', first = a.run && !after && a.run.type !== 'hush';
    if (first) { const box = sheet.open ? sheet : null; acting = true; try { act(a.run); } finally { acting = false; } showing = !!box && (!box.open || box.classList.contains('out')); }
    if (a.run?.type === 'hush') return;
    if (spoken && !S().voice.mute) { const ok = await voice.say(a.say, { pitch }); spokenAt(place, mine, ok, a.say, pitch, a.text, a.actions); }
    if (after && mine === turn) act(a.run);
    return a;
  }
  // An open question: a real AI answers it, with the dashboard to go by.
  const history = said[robot] ||= [], messages = [...history, { role: 'user', text }], speech = spoken && !S().voice.mute ? voice.stream({ pitch }) : null, me = stop = new AbortController();
  voice.think(true);
  try {
    const r = await AI.ask({ system: Jarvis.system(c, robot && robot !== 'jarvis' ? robot : undefined), messages, signal: me.signal, onText(chunk, soFar) { if (mine !== turn) return; place.says(soFar); speech?.push(chunk); } });
    if (mine !== turn) return;
    said[robot] = [...messages, { role: 'assistant', text: r.text }].slice(-12);
    place.says(r.text + (r.stopped === 'length' ? ' \u2026' : ''), []);
    voice.think(false); if (speech) { const ok = await speech.end(); spokenAt(place, mine, ok, r.text, pitch, r.text); }
  } catch (e) {
    if (mine !== turn || e.kind === 'stopped') return;
    voice.think(false); speech?.stop?.();
    place.says(e.message, a.actions);
    if (spoken && !S().voice.mute) await voice.say(e.message, { pitch });
  } finally { if (stop === me) stop = null; }
  return a;
}

/* ---------- voice mode ---------- */
const TYPE = 'This device doesn\u2019t let the page use speech recognition. Tap the box below, then the microphone key on your keyboard, and just talk: I answer when you stop.';
const ASKING = 'Starting the microphone. If your phone asks, allow the microphone and speech recognition.';
const HELP = [{ label: 'Dictate instead', do: { type: 'dictate' } }, ...(WEB ? [{ label: 'Try the microphone again', do: { type: 'mic' } }] : [])];
// An iPhone only brings up the keyboard for a box that gets the focus in a tap, and not for one that has it already.
function dictate(box) { if (document.activeElement === box) box.blur(); box.focus(); }
const STARTERS = [['Brief me', 'brief me'], ['What needs my review?', 'what needs my review'], ['What\u2019s running now?', 'what is running right now'], ['Weather', 'what is the weather like']].map(([label, text]) => ({ label, do: { type: 'ask', text } }));
const voice = Voice.create({ recognition: WEB, transcribe: null, lang: 'en-US', on: heard });

function openVoice(text) {
  voice.unlock(); closeDrawer();
  if (sheet.open) { quiet(); shown.left = true; sheet.classList.remove('out'); sheet.close(); }      // left: its conversation ends here, not when the browser gets round to telling that it closed
  if (page !== 'home') {
    const keys = document.activeElement?.matches(':focus-visible');
    goto('home'); if (keys) $('vMic').focus({ preventScroll: true });
    put($('vYou'), ''); put($('vSays'), ''); buttons($('vActs'), STARTERS);
  }
  if (text) return respond(text, inVoice, true).then(again);
  listen(inVoice);
}
// Something else asks for your attention, on this page or on another one.
function closeVoice() { if (page === 'home') leave(); }
// Asks for what you say, and answers it. free: hands-free, so he listens by himself, and the last answer with its buttons stays until you say something.
async function listen(place, free = false) {
  const how = voice.can().listen;
  if (how === 'typing' || how === 'no') {
    quiet(); if (place === inVoice) { put($('vSays'), TYPE); buttons($('vActs'), [...HELP.slice(1), ...STARTERS]); }
    return dictate(place === inVoice ? $('vText') : $('shText'));
  }
  quiet(); const mine = turn;
  if (place === inVoice && !free) { put($('vYou'), ''); buttons($('vActs')); }
  hearing = place; alone = free; ears = false; mooded();
  const text = await voice.listen();
  if (mine !== turn || !(place === inVoice ? page === 'home' : sheet.open)) return;
  if (place === inSheet) $('shText').value = '';
  if (text) again(await respond(text, place, true));
}
let hearing = null, alone = false, ears = false, asked = false, next, dictated;      // ears: the microphone is really on. asked: the text about allowing it is showing. next: his next turn      // where it hears for, whether it listens by itself, and the pause after dictating
// Hands-free: after an answer it listens again. A phone may refuse that without a tap, and then it simply waits for one.
function again(a) {
  const mine = turn; clearTimeout(next); if (a?.run?.type === 'close') return;      // a moment later: a phone first has to finish with the sound of what he said
  if (S().voice.handsfree) next = setTimeout(() => { if (mine === turn && S().voice.handsfree && page === 'home' && !sheet.open && !document.hidden && !document.body.classList.contains('typing') && voice.state === 'idle' && ['yes', 'recorder'].includes(voice.can().listen)) listen(inVoice, true); }, 300);
}

function mooded() {
  const m = mood(), how = voice.can().listen, typing = how === 'typing' || how === 'no';
  word();
  put($('vWord'), WORDS[m] || 'STANDING BY'); voiceBox.dataset.mood = m;
  put($('vMicText'), { listening: ears ? 'LISTENING \u00b7 TAP WHEN DONE' : 'STARTING THE MICROPHONE\u2026', thinking: 'THINKING \u00b7 TAP TO STOP', speaking: 'TAP TO INTERRUPT' }[m] || (typing ? COARSE ? 'TAP TO DICTATE' : 'TYPE OR DICTATE' : 'TAP TO SPEAK'));
  voiceBox.dataset.ears = m === 'listening' && ears ? 'on' : 'off';
  const off = S().voice.mute, mum = !voice.can().speak; $('vHint').classList.toggle('warn', off || mum);
  put($('vHint'), mum ? 'This device can\u2019t speak, so answers are only shown.' : off ? 'Audio is off, so answers are only shown. Tap to turn it on.' : IPHONE ? 'No sound? Switch off silent mode and turn the volume up. Tap to test.' : 'Tap here to test the sound.');
  $('shMic').classList.toggle('on', m === 'listening' && ears && hearing === inSheet);
  $('core').dataset.mood = m; neural?.mood(m); orb?.mood(m);
  put($('briefBtn'), talking.brief ? 'STOP' : 'BRIEF ME');
}
const onVoice = () => page === 'home' && hearing !== inSheet;
function heard(e) {
  if (e.type === 'state') { if (e.state !== 'speaking' && e.state !== 'thinking') { city?.talk(null, 0); office?.talk(null, 0); } mooded(); }
  else if (e.type === 'level') { neural?.level(e.level); orb?.level(e.level); if (page === 'neural') $('core').style.setProperty('--lv', e.level.toFixed(2)); if (voice.state === 'speaking') scene()?.talk(speaker || 'jarvis', e.level); }
  else if (e.type === 'ready') { ears = true; if (asked) { asked = false; put($('vSays'), ''); } mooded(); }
  else if (e.type === 'asking') { if (alone) return; if (onVoice()) { asked = true; put($('vSays'), ASKING); buttons($('vActs'), HELP.slice(0, 1)); } else App.toast(ASKING); }
  else if (e.type === 'partial') { if (hearing === inSheet) $('shText').value = e.text; else put($('vYou'), e.text); }
  else if (e.type === 'wake') openVoice(e.text);
  else if (e.type === 'voices' || e.type === 'can') { systems(); mooded(); if (shown?.kind === 'settings') shown.voices?.(); }
  else if (e.type === 'problem' && !(alone && ['no-speech', 'silent'].includes(e.kind))) {      // hands-free, saying nothing is fine
    const text = e.kind === 'blocked' && !e.own ? TYPE : e.text, stuck = ['blocked', 'mic', 'silent'].includes(e.kind); asked = false;
    if (onVoice()) { put($('vSays'), text); buttons($('vActs'), stuck ? [...HELP, ...STARTERS.slice(0, 2)] : STARTERS); if (e.kind === 'blocked') $('vText').focus(); }
    else if (text) App.toast(text);
    systems(); mooded();
  }
}
for (const b of document.querySelectorAll('[data-voice]')) b.addEventListener('click', () => { if (page === 'home') { closeDrawer(); mic(); } else openVoice(); });
function mic() {
  voice.unlock(); clearTimeout(next);
  if (voice.state === 'listening') return voice.stopListening();
  if (mood() === 'thinking') return quiet();
  listen(inVoice);
}
$('vMic').addEventListener('click', mic); $('vOrb').addEventListener('click', mic);
$('vSet').addEventListener('click', () => { closeVoice(); openSettings(); });
// Turned on, he says so at once: then you know that you hear him.
function audio(on) {
  setVoice({ mute: !on }); if (!on) return voice.hush();
  voice.unlock(); if (voice.state === 'idle') voice.say('Audio on.', { pitch: S().voice.pitch }).then(ok => { if (!ok && voice.state === 'idle' && voice.can().speak) App.toast(SILENT); });
}
$('vMute').addEventListener('click', () => audio(S().voice.mute));
$('vHint').addEventListener('click', () => { if (S().voice.mute) return audio(true); quiet(); voice.unlock(); voice.say('At your service. If you can hear me, the sound is on.', { pitch: S().voice.pitch }).then(ok => { if (!ok && voice.state === 'idle') App.toast(SILENT); }); });
$('vConv').addEventListener('click', () => { const on = !S().voice.handsfree; setVoice({ handsfree: on }); if (on && voice.state === 'idle') mic(); });
$('vForm').addEventListener('submit', e => { e.preventDefault(); const t = $('vText').value; $('vText').value = ''; clearTimeout(dictated); if (COARSE) $('vText').blur(); voice.unlock(); respond(t, inVoice, true).then(again); });      // the keyboard goes away, so that you see him answer
$('shAsk').addEventListener('submit', e => { e.preventDefault(); const t = $('shText').value; $('shText').value = ''; clearTimeout(dictated); voice.unlock(); respond(t, inSheet, true); });
$('shMic').addEventListener('click', () => { voice.unlock(); if (voice.state === 'listening') voice.stopListening(); else listen(inSheet); });
// The microphone key of a phone's keyboard types by itself and never presses Enter. A pause means you are done.
for (const [box, form] of [['vText', 'vForm'], ['shText', 'shAsk']]) $(box).addEventListener('input', e => {
  clearTimeout(dictated); clearTimeout(next);
  if (e.inputType === 'insertDictationResult' || (matchMedia('(pointer: coarse)').matches && voice.can().listen === 'typing' && $(box).value.trim().split(/\s+/).length > 2 && (e.data || '').trim().includes(' '))) dictated = setTimeout(() => { if ($(box).offsetParent) $(form).requestSubmit(); }, 1600);
});

$('cmdForm').addEventListener('submit', e => {
  e.preventDefault(); const text = $('prompt').value.trim(); if (!text || $('target').value !== 'jarvis') return;
  $('prompt').value = ''; voice.unlock(); respond(text, inDock, true);
});
const invite = () => { const to = $('target').value; $('prompt').placeholder = to !== 'jarvis' ? 'write to ' + (App.AGENTS[to]?.name || 'all three').toLowerCase() : main.clientWidth < 380 ? 'ask jarvis' : 'ask or tell jarvis anything'; };
$('target').addEventListener('change', () => { $('ctxBox').hidden = $('target').value === 'jarvis'; invite(); });
$('answerClose').addEventListener('click', () => { quiet(); App.reply(''); if (!matchMedia('(pointer: coarse)').matches) $('prompt').focus(); });      // on a phone that would bring up the keyboard

async function speakBrief() {
  if (talking.brief) return quiet();
  quiet(); voice.unlock();
  const b = Jarvis.brief(about()); talking.brief = true; put($('brief'), today(b)); mooded();
  if (!voice.can().speak || S().voice.mute) App.toast(S().voice.mute ? 'Jarvis is muted, so here it is to read.' : 'This device can\u2019t speak, so here it is to read.');
  await voice.say(b.say, { pitch: S().voice.pitch });
  talking.brief = false; mooded();
}
$('briefBtn').addEventListener('click', speakBrief);

/* ---------- settings ---------- */
function setVoice(change) {
  const v = Object.assign(S().voice, change); App.save();
  voice.set({ uri: v.uri, rate: v.rate, pitch: v.pitch, mute: v.mute, wake: v.wake });
  $('vMute').setAttribute('aria-pressed', !v.mute); put($('vMute').querySelector('span'), v.mute ? 'AUDIO OFF' : 'AUDIO ON');
  $('vConv').setAttribute('aria-pressed', v.handsfree); put($('vConv').querySelector('span'), v.handsfree ? 'CONVERSATION ON' : 'CONVERSATION OFF');
  systems(); mooded();
}
const linkAI = () => voice.set({ transcribe: AI.canTranscribe() ? blob => AI.transcribe(blob) : null });
const VERSION = document.querySelector('meta[name="version"]')?.content || '';

function openSettings(at) {
  closeVoice();
  const s = { kind: 'settings', id: 'settings', keep: true, draw() {
    const v = S().voice, can = voice.can(), mine = AI.saved(), P = AI.PROVIDERS;
    return { title: 'SETTINGS', sub: 'saved on this device only', html: `
      <div class="set"><label for="setName">What Jarvis calls you</label><input id="setName" maxlength="40" autocomplete="off" value="${esc(v.name)}"></div>
      <h3>Jarvis\u2019s voice</h3>
      <div class="set"><label for="setVoice">Voice</label><select id="setVoice"></select></div>
      <div class="set"><label for="setRate">Speed</label><input id="setRate" type="range" min="0.7" max="1.5" step="0.05" value="${v.rate}"></div>
      <div class="set"><label for="setPitch">Pitch</label><input id="setPitch" type="range" min="0.6" max="1.4" step="0.05" value="${v.pitch}"></div>
      <label class="check"><input type="checkbox" id="setMute"${v.mute ? ' checked' : ''}><span>Mute<small>Answers are shown, not spoken.</small></span></label>
      <label class="check"><input type="checkbox" id="setFree"${v.handsfree ? ' checked' : ''}><span>Conversation mode<small>After each answer Jarvis listens again, until you close voice mode.</small></span></label>
      <label class="check"><input type="checkbox" id="setWake"${v.wake && can.wake ? ' checked' : ''}${can.wake ? '' : ' disabled'}><span>Wake word<small>${can.wake ? 'Say \u201cJarvis\u201d while the app is open. The microphone stays on for it, and your browser may send what it hears to its maker to recognise it.' : 'Not possible here: this device doesn\u2019t let a page listen all the time.'}</small></span></label>
      <div class="chips"><button type="button" id="setTest">Hear it</button></div>
      <p class="note" id="setGoes" hidden></p>
      <h3>Open questions, with your own AI key (optional)</h3>
      <p class="note">Jarvis already answers questions about your projects, AIs, lists, emails and weather by himself. With a key he can also talk about anything else${can.listen === 'typing' ? ', and a Grok or ChatGPT key lets this device understand your voice' : ''}.</p>
      ${mine ? `<p class="note good">Connected to ${esc(P[mine.provider].name)}. Key ending in ${esc(mine.tail)}.</p>
        <div class="set"><label for="aiModel">Model</label><select id="aiModel"><option value="${esc(mine.model)}">${esc(mine.modelName || mine.model)}</option></select></div>
        <div class="chips"><button type="button" id="aiForget" style="--c:var(--hot)">Remove the key</button></div>`
      : `<div class="set"><label for="aiWho">Company</label><select id="aiWho">${Object.entries(P).map(([k, p]) => `<option value="${k}">${esc(p.name)}</option>`).join('')}</select></div>
        <div class="set"><label for="aiKey">API key</label><input id="aiKey" type="password" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="${esc(Object.values(P)[0].hint)}"></div>
        <div class="chips"><button type="button" id="aiSave">Check and save the key</button></div>`}
      <p class="note" id="aiNoteSet" role="status"></p>
      <p class="note">The key stays on this device. It is never put in projects.json, in an export or on GitHub, and it is only sent to the company it belongs to.${WEB ? ' Other sites at the same web address, such as your own other GitHub pages, could read it, so give it a spending limit.' : ''} An open question goes there together with a summary of this dashboard: projects, tasks, lists, weather, and the senders and subjects of your emails. They bill it to your key.</p>
      <h3 id="setAbout">This app</h3>
      <p class="note">${!WEB ? 'Runs from the files on this computer.' : navigator.serviceWorker?.controller ? 'Saved on this device, so it opens without internet too. A new version loads by itself when you come back to the app.' : 'It saves itself for offline use as soon as it has loaded once over the internet.'} Version ${esc(VERSION)}.</p>`,
      ready: wire };
  }, voices() {
    const list = voice.voices(), el = $('setVoice'), note = $('setGoes'), ears = voice.can().listen; if (!el) return;
    note.textContent = [ears === 'yes' && 'What you say may go to your browser\u2019s maker to be recognised.', ears === 'recorder' && 'What you say is recorded, and the company your key belongs to turns it into text.',
      list.some(v => !v.local) && 'A voice marked \u201conline\u201d is made by your browser\u2019s maker, who then gets the words Jarvis says.'].filter(Boolean).join(' '); note.hidden = !note.textContent;
    if (document.activeElement === el) return;
    el.replaceChildren(...[{ uri: '', name: list[0] ? 'Best British male voice (' + list[0].name + ')' : 'No voices on this device' }, ...list].map(x => { const o = document.createElement('option'); o.value = x.uri; o.textContent = x.name + (x.uri && x.lang ? ' \u00b7 ' + x.lang : '') + (x.uri && !x.local ? ' \u00b7 online' : ''); o.selected = x.uri === S().voice.uri; return o; }));
  } };
  openSheet(s);
  if (at === 'about') $('setAbout').scrollIntoView({ block: 'nearest' });
}
function wire() {
  shown.voices();
  const say = (text, good) => { const n = $('aiNoteSet'); if (n) { n.textContent = text; n.className = 'note ' + (good ? 'good' : 'warn'); } };
  $('setName').oninput = e => { S().voice.name = e.target.value.trim(); App.save(); };
  $('setVoice').onchange = e => { setVoice({ uri: e.target.value }); $('setTest').click(); };
  $('setRate').oninput = e => setVoice({ rate: +e.target.value });
  $('setPitch').oninput = e => setVoice({ pitch: +e.target.value });
  $('setMute').onchange = e => { setVoice({ mute: e.target.checked }); if (e.target.checked) voice.hush(); };
  $('setFree').onchange = e => setVoice({ handsfree: e.target.checked });
  $('setWake').onchange = e => { voice.unlock(); setVoice({ wake: e.target.checked }); };
  $('setTest').onclick = () => { quiet(); voice.unlock(); voice.say('At your service' + (S().voice.name ? ', ' + S().voice.name : '') + '. All systems are standing by.', { pitch: S().voice.pitch }).then(ok => { if (!ok && !S().voice.mute && !voice.can().speak) App.toast('This device can\u2019t speak.'); }); };
  if ($('aiWho')) {
    $('aiWho').onchange = e => { $('aiKey').placeholder = AI.PROVIDERS[e.target.value].hint; };
    $('aiKey').oninput = e => { const who = AI.guess?.(e.target.value); if (who) { $('aiWho').value = who; } };
    $('aiSave').onclick = async () => {
      const provider = $('aiWho').value, key = $('aiKey').value.trim(); if (!key) return say('Paste the key first.');
      $('aiSave').disabled = true; say('Checking\u2026', true);
      try {
        const [best] = await AI.models({ provider, key }); if (!best) throw new Error('That key works, but it has no model that can chat.');
        AI.save({ provider, key, model: best.id, modelName: best.name }); linkAI(); systems();
        if (shown?.kind === 'settings') { fill(); say('Saved. Jarvis can answer anything now.', true); }
      } catch (e) { say(e.message); if ($('aiSave')) $('aiSave').disabled = false; }
    };
  } else {
    $('aiForget').onclick = () => { AI.forget(); for (const k in said) delete said[k]; linkAI(); systems(); fill(); say('The key is gone from this device.', true); };
    const mine = AI.saved(), el = $('aiModel');
    AI.models().then(list => {
      if (!el.isConnected || !list.length) return;
      el.replaceChildren(...list.map(m => { const o = document.createElement('option'); o.value = m.id; o.textContent = m.name; o.selected = m.id === mine.model; return o; }));
      el.onchange = () => { const m = list.find(m => m.id === el.value); AI.save({ model: m.id, modelName: m.name }); };
    }, e => say(e.message));
  }
}

/* ---------- keyboard ----------
   A phone's keyboard covers the bottom of the page without telling it, and an iPhone may push the page up as well. What can
   still be seen is measured, so that the box you type in stays in it and the scenes behind keep their size. */
const eye = window.visualViewport;
function keys() {
  if (!eye || eye.scale > 1.02) return;
  const gone = document.documentElement.clientHeight - eye.height, on = gone > 110 && matchMedia('(pointer: coarse)').matches, top = on ? Math.min(gone, Math.max(0, eye.offsetTop)) : 0, root = document.documentElement.style;
  document.body.classList.toggle('typing', on);
  root.setProperty('--vt', top + 'px'); root.setProperty('--kb', (on ? gone - top : 0) + 'px');
}
eye?.addEventListener('resize', keys); eye?.addEventListener('scroll', keys);
addEventListener('keydown', e => {
  const typing = e.target.closest?.('input,textarea,select,[contenteditable]'), mod = e.ctrlKey || e.metaKey;
  if (mod && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); const box = $('prompt').offsetParent ? $('prompt') : $('vText'); if (box === $('vText')) { closeSheet(); if (page !== 'home') goto('home', true); } box.focus(); box.select(); }
  else if (mod && !e.altKey && e.key.toLowerCase() === 'j') { e.preventDefault(); if (page === 'home' && !sheet.open) mic(); else openVoice(); }
  else if (e.key === 'Escape' && !e.defaultPrevented) { if (sheet.open) { if (!typing || !typing.value) closeSheet(); } else if (!$('answer').hidden && !e.target.closest?.('.page')) $('answerClose').click(); else if (page === 'home' && mood() !== 'idle') quiet(); else closeDrawer(); }
  else if (!typing && !mod && !e.altKey && !sheet.open && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); }
  // These pages scroll, not the window. So the keys for that need it to have the focus.
  else if (!typing && !mod && page === 'projects' && !sheet.open && /^(Page(Up|Down)|Home|End|Arrow(Up|Down))$/.test(e.key)) { const el = pageOf(page); if (!el.contains(document.activeElement)) el.focus({ preventScroll: true }); }
});

/* ---------- start ---------- */
mark(page);
drawer(false, false);
App.onThinking(on => { sending = on; mooded(); });
App.ready.then(() => {
  setVoice({}); linkAI();
  drawer(wide() && S().hud.systems !== false, false);
  if (S().hud.town === 'office') { town = 'office'; } showTown();
  buttons($('vActs'), STARTERS);
  App.on(everything); everything(); clock(); Hud.up = true;
  const here = document.getElementById(location.hash.slice(1)), at = here?.closest('.page')?.dataset.page || 'home';
  goto(at, true); if (here && here !== pageOf(at)) here.scrollIntoView();
  if (!WEB) new MutationObserver(engines).observe(document.body, { attributes: true, attributeFilter: ['class'] });      // the assistants' panel may cover everything (app.js), or go away again
  // The map and the city are built while nothing else is going on, one after the other, so that the first swipe to them finds them ready.
  const ahead = (start, wait) => setTimeout(() => (window.requestIdleCallback || setTimeout)(() => { if (!document.hidden && voice.state === 'idle') { start(); engines(); } }), wait);
  ahead(startNeural, 1500); ahead(startTown, 4500);
});
navigator.serviceWorker?.addEventListener('controllerchange', systems);
// For the tests, and for looking around in the console.
window.Hud = { goto, act, respond, voice, get page() { return page; }, get talking() { return mood() !== 'idle'; }, get scenes() { return { neural, city, office, orb }; } };
}
