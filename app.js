// The dashboard itself: what is saved on this device, the shared project board, the assistants' queues,
// the weather and the lists. hud.js puts it on the three screens and lets Jarvis talk about it.
'use strict';      // also keeps the functions in here to themselves
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const cc = window.cc;
const WEB = !!cc?.web;   // phone / browser version (no side panel; prompts open the assistant's own app)

// name: the app itself, used on buttons that open it. title: what Timothy calls it.
const AGENTS = {
  grok:   { name: 'Grok',    title: 'Grok / Jarvis',   url: 'https://grok.com/',     color: '#2ee6ff' },
  gpt:    { name: 'ChatGPT', title: 'ChatGPT / Astro', url: 'https://chatgpt.com/',  color: '#4dffa6' },
  claude: { name: 'Claude',  title: 'Claude Max',      url: 'https://claude.ai/new', color: '#ff9a3d' },
};
const SAMPLE = () => ({
  sample: true,
  lists: {
    daily: [{id:uid(),t:'Review today\u2019s calendar',done:false},{id:uid(),t:'30-minute workout',done:false},{id:uid(),t:'Answer urgent emails',done:false},{id:uid(),t:'Plan tomorrow',done:false}],
    weekly: [{id:uid(),t:'Grocery run',done:false},{id:uid(),t:'Pay bills',done:false},{id:uid(),t:'Weekly review',done:false}],
    monthly: [{id:uid(),t:'Budget check-in',done:false},{id:uid(),t:'Car maintenance',done:false}],
  },
  emails: [{id:uid(),from:'Sample sender',sub:'Delete this and add your own priority emails',p:'m'}],
  agents: { grok: [], gpt: [], claude: [] },   // filled from projects.json
  place: null, useGPS: true, weather: null,
  panel: { open: false, tab: 'grok', full: false },
  hud: { systems: null, seen: 0, town: 'city' },   // systems: null until you open or close that panel yourself. town: 'city' or 'office', what the city page shows. seen: how often the hint was shown
  voice: { name: 'Timothy', uri: '', rate: 1.02, pitch: .95, mute: false, handsfree: false, wake: false },
  board: { shared: null, from: '', at: 0, mine: Board.blank(), seen: {} },
});
let S = SAMPLE(), tab = 'daily', ready = false;
// Earlier versions started each queue with a made-up task and saved it. One that was never used can go.
const EXAMPLES = ['What are people saying about the latest tech news?', 'Brainstorm 5 weekend project ideas', 'Draft a weekly meal plan with a shopping list'];
const unusedExample = t => EXAMPLES.includes(t.t) && t.s === 'queued' && !t.reply && !t.sid;

/* ---------- storage (saved in the app's folder on this computer) ---------- */
let saveT, lost = false;
function save() { S.sample = false; clearTimeout(saveT); saveT = setTimeout(saveNow, 400); }
async function saveNow() {
  clearTimeout(saveT); saveT = null;
  if (!ready) return;
  try { await cc.save(S); lost = false; $('sync').textContent = WEB ? 'Saved on this phone' : 'Saved on this computer'; }
  catch (e) {
    $('sync').textContent = 'Couldn\u2019t save just now';
    if (!lost) toast('This device couldn\u2019t save that. Its storage may be full, and then your changes are gone when you close the app.'); lost = true;
  }
}
// A phone can close an app that isn't in front at any moment, and a new version reloads the page.
addEventListener('pagehide', () => { if (saveT) saveNow(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && saveT) saveNow(); });
// What was saved on this device, on top of what a new one starts with.
async function restore() {
  try {
    const v = await cc.load(), fresh = SAMPLE();
    // The assistants' panel starts closed the first time this version opens: it would cover the front screen.
    if (v && v.lists) S = { ...fresh, ...v, sample: false, panel: v.hud && v.panel || { ...v.panel, ...fresh.panel }, hud: { ...fresh.hud, ...v.hud }, voice: { ...fresh.voice, ...v.voice }, board: { ...fresh.board, ...v.board } };
  } catch (e) {}
  S.agents = Object.fromEntries(Object.keys(AGENTS).map(k => [k, (S.agents?.[k] || []).filter(t => !unusedExample(t))]));
  for (const e of Object.values(S.board.mine.edits)) e.at ||= Date.now();      // earlier versions didn't keep when a project was changed here, so that counts from now
}
// The app can be open in two tabs. What was changed in the other one is taken over here, or this one would undo it with the next thing it saves.
async function catchUp() { if (ready && !saveT && cc.behind?.()) { await restore(); render(); } }
addEventListener('storage', catchUp);
document.addEventListener('visibilitychange', () => { if (!document.hidden) catchUp(); });

// hud.js draws what is worked out from all this (robots, domains, priorities). `facts` is worked out once per change.
const told = []; let facts = null;
const tell = () => { facts = null; for (const f of told) f(); };

/* ---------- shared project board (projects.json) ----------
   GitHub has the one copy everybody reads. Changes made here are kept on top of it until it has
   them too (see board.js), and are saved with everything else in S. */
const REPO = 'Timothy192001/command-center';
const QUEUE_OF = { grok: 'jarvis', gpt: 'chatgpt', claude: 'claude' };   // this app's names -> names in projects.json
const queuesHere = () => Object.fromEntries(Object.entries(QUEUE_OF).map(([k, q]) => [q, S.agents[k] || []]));

// GitHub's live copy, or its public mirror (which can lag a few minutes) if that doesn't answer.
async function githubBoard() {
  let text;
  try {
    const file = await cc.getJSON(`https://api.github.com/repos/${REPO}/contents/projects.json?ref=main&t=${Date.now()}`);
    text = new TextDecoder().decode(Uint8Array.from(atob(file.content), c => c.charCodeAt(0)));
  } catch (e) { return Board.read(await cc.getJSON(`https://raw.githubusercontent.com/${REPO}/main/projects.json?t=${Date.now()}`)); }
  return Board.read(JSON.parse(text));
}
// Brings the assistants' queues in line with the shared board.
function syncQueues() {
  const { shared, seen } = S.board; if (!shared) return;
  for (const [k, q] of Object.entries(QUEUE_OF)) {
    S.agents[k] = Board.syncTasks(S.agents[k] || [], shared.queues[q], seen[k]);
    seen[k] = shared.queues[q].map(t => t.id);
  }
}
function takeBoard(shared, from) {
  const B = S.board, changed = JSON.stringify(shared) !== JSON.stringify(B.shared);
  B.from = from; B.at = Date.now();
  if (changed) {
    B.shared = shared; B.mine = Board.settle(shared, B.mine);
    syncQueues();
  }
  save();
  if (changed) render(); else { renderProjects(); tell(); }
}
let syncing, checkedAt = 0, boardProblem = '';
// Resolves to true when GitHub's own copy was read.
function syncBoard() {
  return syncing ??= (async () => {
    checkedAt = Date.now();
    // The copy that came with this page or app: shown right away on a first visit, and used when
    // GitHub can't be read, unless what is showing is at least as new.
    const ownCopy = async () => { try { const b = Board.read(await cc.loadBoard()); if (!S.board.shared || Board.newer(b, S.board.shared)) takeBoard(b, 'here'); } catch (e) {} };
    if (!S.board.shared) await ownCopy();
    try { const b = await githubBoard(); boardProblem = ''; takeBoard(b, 'GitHub'); return true; }
    catch (e) { boardProblem = /SyntaxError|projects\.json/.test(String(e)) ? 'broken' : 'offline'; }
    await ownCopy();
    renderProjects(); tell();
    return false;
  })().finally(() => { syncing = null; });
}
// projects.json with this device's changes in it.
const boardFile = () => Board.write(S.board.shared, S.board.mine, queuesHere(), { now: new Date().toISOString(), today: Board.today(), by: 'Timothy (' + (WEB ? 'phone' : 'desktop') + ')' });

/* ---------- projects panel ----------
   The board refreshes itself in the background, so cards are brought up to date in place instead
   of being rebuilt, and a card with an open form is left alone. What you are typing, which cards
   are open and where the focus is all stay as they were. */
const projHere = WEB ? 'this phone' : 'this computer';
const projLink = text => `<a href="https://github.com/${REPO}/edit/main/projects.json" target="_blank" rel="noopener">${text}</a>`;
const PROJ_FIELDS = { name: 'name', status: 'status', owners: 'owners', next: 'next step', blocker: 'blocker', repo: 'link', notes: 'notes', progress: 'progress' };
const projCards = new Map();   // project id -> its card ('' and '+' -> see renderProjects)
const projForms = new Map();   // project id ('' -> a new project) -> the form open on it
const projOpen = new Set();    // cards with their details open
let projNext = null;           // what the button in the panel's message does

const projAll = () => Crew.projects({ ...S.board, queues: queuesHere() });
const projGet = id => projAll().find(p => p.id === id);
const projSet = mine => { S.board.mine = mine; save(); render(); };
// Which list is on screen: the current projects, all of them, or the completed ones (see Board.VIEWS). That isn't saved, so
// the app always opens with the current ones. Coming back to it after a while counts as opening it: a phone only puts it away.
let projList = 'current', projAway = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) projAway = Date.now();
  else if (projList !== 'current' && Date.now() - projAway > 30 * 60e3) { projList = 'current'; renderProjects(); }
});
// The filters on top of that. Among the completed ones there is nothing to choose by status.
const projView = () => { const { st, ow } = S.projView || {}; return { st: projList !== 'completed' && Board.STATUSES.includes(st) ? st : 'All', ow: Object.keys(Board.OWNERS).includes(ow) ? ow : 'All' }; };
const projSeen = p => Board.VIEWS[projList](p) && Board.matches(p, projView().st, projView().ow);
// Makes sure that a project is in the list on screen: the current ones if it is one of those, or else all of them. A filter that hides it is switched off.
function projShow(id) {
  const p = projGet(id); if (!p) return;
  if (!Board.VIEWS[projList](p)) projList = p.current ? 'current' : 'all';
  if (!projSeen(p)) { S.projView = {}; save(); }
  renderProjects();
}
// What to say when a change took a project out of the list on screen. '' when it is still there.
function projWent(id, it) {
  const p = projGet(id); if (!p || projSeen(p)) return '';
  return Board.VIEWS[projList](p) ? `The filter is hiding ${it || esc(p.name)}.` : `${it ? 'It' : esc(p.name)} is under ${p.current ? 'Current' : 'All'} now.`;
}
const projDay = d => d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
const projTime = at => { const d = new Date(at), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return Board.today(d) === Board.today() ? t : projDay(d) + ', ' + t; };

// The message at the foot of the panel. It stays until the next thing you do here. `act` is a link,
// or the label of a button that runs `go`.
function projSay(text, act = '', go) {
  projNext = go;
  $('projNote').innerHTML = text ? `<span>${text}</span>${go ? `<button type="button" data-pgo>${act}</button>` : act}` : '';
  $('projNote').parentNode.classList.toggle('on', !!text); $('projHush').hidden = !text;
}
// For news that took a while to arrive: it never takes the place of an Undo you may still want.
const projTell = (...message) => { if (!projNext) projSay(...message); };

// Where the board on screen came from, how old it is, and how much is only on this device.
function projMeta(n) {
  const { shared, mine, from, at } = S.board, github = from === 'GitHub', copy = github ? 'the copy from ' + projTime(at) : 'the copy that came with this ' + (WEB ? 'page' : 'app');
  const day = Board.day(shared.updated), off = mine.removed.filter(id => shared.projects.some(p => p.id === id)).length;
  return [
    boardProblem === 'offline' ? 'Can\u2019t reach GitHub, so this is ' + copy
      : boardProblem ? projLink('projects.json on GitHub') + ' has a mistake in it, so this is ' + (github ? 'the last good copy, from ' + projTime(at) : copy)
      : github ? 'From GitHub, checked ' + projTime(at) : 'This is ' + copy,
    (day || shared.updatedBy) && 'updated' + (day ? ' ' + projDay(day) : '') + (shared.updatedBy ? ' by ' + esc(shared.updatedBy) : ''),
    n && (n === 1 ? '1 change is' : n + ' changes are') + ' only on ' + projHere,
    off && (off === 1 ? '1 project' : off + ' projects') + ' removed here <button type="button" data-pback>Put back</button>',
  ].filter(Boolean).join(' \u00b7 ');
}

function projCard(p) {
  const { pct, done, of } = Board.progress(p), link = Board.repoLink(p.repo), site = link && new URL(link).hostname.replace(/^www\./, '');
  const name = esc(p.name), day = Board.day(p.updated), over = p.status === 'Completed';
  const color = { Blocked: '--hot', Automated: '--ok', Completed: '--ok', 'Needs Review': '--am', 'Ready to Ship': '--pu', 'In Progress': '--cy', Active: '--cy' }[p.status] || '--faint';
  const how = pct === null ? 'Progress not set' : of ? `${over && done < of ? 'Done' : pct + '%'} \u00b7 ${done} of ${of} step${of === 1 ? '' : 's'}` : pct ? pct + '%' : 'Not started';
  const next = p.next ? `<span class="pnext">${esc(p.next)}</span>` : over ? '' : `<span class="pnext none">${p.completed ? 'All done' : 'No next step set'}</span><button type="button" class="quiet" data-pnew>${p.completed ? 'Add a next step' : 'Add one'}</button>`;
  return `<li class="proj" data-pid="${esc(p.id)}" style="--c:var(${color})">
    <div class="ptop"><h3>${name}</h3><button type="button" class="quiet" data-pedit aria-label="Edit ${name}">Edit</button></div>
    <div class="pwho"><span class="pstat">${esc(p.status)}</span><span>${esc(p.owners.join(', '))}</span>${p.current ? '' : `<span class="pold">last worked on ${projDay(new Date(p.worked))}</span>`}${link ? `<a class="prepo" href="${esc(link)}" target="_blank" rel="noopener" aria-label="${name} on ${esc(site)}">${site === 'github.com' ? 'GitHub' : esc(site)}</a>` : ''}</div>
    <div class="ptext">
      ${next ? `<div class="pline"><b>Next</b>${next}</div>` : ''}
      ${p.blocker ? `<div class="pline stop"><b>Blocker</b><span class="pblock">${esc(p.blocker)}</span></div>` : ''}
    </div>
    <div class="pfoot">
      <div class="bar" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100"${pct === null ? '' : ` aria-valuenow="${pct}"`} aria-valuetext="${how}"><i style="width:${pct || 0}%"></i></div><span>${how}</span>
      <details class="pmore"${projOpen.has(p.id) ? ' open' : ''}><summary aria-label="Details of ${name}">Details</summary>
        <p class="pnotes">${esc(p.notes)}</p>
        <ul class="items">${p.steps.map((s, i) => `<li class="${s.done ? 'done' : ''}"><label><input type="checkbox" data-step="${i}"${s.done ? ' checked' : ''}><span>${esc(s.text)}</span></label></li>`).join('')}</ul>
        <p class="note">${p.notes || of ? '' : 'No notes or steps yet. '}${day ? 'Updated ' + projDay(day) : ''}</p>
      </details>
    </div>
    ${p.clash?.length ? projClash(p) : p.local ? `<div class="pmine"><span>${p.local === 'added' ? 'Added' : 'Changed'} on ${projHere}</span><button type="button" class="quiet" data-pundo>${p.local === 'added' ? 'Remove' : 'Undo'}</button></div>` : ''}
  </li>`;
}
// The same thing was changed here and on the shared board: show what it says there, and ask.
function projClash(p) {
  const theirs = S.board.shared.projects.find(x => x.id === p.id), text = v => Array.isArray(v) ? v.join(', ') : typeof v === 'number' ? v + '%' : v;
  return `<div class="pclash"><b>The shared board changed this too</b>${p.clash.map(f => `<p><span>Shared ${PROJ_FIELDS[f]}:</span> ${esc(text(theirs[f]) || 'empty')}</p>`).join('')}
    <div><button type="button" data-ptake>Use shared version</button><button type="button" data-pkeep>Keep mine</button></div></div>`;
}

// Makes a card on the page match its new version, keeping every element that is still needed.
function projMorph(old, now) {
  if (old.nodeName !== now.nodeName) return old.replaceWith(now);
  if (old.nodeType === 3) { if (old.data !== now.data) old.data = now.data; return; }
  for (const { name } of [...old.attributes]) if (!now.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of now.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  if ('checked' in old) old.checked = now.checked;
  const was = [...old.childNodes], next = [...now.childNodes];
  next.forEach((n, i) => was[i] ? projMorph(was[i], n) : old.append(n));
  was.slice(next.length).forEach(n => n.remove());
}
function projDraw(key, html) {
  const t = document.createElement('template'); t.innerHTML = html;
  const now = t.content.firstElementChild, old = projCards.get(key);
  if (old) projMorph(old, now); else projCards.set(key, now);
  return old || now;
}

// What the panel says when there is nothing to list. all: every project there is, list: the ones on the list, before the filters.
function projEmpty(all, list, waiting) {
  const { st, ow } = projView(), days = Board.CURRENT_DAYS, some = n => n === 1 ? '1 project' : n + ' projects';
  if (waiting) return '<p>Loading your projects\u2026</p>';
  if (!S.board.shared) return '<p>Your projects couldn\u2019t be loaded. Check your internet, then try again.</p><button type="button" data-pretry>Try again</button>';
  if (!all.length) return '<p>No projects yet. Press Add project to start one.</p>';
  if (list.length) {      // the filters leave nothing of it
    const what = `${st === 'All' ? '' : st + ' '}projects${ow === 'All' ? '' : ' for ' + ow}`, older = all.filter(p => Board.matches(p, st, ow)).length;
    return projList === 'current' ? `<p>No ${what} in the last ${days} days.</p>${older ? `<button type="button" data-pv="all">Show ${some(older)} from before</button>` : '<button type="button" data-pall>Clear the filter</button>'}`
      : `<p>No ${projList === 'completed' ? 'completed ' : ''}${what}.</p><button type="button" data-pall>Clear the filter</button>`;
  }
  if (projList === 'completed') return '<p>Nothing is completed yet</p><p class="note">A project shows up here once its status is Completed or all its steps are ticked.</p>';
  const last = all.reduce((a, b) => b.worked > a.worked ? b : a);
  return `<p>Nothing worked on in the last ${days} days</p><p class="note">Latest: ${esc(last.name)}, ${projDay(new Date(last.worked))}</p><button type="button" data-pv="all">Show all ${some(all.length)}</button>`;
}

function renderProjects() {
  const { shared, mine } = S.board, all = projAll(), list = all.filter(Board.VIEWS[projList]), { st, ow } = projView(), grid = $('projGrid');
  const waiting = !shared && (syncing || !checkedAt);
  if (!shared) syncing?.then(renderProjects);      // only then is it certain that no copy could be loaded
  const n = shared && Board.pending(shared, mine, queuesHere()), M = $('projMeta'), meta = shared ? projMeta(n) : waiting ? 'Checking GitHub\u2026' : 'No copy of the board to show';
  if (M.projText !== meta) M.innerHTML = M.projText = meta;      // screen readers read this out when it is set
  M.className = 'note ' + (waiting ? '' : !shared || boardProblem ? 'warn' : S.board.from === 'GitHub' ? 'ok' : '');
  $('projAdd').disabled = $('projExport').disabled = !shared;
  $('projExport').classList.toggle('due', n > 0);
  $('projLists').hidden = !all.length;
  for (const b of $('projLists').children) { b.setAttribute('aria-pressed', b.dataset.pv === projList); b.querySelector('b').textContent = all.filter(Board.VIEWS[b.dataset.pv]).length; }
  $('projFilt').hidden = !list.length; $('projStatus').hidden = projList === 'completed';
  for (const b of $('projFilt').querySelectorAll('button')) {
    const s = b.dataset.st || st, o = b.dataset.ow || ow;
    const n = list.filter(p => Board.matches(p, s, o)).length;
    b.setAttribute('aria-pressed', s === st && o === ow); b.querySelector('b').textContent = n; b.classList.toggle('none', !n);
    if ('some' in b.dataset) b.hidden = !n && s !== st;      // the two rarer statuses only take up room when there is something in them
  }

  for (const d of grid.querySelectorAll('.pmore')) projOpen[d.open ? 'add' : 'delete'](d.closest('.proj').dataset.pid);
  // An open form stays on screen whatever the filter says, even if its project has left the board.
  const cards = projForms.has('') ? [projForms.get('').card] : [];
  for (const p of all) if (projForms.has(p.id)) cards.push(projForms.get(p.id).card); else if (projSeen(p)) cards.push(projDraw(p.id, projCard(p)));
  for (const { card } of projForms.values()) if (!cards.includes(card)) cards.splice(Math.max(0, [...grid.children].indexOf(card)), 0, card);
  const older = projList === 'current' ? all.filter(p => !p.current && !projForms.has(p.id) && Board.matches(p, st, ow)).length : 0;
  if (!cards.length) cards.push(projDraw('', `<li class="pempty">${projEmpty(all, list, waiting)}</li>`));
  // The two keys that are no project's id: '' for the text above, '+' for the line below the last card.
  else if (older) cards.push(projDraw('+', `<li class="polder"><span>${older} more ${older === 1 ? 'wasn\u2019t' : 'weren\u2019t'} worked on in the last ${Board.CURRENT_DAYS} days</span><button type="button" data-pv="all">Show all</button></li>`));
  for (const c of [...grid.children]) if (!cards.includes(c)) c.remove();
  if (cards.some((c, i) => grid.children[i] !== c)) {
    // The card you are typing in is never moved: that would drop the focus and close the phone's keyboard.
    const here = cards.indexOf(document.activeElement.closest('.proj'));
    if (here < 0) grid.append(...cards); else { cards[here].before(...cards.slice(0, here)); grid.append(...cards.slice(here + 1)); }
  }
}

/* The form remembers the project as it was when it opened. That way only what you change is saved,
   and a change somebody else makes in the meantime is noticed instead of overwritten. */
function projForm(p) {
  const id = 'pf-' + esc(p.id), at = n => `id="${id}-${n}" name="${n}" aria-describedby="${id}-${n}-e"`;
  const field = (n, label, control) => `<div class="pf pf-${n}"><label for="${id}-${n}">${label}</label>${control}<small class="bad" id="${id}-${n}-e" role="alert"></small></div>`;
  const line = (n, label, hint, keys = '') => field(n, label, `<input ${at(n)} value="${esc(p[n])}" placeholder="${hint}" autocomplete="off"${keys}>`);
  // One chip per assistant, spelled the way this project spells it, plus any other name it already has.
  const owners = [...Object.entries(Board.OWNERS).flatMap(([g, name]) => { const has = p.owners.filter(o => Board.ownerGroup(o) === g); return has.length ? has : [name]; }), ...p.owners.filter(o => !Board.ownerGroup(o))];
  const card = document.createElement('li'); card.className = 'proj editing'; card.dataset.pid = p.id;
  card.innerHTML = `<form class="pform" novalidate tabindex="-1" aria-label="${p.id ? 'Edit ' + esc(p.name) : 'New project'}">
    <h3>${p.id ? 'Edit project' : 'New project'}</h3>
    ${field('name', 'Name', `<input ${at('name')} value="${esc(p.name)}" required autocomplete="off">`)}
    ${field('status', 'Status', `<select ${at('status')}>${[...new Set([...Board.STATUSES, p.status])].map(s => `<option${s === p.status ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>`)}
    <fieldset class="pf pf-owners"><legend>Owners</legend><div class="pchips">${owners.map(o => `<label><input type="checkbox" name="owners" value="${esc(o)}"${p.owners.includes(o) ? ' checked' : ''}>${esc(o)}</label>`).join('')}</div></fieldset>
    ${line('next', 'Next step', 'What happens next')}
    ${line('blocker', 'Blocker', 'Leave empty if nothing is in the way')}
    ${line('repo', 'Link', 'owner/name or https://\u2026', ' inputmode="url" autocapitalize="none" autocorrect="off" spellcheck="false"')}
    ${field('progress', 'Progress, 0 to 100', `<input ${at('progress')} type="number" inputmode="numeric" min="0" max="100" value="${p.progress ?? ''}"><small class="hint">Only used when there are no steps</small>`)}
    ${field('notes', 'Notes', `<textarea ${at('notes')} rows="4">${esc(p.notes)}</textarea>`)}
    ${field('steps', 'Steps, one per line', `<textarea ${at('steps')} rows="${Math.min(8, Math.max(4, p.steps.length + 1))}" placeholder="Ticking steps off fills the progress bar">${esc(p.steps.map(s => s.text).join('\n'))}</textarea>`)}
    <div class="pacts"><button type="submit">${p.id ? 'Save' : 'Add project'}</button><button type="button" data-pcancel>Cancel</button>${p.id ? '<button type="button" data-premove>Remove project</button>' : ''}</div>
  </form>`;
  const F = { card, form: card.firstElementChild, before: p, shared: S.board.shared };
  F.start = projValues(F);
  return F;
}
function projValues({ form, before }) {
  const val = n => form.elements[n].value, ticked = [...form.querySelectorAll('[name=owners]:checked')].map(i => i.value), steps = [...before.steps];
  return {
    name: val('name'), status: val('status'), next: val('next'), blocker: val('blocker'), repo: val('repo'), notes: val('notes'),
    owners: [...before.owners.filter(o => ticked.includes(o)), ...ticked.filter(o => !before.owners.includes(o))],
    steps: val('steps').split('\n').map(t => t.trim()).filter(Boolean).map(text => { const i = steps.findIndex(s => s.text === text); return i < 0 ? { text, done: false } : steps.splice(i, 1)[0]; }),
    progress: val('progress') === '' ? null : +val('progress'),
  };
}
const projSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const projBad = (input, text) => { text ? input.setAttribute('aria-invalid', true) : input.removeAttribute('aria-invalid'); $(input.id + '-e').textContent = text || ''; };

function projEdit(p, field) {
  projSay();
  if (!projForms.has(p.id)) projForms.set(p.id, projForm(p));
  projType(p.id, field);
}
// Shows a form, ready to type at the end of what is there.
function projType(id, field) {
  renderProjects();
  const { card, form } = projForms.get(id), el = form.elements[field || 'name'];
  card.scrollIntoView({ block: 'nearest' });
  // On a phone, Edit doesn't jump into a field: the keyboard would cover half the form.
  if (!field && matchMedia('(pointer: coarse)').matches) return form.focus({ preventScroll: true });
  el.focus(); el.setSelectionRange(el.value.length, el.value.length);
}
function projFocus(id) {
  const card = projCards.get(id); if (!id || !card?.isConnected) return $('projAdd').focus({ preventScroll: true });
  card.querySelector('[data-pedit]').focus({ preventScroll: true }); card.scrollIntoView({ block: 'nearest' });
}
function projCancel(id) {
  const F = projForms.get(id), typed = !projSame(projValues(F), F.start);
  projForms.delete(id); renderProjects(); projFocus(id);
  if (typed) projSay('Your changes were not saved.', 'Bring them back', () => { projForms.set(id, F); projType(id); });
  else projSay();
}
// For anything that throws your changes away: does it, and offers to put them back.
function projDrop(id, mine, html, label = 'Undo') {
  const was = S.board.mine;
  projForms.delete(id); projSet(mine);
  projSay(html + ' ' + projWent(id, 'it'), label, () => { projSet(Board.settle(S.board.shared, was)); projFocus(id); });
  $('projNote').querySelector('button').focus();      // also scrolls to it: without its long form the panel can end above the screen
}
function projRemove(p) {
  const shared = S.board.shared.projects.some(x => x.id === p.id);
  projDrop(p.id, Board.remove(S.board.shared, S.board.mine, p.id), `Removed ${esc(p.name)} from ${projHere}.` + (shared ? ' Export to remove it for everyone.' : ''));
}

$('manage').addEventListener('click', e => {
  const b = e.target.closest('button'), d = b?.dataset; if (!b) return;
  const id = b.closest('.proj')?.dataset.pid, { shared, mine } = S.board;
  if (d.pv) {
    projList = d.pv; renderProjects();
    // The button below the last card and the one in the empty list go away with this, so you go on at the top of the list.
    if (!b.isConnected) { const lit = $('projLists').querySelector('[aria-pressed=true]'); lit.focus({ preventScroll: true }); lit.scrollIntoView({ block: 'nearest' }); }
  }
  else if (d.st || d.ow || 'pall' in d) { S.projView = 'pall' in d ? {} : { ...S.projView, ...d }; save(); renderProjects(); }
  else if (b.id === 'projAdd') projEdit({ id: '', name: '', status: 'Queued', owners: [], next: '', blocker: '', repo: '', notes: '', steps: [], progress: null }, 'name');
  else if ('pedit' in d) projEdit(projGet(id));
  else if ('pnew' in d) projEdit(projGet(id), 'next');
  else if ('pcancel' in d) projCancel(id);
  else if ('premove' in d) {
    if (b.classList.contains('sure')) return projRemove(projForms.get(id).before);
    const calm = () => { b.classList.remove('sure'); b.textContent = 'Remove project'; };
    b.classList.add('sure'); b.textContent = 'Press again to remove'; setTimeout(calm, 5000);
  }
  else if ('pundo' in d && projGet(id).local === 'added') projRemove(projGet(id));
  else if ('pundo' in d) projDrop(id, Board.undo(mine, id), `${esc(projGet(id).name)} is back to the shared version.`, 'Put my changes back');
  else if ('ptake' in d) projDrop(id, Board.takeShared(shared, mine, id), `${esc(projGet(id).name)} has the shared ${projGet(id).clash.map(f => PROJ_FIELDS[f]).join(' and ')} now.`, 'Put mine back');
  else if ('pkeep' in d) { projSay(); projSet(Board.keepMine(shared, mine, id)); projFocus(id); }
  else if ('pgo' in d) { const go = projNext; projSay(); go(); }
  else if (b.id === 'projHush') projSay();
  else if ('pretry' in d) $('projReload').click();
  else if ('pback' in d) { projSet({ ...mine, removed: [] }); projSay('Every project is back.'); $('projAdd').focus({ preventScroll: true }); }
});
$('projGrid').addEventListener('change', e => {
  const n = e.target.dataset.step; if (n === undefined) return;
  const p = projGet(e.target.closest('.proj').dataset.pid);
  projSay(); projSet(Board.edit(S.board.shared, S.board.mine, p.id, { steps: p.steps.map((s, i) => i === +n ? { ...s, done: e.target.checked } : s) }, Date.now()));
  const went = projWent(p.id); if (went) projSay(went, 'Show it', () => { projShow(p.id); projFocus(p.id); });
});
$('projGrid').addEventListener('input', e => { if (e.target.hasAttribute('aria-invalid')) projBad(e.target); });
$('projGrid').addEventListener('keydown', e => { if (e.key === 'Escape' && !e.isComposing && e.target.closest('.pform')) projCancel(e.target.closest('.proj').dataset.pid); });
$('projGrid').addEventListener('submit', e => {
  e.preventDefault();
  const B = S.board, F = projForms.get(e.target.closest('.proj').dataset.pid), v = projValues(F), el = F.form.elements;
  const bad = {
    name: !v.name.trim() && 'Give it a name.',
    repo: v.repo !== F.start.repo && v.repo.trim() && !Board.repoLink(v.repo) && 'Use owner/name, or a link that starts with https://',
    progress: (el.progress.validity.badInput || v.progress < 0 || v.progress > 100) && 'Use a number from 0 to 100.',
  };
  for (const [n, text] of Object.entries(bad)) projBad(el[n], text);
  const first = Object.keys(bad).find(n => bad[n]); if (first) return el[first].focus();

  const changed = Object.fromEntries(Object.entries(v).filter(([n, x]) => !projSame(x, F.start[n]))), patch = Board.diff(F.before, changed);
  const old = F.before.id, gone = old && !projGet(old);      // gone: taken off the shared board while the form was open
  if (!old || gone) B.mine = Board.add(B.shared, B.mine, gone ? { ...F.before, ...patch } : v, Board.today());
  // Edited against the board as it was when the form opened, so newer changes there still count.
  else if (Object.keys(patch).length) B.mine = Board.edit(F.shared.projects.some(p => p.id === old) ? F.shared : B.shared, B.mine, old, patch, Date.now());
  const id = old && !gone ? old : B.mine.added.at(-1).id;
  projForms.delete(old); projSay(); save(); render(); projFocus(id);
  const went = projWent(id);
  projCards.get(id)?.classList.add('flash');
  if (went) projSay('Saved. ' + went, 'Show it', () => { projShow(id); projFocus(id); });
  else if (gone) projSay(`${esc(projGet(id).name)} was taken off the shared board while you were editing it. It is back on ${projHere} with your changes.`);
});
$('projReload').addEventListener('click', async () => {
  const b = $('projReload'), says = b.innerHTML, focused = document.activeElement === b, was = JSON.stringify(S.board.shared);
  projSay(); b.disabled = true; b.innerHTML = 'Checking<span> GitHub</span>\u2026';
  const check = syncBoard(); renderProjects();
  const ok = await check, B = S.board;
  b.disabled = false; b.innerHTML = says; if (focused && document.activeElement === document.body) b.focus({ preventScroll: true });
  if (!B.shared) return;      // the panel already says so, with a button to try again
  if (ok) projTell((JSON.stringify(B.shared) === was ? 'Nothing new on GitHub.' : 'Got the newest board from GitHub.') + (Board.pending(B.shared, B.mine, queuesHere()) ? ' Your own changes are still on top.' : ''));
  else projTell(...(boardProblem === 'broken' ? ['GitHub answered, but projects.json has a mistake in it, so nothing changed here.', projLink('Fix it on GitHub')] : ['GitHub didn\u2019t answer, so nothing changed here. Check your internet and try again.']));
});
$('projExport').addEventListener('click', async () => {
  const B = S.board, was = JSON.stringify(B.shared), had = Board.pending(B.shared, B.mine, queuesHere());
  projSay();
  let where;
  try { where = await cc.exportBoard(boardFile()); }      // nothing may wait before this: a phone only allows it during the tap itself
  catch (e) { return projSay('The file couldn\u2019t be saved. Try again.'); }
  if (!where) return projSay('Export cancelled. Nothing changed.');
  const done = `projects.json was ${/^(shared|saved)/.test(where) ? '' : 'saved to '}${esc(where)}, and copied too. ${had ? 'Last step: open it on GitHub, paste over everything there, then commit.' : 'You have no changes of your own, so GitHub doesn\u2019t need it.'}${projForms.size ? ' The form you have open is not in it yet.' : ''}`;
  projSay(done, projLink('Open it on GitHub'));
  const ok = await syncBoard();
  if (JSON.stringify(B.shared) !== was) projTell(had && !Board.pending(B.shared, B.mine, queuesHere()) ? 'Your changes are on GitHub now.' : 'The shared board changed while you were exporting. Export again before you paste, so nobody\u2019s update is lost.');
  else if (!ok) projTell(done + ' GitHub didn\u2019t answer just now, so reload and export again first if somebody else may have changed the board.', projLink('Open it on GitHub'));
});

/* ---------- render ---------- */
const pct = a => a.length ? Math.round(a.filter(x => x.done).length / a.length * 100) : 0;
function render() {
  const L = S.lists[tab];
  $('items').innerHTML = L.map(i => `<li class="${i.done?'done':''}"><label><input type="checkbox" data-id="${i.id}" ${i.done?'checked':''}><span>${esc(i.t)}</span></label><button class="x" type="button" data-del="${i.id}" aria-label="Delete">\u00d7</button></li>`).join('') || '<li class="note">Nothing here yet. Add your first task below.</li>';
  const p = pct(L); $('ringPct').textContent = p + '%'; $('ringArc').style.strokeDashoffset = 314 - 314 * p / 100;
  document.querySelectorAll('#lists .tabs [data-l]').forEach(b => b.setAttribute('aria-pressed', b.dataset.l === tab));
  const open = S.lists.daily.filter(i => !i.done);
  $('focusList').innerHTML = open.slice(0, 4).map(i => `<li><label><input type="checkbox" data-fid="${i.id}"><span>${esc(i.t)}</span></label></li>`).join('') || '<li class="note">All clear for today.</li>';
  $('weekBar').style.width = pct(S.lists.weekly) + '%'; $('monthBar').style.width = pct(S.lists.monthly) + '%';
  const order = {h:0, m:1, l:2};
  $('mailList').innerHTML = [...S.emails].sort((a, b) => order[a.p] - order[b.p]).map(m => `<li><i class="flag ${m.p}"></i><div><b>${esc(m.sub)}</b><small>${esc(m.from)}</small></div><button class="x" type="button" data-mdel="${m.id}" aria-label="Done with this email">\u2713</button></li>`).join('') || '<li class="note">Inbox zero on priorities.</li>';
  renderProjects();
  renderAgents();
  const urgent = S.emails.filter(m => m.p === 'h').length;
  const going = Object.values(S.agents).flat().filter(t => t.s === 'working').length;
  $('sDay').textContent = pct(S.lists.daily) + '%'; $('sMail').textContent = urgent; $('sAi').textContent = going;
  renderWx();
  tell();
}

/* ---------- assistants' queues ----------
   Tasks come from projects.json or are typed here. One that is being worked on in another session
   (t.away, see board.js) is never started from here by itself, and it doesn't keep that assistant
   busy on this device. */
const nextUp = k => S.agents[k].find(t => t.s === 'queued');
const elsewhere = t => t.s === 'working' && !!t.away;
// The project a task belongs to, as the Projects panel shows it.
const projectOf = t => t.pid && [...Board.view(S.board.shared, S.board.mine), ...(S.board.shared?.projects || [])].find(p => p.id === t.pid);

// The cards are built once and only their contents change after that, so a refresh never touches a box you are typing in.
// At the top the ring shows the task it is on; the line under it shows how far the whole queue is.
$('agents').innerHTML = Object.entries(AGENTS).map(([k, a]) => `<div class="agent pod idle" data-a="${k}" style="--c:${a.color}">
  <header><h3>${a.title}</h3><button type="button" class="x" data-open aria-label="Open ${a.name}" title="Open ${a.name}">\u2197</button></header>
  <div class="podtop">
    <div class="ringwrap"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="rbg" cx="60" cy="60" r="50"/><circle class="rfg" cx="60" cy="60" r="50" pathLength="100"/></svg>
      <div class="rtxt"><b>0%</b><span>Idle</span></div></div>
    <div><p class="pfrom"></p><p class="ptask"></p><p class="peta"></p></div>
  </div>
  <div class="pbar"><i></i></div>
  <div class="pbtns"><button type="button" data-autorun aria-pressed="false">Auto: off</button><button type="button" data-startq data-next>${WEB ? 'Copy & open next task' : 'Start next task'}</button></div>
  <ol class="q"></ol>
  <form class="add" data-addq><input placeholder="Add a task" aria-label="New task for ${a.name}" autocomplete="off"><button type="submit">Add</button></form>
</div>`).join('');
const drawn = {};
function renderAgents() {
  for (const k of Object.keys(AGENTS)) {
    const card = document.querySelector(`.agent[data-a="${k}"]`), list = card.querySelector('.q');
    const html = S.agents[k].map((t, n) => taskHTML(k, t, n)).join('');
    if (html === drawn[k]) continue;
    const open = [...list.querySelectorAll('details[open]')].map(d => d.closest('li').dataset.t);
    list.innerHTML = drawn[k] = html;
    for (const li of list.children) if (open.includes(li.dataset.t)) li.querySelector('details')?.setAttribute('open', '');      // a prompt you are reading stays open
  }
  pods();
}
const TASK_TAG = { queued: 'Queued', working: 'In progress', review: 'Needs you', done: 'Done' };
function taskHTML(k, t, n) {
  const send = (WEB ? 'Copy & open ' : 'Send to ') + AGENTS[k].name, paste = `<button type="button" data-save>${WEB ? 'Paste answer' : 'Save copied answer'}</button>`;
  const done = '<button type="button" data-done>Mark done</button>', project = projectOf(t);
  return `<li class="${esc(t.s)}" data-t="${esc(t.id)}">
    <div class="top"><span class="num">${n + 1}</span><span>${esc(t.t)}</span><em class="tag ${esc(t.s)}">${TASK_TAG[t.s] || 'Queued'}</em></div>
    ${project ? `<p class="from">${esc(project.name)}</p>` : ''}${elsewhere(t) ? '<p class="from away">Running in another session</p>' : ''}
    ${t.p && t.p !== t.t ? `<details><summary>Read the full prompt</summary><p>${esc(t.p)}</p></details>` : ''}
    <div class="acts">
      ${t.s === 'queued' ? `<button type="button" data-run>${send}</button>` : t.s === 'review' ? done + `<button type="button" data-run>${send} again</button>` : elsewhere(t) ? done : t.s === 'working' ? paste + done : '<button type="button" data-redo>Ask again</button>' + paste}
      <span><button type="button" data-up aria-label="Move up">\u2191</button><button type="button" data-dn aria-label="Move down">\u2193</button><button type="button" data-tdel aria-label="Delete">\u00d7</button></span>
      ${elsewhere(t) ? `<button type="button" data-run>${send} anyway</button>` : ''}
    </div>${t.reply ? `<pre>${esc(t.reply)}</pre>` : ''}${t.reply && t.auto && !WEB ? '<p class="note">Saved automatically. If it looks off, copy the answer and press Save copied answer.</p>' : ''}</li>`;
}

/* ---------- AI side panel ---------- */
const views = {};
function view(k) {
  if (views[k]) return views[k];
  const w = document.createElement('webview');
  w.setAttribute('partition', 'persist:ai');
  w.setAttribute('allowpopups', '');
  w.src = AGENTS[k].url;
  w.dataset.k = k;
  w.addEventListener('did-start-loading', () => k === S.panel.tab && msg('Loading ' + AGENTS[k].name + '\u2026'));
  w.addEventListener('did-stop-loading', () => k === S.panel.tab && msg('Sign in once and the app remembers you.'));
  w.addEventListener('did-fail-load', e => e.errorCode !== -3 && k === S.panel.tab && msg(AGENTS[k].name + ' didn\u2019t load. Check your internet, then press \u21bb.'));
  $('views').append(w);
  return (views[k] = w);
}
const ready_ = k => new Promise(res => {
  const w = view(k);
  try { if (w.getWebContentsId()) return res(w); } catch (e) {}
  w.addEventListener('dom-ready', () => res(w), { once: true });
});
let toastT;
// An open sheet covers everything else, so the message moves into it.
function toast(t) {
  const el = $('toast'), home = [...document.querySelectorAll('dialog[open]')].at(-1) || document.body;
  if (el.parentNode !== home) home.append(el);
  el.textContent = t; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 6000);
}
const msg = t => { if (WEB) toast(t); else $('pmsg').textContent = t; };
function panel() {
  if (WEB) return;
  document.body.classList.toggle('po', S.panel.open);
  document.body.classList.toggle('pfull', S.panel.open && S.panel.full);
  $('pFull').textContent = S.panel.full ? 'Dashboard' : 'Expand';
  document.querySelectorAll('#ptabs [data-p]').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === S.panel.tab));
  if (S.panel.open) view(S.panel.tab);
  for (const [k, w] of Object.entries(views)) w.classList.toggle('hide', k !== S.panel.tab);
}
function showPanel(k) { if (WEB) return; S.panel.open = true; S.panel.tab = k; panel(); save(); }

// ---- reading answers back from the panel ----
// Runs inside the AI site. Finds the newest answer: text that appears after your prompt
// and wasn't on the page before you sent it.
const SNAP = `(() => ({ lines: [...new Set(document.body.innerText.split('\\n').map(s => s.trim()).filter(Boolean))].slice(-4000),
  n: document.querySelectorAll('[data-message-author-role="assistant"]').length }))()`;
const READ = (marker, before) => `((marker, before) => {
  const vis = b => b.offsetParent !== null;
  const busy = [...document.querySelectorAll('button')].some(b => vis(b) && /stop|cancel generat/i.test((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('data-testid') || '')));
  const base = new Set(before.lines);
  let out = '';
  const gpt = document.querySelectorAll('[data-message-author-role="assistant"]');
  if (gpt.length > before.n) out = gpt[gpt.length - 1].innerText;
  else {
    // Your question shows as its own line(s); the answer is everything after the last copy of it.
    const lines = document.body.innerText.split('\\n').map(l => l.replace(/\\s+/g, ' ').trim());
    let i = lines.lastIndexOf(marker);
    if (i < 0) for (let j = lines.length - 1; j >= 0; j--) if (lines[j].length < marker.length + 40 && lines[j].endsWith(marker.slice(-30))) { i = j; break; }
    if (i < 0) return { out: '', busy };
    out = lines.slice(i + 1).join('\\n');
  }
  out = out.split('\\n').map(s => s.trim()).filter(s => s && !base.has(s)).join('\\n').trim();
  return { out, busy };
})(${JSON.stringify(marker)}, ${JSON.stringify(before)})`;

const watching = {}, live = {};
async function watchAnswer(k, w, prompt, before, onAnswer) {
  const id = uid(); watching[k] = id;
  const marker = prompt.trim().split('\n').pop().replace(/\s+/g, ' ').trim();
  let last = '', same = 0;
  for (let i = 0; i < 160; i++) {              // up to ~4 minutes
    await new Promise(r => setTimeout(r, 1500));
    if (watching[k] !== id) return;            // a newer prompt took over this panel
    let r;
    try { r = await w.executeJavaScript(READ(marker, before)); } catch (e) { continue; }
    if (!r || !r.out) { same = 0; continue; }
    live[k] = r.out.length;
    if (r.out === last && !r.busy) same++; else { same = 0; last = r.out; }
    if (same >= 3) {                           // unchanged for ~4.5 s: the answer is finished
      onAnswer(last.slice(0, 20000));
      if (S.panel.tab === k) msg(AGENTS[k].name + '\u2019s answer was saved to its card automatically.');
      return;
    }
  }
  if (S.panel.tab === k) msg('Couldn\u2019t read ' + AGENTS[k].name + '\u2019s answer automatically. Copy it and press Save copied answer.');
}

let sendLock = Promise.resolve();
function sendTo(k, text, onAnswer) {
  // Phone: copy the prompt and open the assistant's app; you paste the answer back.
  if (WEB) {
    let copied; try { copied = navigator.clipboard.writeText(text); } catch (e) { copied = Promise.reject(e); }
    window.open(AGENTS[k].url, '_blank', 'noopener');
    copied.then(() => msg('Prompt copied. Paste it into ' + AGENTS[k].name + ', then copy the answer and press Paste answer on its card.'),
      () => msg('This browser didn\u2019t allow copying. Copy the prompt from its card and paste it into ' + AGENTS[k].name + '.'));
    return Promise.resolve(true);
  }
  const run = sendLock.then(() => sendNow(k, text, onAnswer));
  sendLock = run.catch(() => {});
  return run;
}
async function sendNow(k, text, onAnswer) {
  showPanel(k);
  msg('Typing into ' + AGENTS[k].name + '\u2026');
  thinking(true);
  try {
    const w = await ready_(k);
    let before = { lines: [], n: 0 };
    try { before = await w.executeJavaScript(SNAP); } catch (e) {}
    const r = await cc.sendToPanel(w.getWebContentsId(), text, true);
    msg(r.ok ? 'Sent to ' + AGENTS[k].name + '. Waiting for the answer\u2026' : r.reason);
    if (r.ok && onAnswer) watchAnswer(k, w, text, before, onAnswer);
    return r.ok;
  } catch (e) { msg('Couldn\u2019t reach ' + AGENTS[k].name + '. Try again.'); return false; }
  finally { setTimeout(() => thinking(false), 2500); }
}
let thinking = () => {};      // hud.js shows it on the front screen
// A task is finished: record how long it took (for time estimates) and,
// if Auto is on, hand the agent its next task.
function finishTask(k, t) {
  t.finished = Date.now();
  if (Board.runningHere(t)) {      // work done in another session says nothing about how long it takes here
    delete live[k];
    if (t.started) { S.stats = S.stats || {}; (S.stats[k] = S.stats[k] || []).push(t.finished - t.started); S.stats[k] = S.stats[k].slice(-8); }
  }
  t.s = 'done'; delete t.away;
  justDone[k] = { at: Date.now(), t };
  save(); render();
  if (S.autoRun?.[k]) setTimeout(() => startNext(k), 2000);
}
const justDone = {};
const saveAnswer = (t, k) => ans => { t.reply = ans; t.auto = true; finishTask(k, t); };

/* ---------- weather (Open-Meteo, free, no key) ---------- */
const ICONS = {
  sun: '<circle cx="32" cy="32" r="12" fill="#ffc857"/><g stroke="#ffc857" stroke-width="3" stroke-linecap="round"><path d="M32 6v8M32 50v8M6 32h8M50 32h8M13 13l6 6M45 45l6 6M13 51l6-6M45 19l6-6"/></g>',
  cloud: '<path d="M18 46h30a10 10 0 0 0 0-20 14 14 0 0 0-27-3A11 11 0 0 0 18 46z" fill="#9fd8ea"/>',
  rain: '<path d="M18 38h30a10 10 0 0 0 0-20 14 14 0 0 0-27-3A11 11 0 0 0 18 38z" fill="#9fd8ea"/><g stroke="#4fe3ff" stroke-width="3" stroke-linecap="round"><path d="M22 44l-3 8M32 44l-3 8M42 44l-3 8"/></g>',
  snow: '<path d="M18 38h30a10 10 0 0 0 0-20 14 14 0 0 0-27-3A11 11 0 0 0 18 38z" fill="#cfefff"/><g fill="#fff"><circle cx="22" cy="48" r="3"/><circle cx="32" cy="54" r="3"/><circle cx="42" cy="48" r="3"/></g>',
  storm: '<path d="M18 36h30a10 10 0 0 0 0-20 14 14 0 0 0-27-3A11 11 0 0 0 18 36z" fill="#7aa9bb"/><path d="M34 38l-8 12h7l-4 10 12-15h-7l4-7z" fill="#ffc857"/>',
  partly: '<circle cx="24" cy="24" r="10" fill="#ffc857"/><path d="M22 48h26a9 9 0 0 0 0-18 12 12 0 0 0-23-2A9 9 0 0 0 22 48z" fill="#9fd8ea"/>',
};
const WMO = c => c === 0 ? ['Clear','sun'] : c <= 2 ? ['Partly cloudy','partly'] : c === 3 ? ['Overcast','cloud'] : c <= 48 ? ['Fog','cloud'] : c <= 57 ? ['Drizzle','rain'] : c <= 67 ? ['Rain','rain'] : c <= 77 ? ['Snow','snow'] : c <= 82 ? ['Showers','rain'] : c <= 86 ? ['Snow showers','snow'] : ['Thunderstorm','storm'];
const COMPASS = d => ['N','NE','E','SE','S','SW','W','NW'][Math.round(d / 45) % 8];
const STATES = {AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',DC:'District of Columbia',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming'};
const abbr = st => Object.keys(STATES).find(k => STATES[k] === st) || st || '';

const hourName = at => new Date(at).toLocaleTimeString([], { hour: 'numeric' }), wet = n => n === null || n === undefined ? '' : n + '%';
function renderWx() {
  const w = S.weather;
  if (!w) { $('wxIcon').innerHTML = ICONS.partly; return; }
  const [cond, ic] = WMO(w.code);
  $('wxIcon').innerHTML = ICONS[ic];
  $('wxTemp').textContent = Math.round(w.temp) + '\u00b0';
  $('wxCond').textContent = cond + ' \u00b7 ' + w.place;
  $('wxMeta').textContent = `Feels ${Math.round(w.feels)}\u00b0 \u00b7 H ${Math.round(w.days[0].hi)}\u00b0 L ${Math.round(w.days[0].lo)}\u00b0 \u00b7 Wind ${COMPASS(w.windDir)} ${Math.round(w.wind)} mph \u00b7 Humidity ${w.hum}%${w.rise && w.set ? ' \u00b7 Sun ' + clockTime(w.rise) + ' to ' + clockTime(w.set) : ''}`;
  $('wxDays').innerHTML = w.days.slice(0, 5).map((d, i) => `<div>${i ? new Date(d.date + 'T12:00').toLocaleDateString([], {weekday:'short'}) : 'Today'}<svg viewBox="0 0 64 64" aria-hidden="true">${ICONS[WMO(d.code)[1]]}</svg><b>${Math.round(d.hi)}\u00b0</b><span>${Math.round(d.lo)}\u00b0</span>${d.rain >= 20 ? `<span class="wet" title="Chance of rain">${wet(d.rain)}</span>` : ''}</div>`).join('');
  $('wxNote').textContent = (w.how || 'Set city') + ' \u00b7 updated ' + clockTime(w.at) + ' \u00b7 Open-Meteo';
  wxGraph(w.hours || []);
}
const clockTime = at => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/* The next 24 hours: temperature as a line, and under it the chance of rain in columns of its own, so that
   neither has to share its scale. Point at an hour, or tap it, to read it; the table has all of them. */
const GRAPH = { w: 320, left: 6, right: 314, top: 16, floor: 58, rain: 74, base: 88 };
let graphed = '';
function wxGraph(all) {
  const from = Date.now() - 3600e3, hours = all.filter(h => h.at > from).slice(0, 24), G = GRAPH, key = JSON.stringify(hours);
  $('wxGraph').parentNode.hidden = hours.length < 6; if (hours.length < 6 || key === graphed) return;
  graphed = key;
  const t = hours.map(h => Math.round(h.temp)), hi = Math.max(...t), lo = Math.min(...t), x = i => G.left + i / (hours.length - 1) * (G.right - G.left), y = v => G.floor - (hi === lo ? .5 : (v - lo) / (hi - lo)) * (G.floor - G.top - 6);
  const at = i => `${x(i).toFixed(1)},${y(t[i]).toFixed(1)}`, line = hours.map((_, i) => at(i)).join(' '), top = t.indexOf(hi), low = t.lastIndexOf(lo), rains = hours.some(h => h.rain >= 5), wettest = hours.reduce((a, b) => (b.rain || 0) > (a.rain || 0) ? b : a);
  const mark = (i, dy) => `<circle cx="${x(i).toFixed(1)}" cy="${y(t[i]).toFixed(1)}" r="4" class="gdot"/><text x="${Math.min(G.right - 12, Math.max(G.left + 12, x(i))).toFixed(1)}" y="${(y(t[i]) + dy).toFixed(1)}" text-anchor="middle" class="gval">${t[i]}\u00b0</text>`;
  const column = (h, i) => h.rain >= 5 ? `<rect x="${(x(i) - 4.5).toFixed(1)}" width="9" y="${(G.base - h.rain / 100 * (G.base - G.rain)).toFixed(1)}" height="${(h.rain / 100 * (G.base - G.rain)).toFixed(1)}" rx="1.5" class="grain"/>` : '';
  $('wxGraph').innerHTML = `<path d="M${G.left} ${G.floor}H${G.right}" class="gaxis"/>${rains ? `<path d="M${G.left} ${G.base}H${G.right}" class="gaxis"/>` : ''}
    <polygon points="${G.left},${G.floor} ${line} ${G.right},${G.floor}" class="garea"/><polyline points="${line}" class="gline"/>${rains ? hours.map(column).join('') : ''}
    ${hi === lo ? mark(0, -8) : mark(top, -8) + mark(low, y(lo) + 14 > G.floor ? -8 : 14)}
    ${hours.map((h, i) => i % 6 ? '' : `<text x="${x(i).toFixed(1)}" y="${rains ? 100 : 71}" text-anchor="${i ? 'middle' : 'start'}" class="gtick">${i ? hourName(h.at) : 'now'}</text>`).join('')}
    <path d="M0 0" class="gcross"/>`;
  $('wxGraph').setAttribute('viewBox', `0 0 ${G.w} ${rains ? 104 : 75}`);
  const sum = `Next ${hours.length} hours: high ${hi}\u00b0 at ${hourName(hours[top].at)}, low ${lo}\u00b0 at ${hourName(hours[low].at)}. ` + (rains ? `Rain most likely at ${hourName(wettest.at)}, ${wet(wettest.rain)}.` : wettest.rain === null ? '' : 'No rain expected.');
  $('wxGraph').setAttribute('aria-label', sum); $('wxAt').textContent = sum;
  $('wxHours').innerHTML = hours.map(h => `<tr><th scope="row">${hourName(h.at)}</th><td>${Math.round(h.temp)}\u00b0</td><td>${WMO(h.code)[0]}</td><td>${wet(h.rain) || '\u2013'}</td></tr>`).join('');
  let back;
  const point = e => {
    clearTimeout(back);
    const box = $('wxGraph').getBoundingClientRect(), i = Math.max(0, Math.min(hours.length - 1, Math.round(((e.clientX - box.left) / box.width * G.w - G.left) / (G.right - G.left) * (hours.length - 1)))), h = hours[i];
    $('wxGraph').querySelector('.gcross').setAttribute('d', `M${x(i).toFixed(1)} ${G.top - 4}V${rains ? G.base : G.floor}`);
    $('wxAt').textContent = `${hourName(h.at)}: ${Math.round(h.temp)}\u00b0, ${WMO(h.code)[0].toLowerCase()}${wet(h.rain) && ', ' + wet(h.rain) + ' chance of rain'}`;
  };
  // A finger "leaves" as soon as it is lifted. What it pointed at stays a little longer, or you could not read it.
  const leave = e => { clearTimeout(back); back = setTimeout(() => { if (key !== graphed) return; $('wxGraph').querySelector('.gcross').setAttribute('d', 'M0 0'); $('wxAt').textContent = sum; }, e.pointerType === 'touch' ? 5000 : 0); };
  Object.assign($('wxGraph'), { onpointermove: point, onpointerdown: point, onpointerleave: leave });
}
async function fetchWx(place, how) {
  const j = await cc.getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m&hourly=temperature_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto&forecast_days=6`);
  const c = j.current, d = j.daily, h = j.hourly, num = v => Number.isFinite(v) ? v : null;
  // Times come as "2026-12-21T14:00" on the clock of that place, which may not be the clock of this device.
  const ms = t => t ? Date.parse(t + 'Z') - (j.utc_offset_seconds ?? new Date().getTimezoneOffset() * -60) * 1000 : null;
  S.weather = { place: place.name, how, at: Date.now(), temp: c.temperature_2m, feels: c.apparent_temperature, hum: c.relative_humidity_2m, code: c.weather_code, wind: c.wind_speed_10m, windDir: c.wind_direction_10m,
    days: d.time.map((t, i) => ({ date: t, hi: d.temperature_2m_max[i], lo: d.temperature_2m_min[i], code: d.weather_code[i], rain: num(d.precipitation_probability_max?.[i]) })),
    hours: (h?.time || []).map((t, i) => ({ at: ms(t), temp: h.temperature_2m[i], code: h.weather_code[i], rain: num(h.precipitation_probability?.[i]) })).filter(x => x.at > Date.now() - 3600e3).slice(0, 48),
    rise: ms(d.sunrise?.[0]), set: ms(d.sunset?.[0]) };
  save(); renderWx(); tell();
}
async function placeName(lat, lon) {
  try {
    const j = await cc.getJSON(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
    const st = (j.principalSubdivisionCode || '').split('-')[1] || j.principalSubdivision || '';
    return [j.city || j.locality, st].filter(Boolean).join(', ') || 'Your location';
  } catch (e) { return 'Your location'; }
}
// Precise location from the computer if it can give one; otherwise approximate (from your internet connection).
const gps = () => new Promise(res => {
  if (!navigator.geolocation) return res(null);
  navigator.geolocation.getCurrentPosition(p => res(p.coords), () => res(null), { timeout: 8000, maximumAge: 15 * 60e3 });
});
async function ipLocate() {
  try { const j = await cc.getJSON('https://get.geojs.io/v1/ip/geo.json'); if (j.latitude) return { name: [j.city, abbr(j.region)].filter(Boolean).join(', '), lat: +j.latitude, lon: +j.longitude }; } catch (e) {}
  try { const j = await cc.getJSON('https://ipapi.co/json/'); if (j.latitude) return { name: [j.city, j.region_code].filter(Boolean).join(', '), lat: j.latitude, lon: j.longitude }; } catch (e) {}
  return null;
}
async function locate() {
  $('wxNote').textContent = 'Finding your location\u2026';
  const c = await gps();
  let place, how;
  if (c) { const lat = +c.latitude.toFixed(3), lon = +c.longitude.toFixed(3); place = { name: await placeName(lat, lon), lat, lon }; how = 'Your current location'; }
  else if ((place = await ipLocate())) how = 'Approximate location';
  else if (S.place) { place = S.place; how = 'Location unavailable \u2014 showing ' + place.name; }
  else { $('wxNote').textContent = 'Couldn\u2019t find your location. Type your city below.'; $('wxCond').textContent = 'Location needed'; return; }
  S.place = place; S.useGPS = true;
  try { await fetchWx(place, how); } catch (e) { $('wxNote').textContent = 'Weather service didn\u2019t answer. Try Refresh.'; }
}
async function setCity(q) {
  $('wxNote').textContent = 'Looking up ' + q + '\u2026';
  const [name, st] = q.split(',').map(s => s.trim());
  try {
    const j = await cc.getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=10&language=en&countryCode=US`);
    const r = j.results || [];
    const hit = (st && r.find(x => STATES[st.toUpperCase()] === x.admin1 || (x.admin1 || '').toLowerCase().startsWith(st.toLowerCase()))) || r[0];
    if (!hit) { $('wxNote').textContent = 'Couldn\u2019t find that city.'; return; }
    S.place = { name: hit.name + ', ' + abbr(hit.admin1), lat: hit.latitude, lon: hit.longitude }; S.useGPS = false;
    await fetchWx(S.place, 'Set city');
  } catch (e) { $('wxNote').textContent = 'Weather service didn\u2019t answer. Try again.'; }
}
const refreshWx = () => S.useGPS || !S.place ? locate() : fetchWx(S.place, 'Set city').catch(() => {});

/* ---------- everything Jarvis can talk about ----------
   The shape is described in jarvis.js. hud.js adds what only it knows, such as whether the page can speak. */
function world() {
  if (facts) return facts;
  const { shared } = S.board, projects = projAll();
  const w = { shared, projects, queues: queuesHere(), waiting: { comm: S.emails.length } }, robots = Crew.robots(w), triage = Crew.triage(w, robots);
  return facts = { projects, robots, triage, domains: Crew.domains(w, robots, triage) };
}
function forJarvis() {
  const w = S.weather, { updated = '', updatedBy = '' } = S.board.shared || {}, cond = x => WMO(x.code)[0];
  return {
    ...world(), now: new Date(), web: WEB, lists: S.lists, emails: S.emails,
    board: { updated, updatedBy, from: S.board.from, at: S.board.at, problem: boardProblem },
    weather: w && { place: w.place, at: w.at, temp: w.temp, feels: w.feels, hum: w.hum, cond: cond(w), wind: w.wind, windDir: COMPASS(w.windDir), rain: w.days[0]?.rain ?? null,
      days: w.days.map(d => ({ date: d.date, hi: d.hi, lo: d.lo, cond: cond(d), rain: d.rain ?? null })), hours: (w.hours || []).map(h => ({ at: h.at, temp: h.temp, cond: cond(h), rain: h.rain })), sunrise: w.rise || null, sunset: w.set || null },
  };
}

/* ---------- events ---------- */
// What came of the command bar. Buttons can follow it (see hud.js).
function reply(text) { $('reply').textContent = text; $('replyActs').replaceChildren(); $('answer').hidden = !text; }
// Sends one question to one assistant or to all three. It is remembered as a task on this device, so its answer has a card to land on.
async function sendAll(list, raw, text) {
  if (WEB) {
    list.forEach(k => S.agents[k].push({ id: uid(), t: raw, s: 'working', reply: '', started: Date.now() }));
    save(); render();
    sendTo(list[0], text);
    reply(list.length > 1 ? 'Prompt copied and ' + AGENTS[list[0]].name + ' opened. To ask the others, paste the same prompt into ChatGPT and Claude, then save each answer on its card under Agents.' : 'Prompt copied and ' + AGENTS[list[0]].name + ' opened. Paste it there, then copy the answer and press Paste answer on its card under Agents.');
    return;
  }
  reply('Sending to ' + list.map(k => AGENTS[k].name).join(', ') + '\u2026');
  const results = [];
  for (const k of list) {
    const t = { id: uid(), t: raw, s: 'working', reply: '', started: Date.now() };
    S.agents[k].push(t); save(); render();
    results.push([k, await sendTo(k, text, ans => { saveAnswer(t, k)(ans); if (list.length === 1) reply(ans); })]);
    if (!results.at(-1)[1]) t.s = 'queued';
  }
  save(); render();
  const ok = results.filter(r => r[1]).map(r => AGENTS[r[0]].name), bad = results.filter(r => !r[1]).map(r => AGENTS[r[0]].name);
  reply((ok.length ? 'Sent to ' + ok.join(', ') + '. The answer is in the panel on the right.' : '') + (bad.length ? ' Couldn\u2019t send to ' + bad.join(', ') + ' (sign in on its tab first).' : '') + (list.length > 1 ? ' Switch tabs to see each answer.' : ''));
}
$('cmdForm').addEventListener('submit', e => {
  e.preventDefault();
  const raw = $('prompt').value.trim(), to = $('target').value; if (!raw || to === 'jarvis') return;      // Jarvis answers in hud.js
  $('prompt').value = '';
  sendAll(to === 'all' ? Object.keys(AGENTS) : [to], raw, $('withCtx').checked ? Jarvis.prompt(raw, App.about(), '', true) : raw);
});

document.querySelector('#lists .tabs').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'clearDone') { S.lists[tab] = S.lists[tab].filter(i => !i.done); save(); render(); return; }
  tab = b.dataset.l; render();
});
$('items').addEventListener('change', e => { const i = S.lists[tab].find(x => x.id === e.target.dataset.id); if (i) { i.done = e.target.checked; save(); render(); } });
$('items').addEventListener('click', e => { const id = e.target.dataset.del; if (id) { S.lists[tab] = S.lists[tab].filter(x => x.id !== id); save(); render(); } });
$('focusList').addEventListener('change', e => { const i = S.lists.daily.find(x => x.id === e.target.dataset.fid); if (i) { i.done = true; save(); render(); } });
$('addItem').addEventListener('submit', e => { e.preventDefault(); const t = $('newItem').value.trim(); if (!t) return; S.lists[tab].push({ id: uid(), t, done: false }); $('newItem').value = ''; save(); render(); $('newItem').focus(); });
$('mailForm').addEventListener('submit', e => { e.preventDefault(); const sub = $('mSub').value.trim(); if (!sub) return; S.emails.push({ id: uid(), from: $('mFrom').value.trim() || 'Unknown', sub, p: $('mPri').value }); $('mSub').value = ''; $('mFrom').value = ''; save(); render(); });
$('mailList').addEventListener('click', e => { const id = e.target.dataset.mdel; if (id) { S.emails = S.emails.filter(m => m.id !== id); save(); render(); } });
$('triage').addEventListener('click', async () => {
  if (!S.emails.length) { $('triageOut').textContent = 'Add a few emails first.'; return; }
  const list = S.emails.map(m => `[${m.p === 'h' ? 'urgent' : m.p === 'm' ? 'soon' : 'later'}] "${m.sub}" from ${m.from}`).join('; ');
  const ok = await sendTo('claude', `Here are my priority emails: ${list}. In 3\u20135 short bullets, tell me which to answer first and give a one-line suggested reply for each.`, ans => { $('triageOut').textContent = ans; });
  $('triageOut').textContent = !ok ? '' : WEB ? 'Copied for Claude. Paste it there to get its advice.' : 'Sent to Claude. Its advice appears here when it finishes.';
});
$('locForm').addEventListener('submit', e => { e.preventDefault(); const v = $('loc').value.trim(); if (v) setCity(v); });
$('wxHere').addEventListener('click', locate);
$('wxRefresh').addEventListener('click', refreshWx);

$('agents').addEventListener('submit', e => {
  e.preventDefault(); const f = e.target.closest('[data-addq]'); if (!f) return;
  const k = f.closest('.agent').dataset.a, box = f.querySelector('input'), t = box.value.trim(); if (!t) return;
  S.agents[k].push({ id: uid(), t, s: 'queued', reply: '' }); box.value = ''; save(); render();
  box.focus();
});
// Sends a task from this device, which makes it this device's work even if it was running elsewhere.
async function runTask(k, t) {
  const { s, away, reply, base } = t;
  t.s = 'working'; t.started = Date.now(); t.reply = ''; delete t.away; delete live[k]; save(); render();
  if (!await sendTo(k, t.p || t.t, saveAnswer(t, k)) && Board.runningHere(t)) {
    // It didn't go out: back to how it was, and then to what the shared board says if that changed meanwhile.
    Object.assign(t, { s, away, reply, base }); delete t.started;
    syncQueues();
  }
  save(); render();
}
const openSite = k => WEB ? window.open(AGENTS[k].url, '_blank', 'noopener') : showPanel(k);
// Gives back why not, if it can't. On a phone you can hand out several tasks in a row; in the desktop app one has to be answered first.
function startNext(k) {
  const t = nextUp(k), busy = !WEB && S.agents[k].find(Board.runningHere), who = AGENTS[k].name;
  if (busy) return `${who} is still working on \u201c${busy.t.slice(0, 80)}\u201d. The next task can start when that is done.`;
  if (!t) return `${who} has no task waiting.`;
  runTask(k, t); return '';
}
$('agents').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const k = b.closest('.agent')?.dataset.a; if (!k) return;
  if (b.hasAttribute('data-startq')) return void startNext(k);
  if (b.hasAttribute('data-autorun')) { S.autoRun = S.autoRun || {}; S.autoRun[k] = !S.autoRun[k]; save(); pods(); return; }
  if (b.hasAttribute('data-open')) return openSite(k);
  const li = e.target.closest('li[data-t]'); if (!li) return;
  const q = S.agents[k]; const n = [...li.parentNode.children].indexOf(li); const t = q[n];
  if (b.hasAttribute('data-run') || b.hasAttribute('data-redo')) return runTask(k, t);
  if (b.hasAttribute('data-save')) {
    let txt = (await cc.readClipboard()).trim();
    if (!txt && WEB) txt = (prompt('Paste ' + AGENTS[k].name + '\u2019s answer here:') || '').trim();
    if (!txt) { msg('Nothing copied yet. Select ' + AGENTS[k].name + '\u2019s answer in the panel and press Ctrl+C (\u2318C on Mac).'); showPanel(k); return; }
    t.reply = txt.slice(0, 20000); t.auto = false; if (t.s !== 'done') return finishTask(k, t); 
  }
  else if (b.hasAttribute('data-tdel')) q.splice(n, 1);
  else if (b.hasAttribute('data-up') && n > 0) [q[n - 1], q[n]] = [q[n], q[n - 1]];
  else if (b.hasAttribute('data-dn') && n < q.length - 1) [q[n + 1], q[n]] = [q[n], q[n + 1]];
  else if (b.hasAttribute('data-done')) return finishTask(k, t);
  else return;
  save(); render();
});

// panel controls
$('ptabs').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) { showPanel(b.dataset.p); msg('Sign in once and the app remembers you. Ctrl+G opens or closes this panel.'); } });
$('opener').addEventListener('click', () => showPanel(S.panel.tab));
$('pClose').addEventListener('click', () => { S.panel.open = false; S.panel.full = false; panel(); save(); });
$('pFull').addEventListener('click', () => { S.panel.full = !S.panel.full; panel(); save(); });
$('pReload').addEventListener('click', () => views[S.panel.tab]?.reload());
$('pBack').addEventListener('click', () => { const w = views[S.panel.tab]; if (w?.canGoBack()) w.goBack(); });
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'g') { e.preventDefault(); S.panel.open ? $('pClose').click() : showPanel('grok'); } });



/* ---------- how far each assistant is ----------
   The ring shows the current task and the line under it the whole queue. It counts the seconds, so it is redrawn every second. */
// How long earlier answers took. 0 means there are none yet, and then no time is shown at all.
const avgMs = k => { const a = (S.stats?.[k] || []).filter(x => x > 2000 && x < 15 * 60e3); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0; };
const fmt = ms => ms < 57e3 ? Math.max(5, Math.round(ms / 5e3) * 5) + ' sec' : ms < 90 * 60e3 ? Math.round(ms / 60e3) + ' min' : ms < 36 * 3600e3 ? Math.round(ms / 3600e3) + ' hr' : Math.round(ms / 86400e3) + ' days';

function pods() {
  for (const k of Object.keys(AGENTS)) {
    const pod = document.querySelector(`.pod[data-a="${k}"]`);
    const q = S.agents[k], cur = q.find(Board.runningHere), away = q.filter(elsewhere), waiting = q.filter(t => t.s === 'queued').length, done = q.filter(t => t.s === 'done').length;
    const avg = avgMs(k), auto = !!S.autoRun?.[k];
    // pct null: working, but there is nothing honest to put a number on. Then the ring turns and shows `big`.
    let pct = 0, big = '', state = 'idle', label = 'Idle', t = null, task = 'Nothing to do. Add a priority below.', eta = [];
    const more = [away.length && `${away.length} running in ${away.length === 1 ? 'another session' : 'other sessions'}`, waiting && `${waiting} waiting`];
    if (cur) {
      const el = Date.now() - (cur.started || Date.now()), left = avg - el;
      pct = avg ? Math.min(95, Math.round(el / avg * 100)) : null;
      if (live[k]) pct = Math.max(pct, Math.min(97, Math.round(55 + 42 * (1 - Math.exp(-live[k] / 900)))));   // climbs as the answer gets longer
      state = 'working'; label = live[k] ? 'Writing' : 'Thinking'; big = el < 60e3 ? Math.round(el / 1e3) + ' sec' : fmt(el); t = cur;
      eta = [avg && (left > 0 ? `about ${fmt(left)} left` : 'taking longer than usual'), ...more];
      if (waiting && !WEB) eta.push(!auto ? 'turn on Auto to keep going' : avg && `whole queue about ${fmt(Math.max(0, left) + waiting * avg)}`);
    } else if (justDone[k] && Date.now() - justDone[k].at < 6000) {
      pct = 100; state = 'done'; label = 'Done'; t = justDone[k].t; eta = [t.reply && 'answer saved to its card'];
    } else if (away.length) {      // no timer: this device can't see how that session is doing, but the project's own progress is real
      const p = projectOf(away[0]); pct = p ? Board.progress(p).pct : null;
      state = 'working'; label = pct === null ? 'elsewhere' : 'of project'; big = 'Busy'; t = away[0]; eta = more;
    } else if (waiting) {
      label = 'Waiting'; t = nextUp(k); eta = [`${waiting} task${waiting === 1 ? '' : 's'} waiting`, avg && `about ${fmt(waiting * avg)} of work`];
    } else if (q.length) { pct = 100; label = 'All done'; task = 'Queue finished.'; }
    else if (!S.board.shared && !boardProblem) task = 'Loading the shared tasks\u2026';
    const proj = q.length ? Math.round((done + (cur && pct ? pct / 100 : 0)) / q.length * 100) : 0;
    if (q.length) eta.unshift(`Queue ${done}/${q.length} done`);
    pod.className = 'agent pod ' + state + (pct === null ? ' unsure' : '');
    pod.querySelector('.rfg').style.strokeDashoffset = pct === null ? 75 : 100 - pct;
    pod.querySelector('.rtxt b').textContent = pct === null ? big : pct + '%';
    pod.querySelector('.rtxt span').textContent = label;
    pod.querySelector('.ptask').textContent = t ? t.t : task;
    pod.querySelector('.pfrom').textContent = t && projectOf(t)?.name || '';
    pod.querySelector('.pbar i').style.width = proj + '%';
    eta = eta.filter(Boolean); pod.querySelector('.peta').innerHTML = eta.map((x, i) => `<span>${x}${i < eta.length - 1 ? ' \u00b7' : ''}</span>`).join(' ');      // numbers and our own words only; lines break between parts, not inside them
    const ab = pod.querySelector('[data-autorun]'); ab.setAttribute('aria-pressed', auto); ab.textContent = 'Auto: ' + (auto ? 'on' : 'off');
    pod.querySelector('[data-startq]').disabled = !WEB && !!cur || !waiting;
  }
}
setInterval(() => { if (!document.hidden) pods(); }, 1000);
$('startAll').addEventListener('click', () => {
  S.autoRun = { grok: true, gpt: true, claude: true }; save();
  Object.keys(AGENTS).forEach(startNext);
  pods();
});

/* ---------- repeating checklists ----------
   Daily items uncheck each new day, weekly on Monday, monthly on the 1st. */
function periodKeys(d = new Date()) {
  const ymd = x => `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`;
  const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return { daily: ymd(d), weekly: ymd(mon), monthly: `${d.getFullYear()}-${d.getMonth() + 1}` };
}
function autoReset() {
  const now = periodKeys(); S.resetAt = S.resetAt || {};
  let changed = false;
  for (const l of ['daily', 'weekly', 'monthly']) {
    if (S.resetAt[l] && S.resetAt[l] !== now[l]) { S.lists[l].forEach(i => i.done = false); changed = true; }
    if (S.resetAt[l] !== now[l]) { S.resetAt[l] = now[l]; changed = true; }
  }
  if (changed) { save(); render(); }
}

/* ---------- for hud.js ----------
   The three screens, Jarvis and the robots all work with what is in here. */
const App = window.App = {
  WEB, AGENTS, esc, toast, save, render, reply, sendAll, startNext, openSite,
  get state() { return S; },
  world, about: forJarvis,                          // what is going on; hud.js adds to "about"
  on: f => told.push(f),                            // f runs after every change
  onThinking: f => { thinking = f; },
  refresh: () => { refreshWx(); return syncBoard(); },
  project: projGet,
  // Lists the current projects, all of them or the completed ones, without filters. Without one of those words nothing changes.
  get listed() { return projList; },
  list(which) { if (!Object.hasOwn(Board.VIEWS, which)) return; projList = which; S.projView = {}; save(); renderProjects(); },
  // Shows a project's card, also when it isn't in the list on screen. Returns the card, or nothing if the project is gone.
  card(id) {
    if (!projGet(id)) return;
    projShow(id);
    const card = (projForms.get(id)?.card) || projCards.get(id);
    card?.classList.remove('flash'); requestAnimationFrame(() => card?.classList.add('flash'));
    return card;
  },
  send: (to, text) => sendAll(to === 'all' ? Object.keys(AGENTS) : [to], text, text),
  queue(to, t) { S.agents[to].push({ id: uid(), t, s: 'queued', reply: '' }); save(); render(); },
  add(list, t) { S.lists[list].push({ id: uid(), t, done: false }); tab = list; save(); render(); },
  tick(list, id) { const i = S.lists[list].find(x => x.id === id); if (i) { i.done = true; save(); render(); } },
};
App.ready = new Promise(r => { App.begin = r; });      // resolves once what was saved on this device is loaded

/* ---------- boot ---------- */
(async () => {
  if (!cc) { $('sync').textContent = 'Open this with the Start file, not directly in a browser.'; render(); return; }
  await restore();
  ready = true; $('sync').textContent = WEB ? 'Saved on this phone' : 'Saved on this computer';
  if (WEB) {
    document.body.classList.add('web');
    $('aiNote').textContent = 'Copy & open a task, then paste the answer back here';
  }
  autoReset(); setInterval(autoReset, 60e3);
  render(); panel();
  App.begin();
  syncBoard();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - checkedAt > 2 * 60e3) syncBoard(); });
  addEventListener('online', () => syncBoard());
  setInterval(() => { if (!document.hidden) syncBoard(); }, 10 * 60e3);
  if (S.useGPS !== false) locate(); else refreshWx();
  setInterval(refreshWx, 30 * 60e3);
})();
}
