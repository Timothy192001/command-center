// Command Center dashboard (desktop app).
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const cc = window.cc;
const WEB = !!cc?.web;   // phone / browser version (no side panel; prompts open the assistant's own app)

// The page never waits for its web fonts: on a connection that doesn't answer it would stay blank.
{ const f = $('fonts'), use = () => { f.media = 'all'; }; if (f.sheet) use(); else f.addEventListener('load', use); }

// name: the app itself, used on buttons that open it. title: what Timothy calls it.
const AGENTS = {
  grok:   { name: 'Grok',    title: 'Grok / Jarvis',   url: 'https://grok.com/',     color: '#ff7a5c' },
  gpt:    { name: 'ChatGPT', title: 'ChatGPT / Astro', url: 'https://chatgpt.com/',  color: '#5dffb0' },
  claude: { name: 'Claude',  title: 'Claude Max',      url: 'https://claude.ai/new', color: '#ffc46b' },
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
  panel: { open: true, tab: 'grok', full: false },
  board: { shared: null, from: '', at: 0, mine: Board.blank(), seen: {} },
});
let S = SAMPLE(), tab = 'daily', ready = false;
// Earlier versions started each queue with a made-up task and saved it. One that was never used can go.
const EXAMPLES = ['What are people saying about the latest tech news?', 'Brainstorm 5 weekend project ideas', 'Draft a weekly meal plan with a shopping list'];
const unusedExample = t => EXAMPLES.includes(t.t) && t.s === 'queued' && !t.reply && !t.sid;

/* ---------- storage (saved in the app's folder on this computer) ---------- */
let saveT;
function save() { S.sample = false; clearTimeout(saveT); saveT = setTimeout(saveNow, 400); }
async function saveNow() {
  clearTimeout(saveT); saveT = null;
  if (!ready) return;
  try { await cc.save(S); $('sync').textContent = WEB ? 'Saved on this phone' : 'Saved on this computer'; }
  catch (e) { $('sync').textContent = 'Couldn\u2019t save just now'; }
}
// A phone can close an app that isn't in front at any moment, and a new version reloads the page.
addEventListener('pagehide', () => { if (saveT) saveNow(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && saveT) saveNow(); });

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
  if (changed) render(); else renderProjects();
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
    renderProjects();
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
const projCards = new Map();   // project id -> its card ('' -> the text shown when there are none)
const projForms = new Map();   // project id ('' -> a new project) -> the form open on it
const projOpen = new Set();    // cards with their details open
let projNext = null;           // what the button in the panel's message does

const projGet = id => Board.view(S.board.shared, S.board.mine).find(p => p.id === id);
const projSet = mine => { S.board.mine = mine; save(); render(); };
const projView = () => { const { st, ow } = S.projView || {}; return { st: Board.STATUSES.includes(st) ? st : 'All', ow: Object.keys(Board.OWNERS).includes(ow) ? ow : 'All' }; };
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
  const name = esc(p.name), day = Board.day(p.updated);
  const color = p.status === 'Blocked' ? '--hot' : p.status === 'Automated' ? '--ok' : Board.matches(p, 'In Progress', 'All') ? '--cy' : '--dim';
  const how = pct === null ? 'Progress not set' : of ? `${pct}% \u00b7 ${done} of ${of} step${of === 1 ? '' : 's'}` : pct ? pct + '%' : 'Not started';
  return `<li class="proj" data-pid="${esc(p.id)}" style="--c:var(${color})">
    <div class="ptop"><h3>${name}</h3><button type="button" class="quiet" data-pedit aria-label="Edit ${name}">Edit</button></div>
    <div class="pwho"><span class="pstat">${esc(p.status)}</span><span>${esc(p.owners.join(', '))}</span>${link ? `<a class="prepo" href="${esc(link)}" target="_blank" rel="noopener" aria-label="${name} on ${esc(site)}">${site === 'github.com' ? 'GitHub' : esc(site)}</a>` : ''}</div>
    <div class="ptext">
      <div class="pline"><b>Next</b>${p.next ? `<span class="pnext">${esc(p.next)}</span>` : '<span class="pnext none">No next step set</span><button type="button" class="quiet" data-pnew>Add one</button>'}</div>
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

function renderProjects() {
  const { shared, mine } = S.board, all = Board.view(shared, mine), { st, ow } = projView(), grid = $('projGrid');
  const waiting = !shared && (syncing || !checkedAt);
  if (!shared) syncing?.then(renderProjects);      // only then is it certain that no copy could be loaded
  const n = shared && Board.pending(shared, mine, queuesHere()), M = $('projMeta'), meta = shared ? projMeta(n) : waiting ? 'Checking GitHub\u2026' : 'No copy of the board to show';
  if (M.projText !== meta) M.innerHTML = M.projText = meta;      // screen readers read this out when it is set
  M.className = 'note ' + (waiting ? '' : !shared || boardProblem ? 'warn' : S.board.from === 'GitHub' ? 'ok' : '');
  $('projFilt').hidden = $('projAdd').disabled = $('projExport').disabled = !shared;
  $('projExport').classList.toggle('due', n > 0);
  for (const b of $('projFilt').querySelectorAll('button')) {
    const s = b.dataset.st || st, o = b.dataset.ow || ow;
    b.setAttribute('aria-pressed', s === st && o === ow); b.querySelector('b').textContent = all.filter(p => Board.matches(p, s, o)).length;
  }

  for (const d of grid.querySelectorAll('.pmore')) projOpen[d.open ? 'add' : 'delete'](d.closest('.proj').dataset.pid);
  // An open form stays on screen whatever the filter says, even if its project has left the board.
  const cards = projForms.has('') ? [projForms.get('').card] : [];
  for (const p of all) if (projForms.has(p.id)) cards.push(projForms.get(p.id).card); else if (Board.matches(p, st, ow)) cards.push(projDraw(p.id, projCard(p)));
  for (const { card } of projForms.values()) if (!cards.includes(card)) cards.splice(Math.max(0, [...grid.children].indexOf(card)), 0, card);
  if (!cards.length) cards.push(projDraw('', `<li class="pempty">${waiting ? '<p>Loading your projects\u2026</p>'
    : !shared ? '<p>Your projects couldn\u2019t be loaded. Check your internet, then try again.</p><button type="button" data-pretry>Try again</button>'
    : st === 'All' && ow === 'All' ? '<p>No projects yet. Press Add project to start one.</p>'
    : `<p>No ${st === 'All' ? '' : st + ' '}projects${ow === 'All' ? ' right now' : ' for ' + ow}.</p><button type="button" data-pall>Show all projects</button>`}</li>`));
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
  projSay(html, label, () => { projSet(Board.settle(S.board.shared, was)); projFocus(id); });
  $('projNote').querySelector('button').focus();      // also scrolls to it: without its long form the panel can end above the screen
}
function projRemove(p) {
  const shared = S.board.shared.projects.some(x => x.id === p.id);
  projDrop(p.id, Board.remove(S.board.shared, S.board.mine, p.id), `Removed ${esc(p.name)} from ${projHere}.` + (shared ? ' Export to remove it for everyone.' : ''));
}

$('projects').addEventListener('click', e => {
  const b = e.target.closest('button'), d = b?.dataset; if (!b) return;
  const id = b.closest('.proj')?.dataset.pid, { shared, mine } = S.board;
  if (d.st || d.ow || 'pall' in d) { S.projView = 'pall' in d ? { st: 'All', ow: 'All' } : { ...projView(), ...d }; save(); renderProjects(); }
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
  projSay(); projSet(Board.edit(S.board.shared, S.board.mine, p.id, { steps: p.steps.map((s, i) => i === +n ? { ...s, done: e.target.checked } : s) }));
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
  else B.mine = Board.edit(F.shared.projects.some(p => p.id === old) ? F.shared : B.shared, B.mine, old, patch);
  const id = old && !gone ? old : B.mine.added.at(-1).id;
  projForms.delete(old); projSay(); save(); render(); projFocus(id);
  const p = projGet(id), name = esc(p.name), { st, ow } = projView();
  projCards.get(id)?.classList.add('flash');
  if (!Board.matches(p, st, ow)) projSay(`Saved. The filter is hiding ${name}.`, 'Show all projects', () => { S.projView = { st: 'All', ow: 'All' }; save(); renderProjects(); projFocus(id); });
  else if (gone) projSay(`${name} was taken off the shared board while you were editing it. It is back on ${projHere} with your changes.`);
});
$('projReload').addEventListener('click', async () => {
  const b = $('projReload'), focused = document.activeElement === b, was = JSON.stringify(S.board.shared);
  projSay(); b.disabled = true; b.textContent = 'Checking GitHub\u2026';
  const check = syncBoard(); renderProjects();
  const ok = await check, B = S.board;
  b.disabled = false; b.textContent = 'Reload from GitHub'; if (focused && document.activeElement === document.body) b.focus({ preventScroll: true });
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
  const all = [...S.lists.daily, ...S.lists.weekly, ...S.lists.monthly].filter(i => !i.done).length;
  const urgent = S.emails.filter(m => m.p === 'h').length;
  const ai = Object.values(S.agents).flat(), going = ai.filter(t => t.s === 'working').length, waiting = ai.filter(t => t.s === 'queued').length;
  $('sDay').textContent = pct(S.lists.daily) + '%'; $('sMail').textContent = urgent; $('sAi').textContent = going;
  $('hudTasks').textContent = all + ' tasks open';
  $('brief').textContent = `${open.length} left on today\u2019s list, ${urgent} urgent email${urgent===1?'':'s'}, ${going ? `${going} AI task${going===1?'':'s'} in progress and ${waiting} waiting` : `${waiting} AI task${waiting===1?'':'s'} waiting`}.` + (S.sample ? ' Starter tasks shown. Edit or delete them.' : '');
  renderWx();
}

/* ---------- assistants' queues ----------
   Tasks come from projects.json or are typed here. One that is being worked on in another session
   (t.away, see board.js) is never started from here by itself, and it doesn't keep that assistant
   busy on this device. */
const nextUp = k => S.agents[k].find(t => t.s === 'queued');
const busyHere = k => S.agents[k].some(Board.runningHere);
const elsewhere = t => t.s === 'working' && !!t.away;
// The project a task belongs to, as the Projects panel shows it.
const projectOf = t => t.pid && [...Board.view(S.board.shared, S.board.mine), ...(S.board.shared?.projects || [])].find(p => p.id === t.pid);

// The cards are built once and only their contents change after that, so a refresh never touches a box you are typing in.
$('agents').innerHTML = Object.entries(AGENTS).map(([k, a]) => `<div class="agent" data-a="${k}">
  <header><h3>${a.title} <span class="st live">${WEB ? 'App' : 'Panel'}</span></h3><span class="now" data-count></span></header>
  <div class="bar"><i style="width:0"></i></div>
  <div class="now" data-now></div>
  <ol class="q"></ol>
  <div class="add"><button type="button" data-next style="flex:1">${WEB ? 'Copy & open next' : 'Send next in queue'}</button></div>
  <form class="add" data-addq><input placeholder="Add a priority for ${a.name}" aria-label="New priority for ${a.name}" autocomplete="off"><button type="submit">Add</button></form>
</div>`).join('');
const drawn = {};
function renderAgents() {
  for (const k of Object.keys(AGENTS)) {
    const card = document.querySelector(`.agent[data-a="${k}"]`), list = card.querySelector('.q');
    const q = S.agents[k], done = q.filter(t => t.s === 'done').length, cur = q.find(Board.runningHere), next = nextUp(k);
    card.querySelector('[data-count]').textContent = `${done}/${q.length} done`;
    card.querySelector('.bar i').style.width = (q.length ? Math.round(done / q.length * 100) : 0) + '%';
    card.querySelector('[data-now]').innerHTML = `${cur ? 'Working on' : 'Up next'}: <b>${cur || next ? esc((cur || next).t) : 'Nothing queued'}</b>`;
    card.querySelector('[data-next]').disabled = !next;
    const html = q.map((t, n) => taskHTML(k, t, n)).join('');
    if (html === drawn[k]) continue;
    const open = [...list.querySelectorAll('details[open]')].map(d => d.closest('li').dataset.t);
    list.innerHTML = drawn[k] = html;
    for (const li of list.children) if (open.includes(li.dataset.t)) li.querySelector('details')?.setAttribute('open', '');      // a prompt you are reading stays open
  }
  office();
}
function taskHTML(k, t, n) {
  const send = (WEB ? 'Copy & open ' : 'Send to ') + AGENTS[k].name, paste = `<button type="button" data-save>${WEB ? 'Paste answer' : 'Save copied answer'}</button>`;
  const done = '<button type="button" data-done>Mark done</button>', project = projectOf(t);
  return `<li class="${t.s}" data-t="${esc(t.id)}">
    <div class="top"><span class="num">${n + 1}</span><span>${esc(t.t)}</span><em class="tag ${t.s}">${t.s === 'working' ? 'In progress' : t.s === 'done' ? 'Done' : 'Queued'}</em></div>
    ${project ? `<p class="from">${esc(project.name)}</p>` : ''}${elsewhere(t) ? '<p class="from away">Running in another session</p>' : ''}
    ${t.p && t.p !== t.t ? `<details><summary>Read the full prompt</summary><p>${esc(t.p)}</p></details>` : ''}
    <div class="acts">
      ${t.s === 'queued' ? `<button type="button" data-run>${send}</button>` : elsewhere(t) ? done : t.s === 'working' ? paste + done : '<button type="button" data-redo>Ask again</button>' + paste}
      <span><button type="button" data-up aria-label="Move up">\u2191</button><button type="button" data-dn aria-label="Move down">\u2193</button><button type="button" data-tdel aria-label="Delete">\u00d7</button></span>
      ${elsewhere(t) ? `<button type="button" data-run>${send} anyway</button>` : ''}
    </div>${t.reply ? `<pre>${esc(t.reply)}</pre>` : ''}${t.reply && t.auto && !WEB ? '<p class="note" style="margin:4px 0 0">Saved automatically. If it looks off, copy the answer and press Save copied answer.</p>' : ''}</li>`;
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
const msg = t => {
  if (!WEB) { $('pmsg').textContent = t; return; }
  const el = $('toast'); el.textContent = t; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 6000);
};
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
  core.think(true);
  try {
    const w = await ready_(k);
    let before = { lines: [], n: 0 };
    try { before = await w.executeJavaScript(SNAP); } catch (e) {}
    const r = await cc.sendToPanel(w.getWebContentsId(), text, true);
    msg(r.ok ? 'Sent to ' + AGENTS[k].name + '. Waiting for the answer\u2026' : r.reason);
    if (r.ok && onAnswer) watchAnswer(k, w, text, before, onAnswer);
    return r.ok;
  } catch (e) { msg('Couldn\u2019t reach ' + AGENTS[k].name + '. Try again.'); return false; }
  finally { setTimeout(() => core.think(false), 2500); }
}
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

function renderWx() {
  const w = S.weather;
  if (!w) { $('wxIcon').innerHTML = ICONS.partly; return; }
  const [cond, ic] = WMO(w.code);
  $('wxIcon').innerHTML = ICONS[ic];
  $('wxTemp').textContent = Math.round(w.temp) + '\u00b0';
  $('wxCond').textContent = cond + ' \u00b7 ' + w.place;
  $('wxMeta').textContent = `Feels ${Math.round(w.feels)}\u00b0 \u00b7 H ${Math.round(w.days[0].hi)}\u00b0 L ${Math.round(w.days[0].lo)}\u00b0 \u00b7 Wind ${COMPASS(w.windDir)} ${Math.round(w.wind)} mph \u00b7 Humidity ${w.hum}%`;
  $('wxDays').innerHTML = w.days.slice(0, 5).map((d, i) => `<div>${i ? new Date(d.date + 'T12:00').toLocaleDateString([], {weekday:'short'}) : 'Today'}<svg viewBox="0 0 64 64" width="32" height="32">${ICONS[WMO(d.code)[1]]}</svg><b>${Math.round(d.hi)}\u00b0</b><span style="color:var(--dim)">${Math.round(d.lo)}\u00b0</span></div>`).join('');
  $('wxNote').textContent = (w.how || 'Set city') + ' \u00b7 updated ' + new Date(w.at).toLocaleTimeString([], {hour:'numeric', minute:'2-digit'}) + ' \u00b7 Open-Meteo';
  $('hudLoc').textContent = w.place.toUpperCase();
}
async function fetchWx(place, how) {
  const j = await cc.getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m&daily=weather_code,temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto&forecast_days=6`);
  const c = j.current, d = j.daily;
  S.weather = { place: place.name, how, at: Date.now(), temp: c.temperature_2m, feels: c.apparent_temperature, hum: c.relative_humidity_2m, code: c.weather_code, wind: c.wind_speed_10m, windDir: c.wind_direction_10m,
    days: d.time.map((t, i) => ({ date: t, hi: d.temperature_2m_max[i], lo: d.temperature_2m_min[i], code: d.weather_code[i] })) };
  save(); renderWx();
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
  else { $('wxNote').textContent = 'Couldn\u2019t find your location. Type your city below.'; $('wxCond').textContent = 'Location needed'; $('hudLoc').textContent = 'NO LOCATION'; return; }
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

/* ---------- context for prompts ---------- */
const context = () => `(My dashboard \u2014 open daily tasks: ${S.lists.daily.filter(i=>!i.done).map(i=>i.t).join('; ')||'none'}. Weekly: ${S.lists.weekly.filter(i=>!i.done).map(i=>i.t).join('; ')||'none'}. Monthly: ${S.lists.monthly.filter(i=>!i.done).map(i=>i.t).join('; ')||'none'}. Priority emails: ${S.emails.map(m=>`[${m.p==='h'?'urgent':m.p==='m'?'soon':'later'}] ${m.sub} from ${m.from}`).join('; ')||'none'}. Weather: ${S.weather?WMO(S.weather.code)[0]+' '+Math.round(S.weather.temp)+'F in '+S.weather.place:'unknown'}. Today is ${new Date().toDateString()}.) `;

/* ---------- events ---------- */
$('cmdForm').addEventListener('submit', async e => {
  e.preventDefault();
  const raw = $('prompt').value.trim(); if (!raw) return;
  const text = $('withCtx').checked ? context() + raw : raw;
  const tgt = $('target').value;
  const list = tgt === 'all' ? Object.keys(AGENTS) : [tgt];
  if (WEB) {
    $('prompt').value = '';
    list.forEach(k => S.agents[k].push({ id: uid(), t: raw, s: 'working', reply: '', started: Date.now() }));
    save(); render();
    sendTo(list[0], text);
    $('reply').textContent = list.length > 1 ? 'Prompt copied and ' + AGENTS[list[0]].name + ' opened. To ask the others, paste the same prompt into ChatGPT and Claude, then save each answer on its card.' : 'Prompt copied and ' + AGENTS[list[0]].name + ' opened. Paste it there, then copy the answer and press Paste answer on its card below.';
    return;
  }
  $('prompt').value = '';
  $('reply').textContent = 'Sending to ' + list.map(k => AGENTS[k].name).join(', ') + '\u2026';
  const results = [];
  for (const k of list) {
    const t = { id: uid(), t: raw, s: 'working', reply: '', started: Date.now() };
    S.agents[k].push(t); save(); render();
    results.push([k, await sendTo(k, text, ans => { saveAnswer(t, k)(ans); if (list.length === 1) $('reply').textContent = ans; })]);
    if (!results.at(-1)[1]) t.s = 'queued';
  }
  save(); render();
  const ok = results.filter(r => r[1]).map(r => AGENTS[r[0]].name), bad = results.filter(r => !r[1]).map(r => AGENTS[r[0]].name);
  $('reply').textContent = (ok.length ? 'Sent to ' + ok.join(', ') + ' \u2014 the answer is in the panel on the right.' : '') + (bad.length ? ' Couldn\u2019t send to ' + bad.join(', ') + ' (sign in on its tab first).' : '') + (list.length > 1 ? ' Switch tabs to see each answer.' : '');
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
  $('triageOut').textContent = ok ? 'Sent to Claude \u2014 its advice will appear here when it finishes.' : '';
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
function startNext(k) { const t = nextUp(k); if (t && !busyHere(k)) runTask(k, t); }
$('agents').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const k = b.closest('.agent')?.dataset.a; if (!k) return;
  if (b.hasAttribute('data-next')) { const t = nextUp(k); if (t) runTask(k, t); return; }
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



/* ---------- agent office ---------- */
// One robot per assistant at its desk. The ring shows the current task; the bar shows the whole queue.
const SCENE = `<svg class="scene" viewBox="0 0 240 150" aria-hidden="true">
  <ellipse cx="120" cy="140" rx="105" ry="9" fill="var(--c)" opacity=".12"/>
  <rect x="34" y="72" width="26" height="52" rx="6" fill="#0b1f2a" stroke="var(--c)" stroke-opacity=".35"/>
  <g class="bot">
    <rect x="52" y="82" width="38" height="34" rx="10" fill="#10303e" stroke="var(--c)" stroke-width="1.5"/>
    <rect x="62" y="92" width="18" height="6" rx="3" fill="var(--c)" opacity=".5"/>
    <g class="head">
      <line class="ant" x1="71" y1="40" x2="71" y2="30" stroke="var(--c)" stroke-width="2"/><circle class="ant" cx="71" cy="28" r="3.5" fill="var(--c)"/>
      <rect x="50" y="40" width="44" height="36" rx="12" fill="#123848" stroke="var(--c)" stroke-width="1.5"/>
      <rect x="58" y="50" width="30" height="16" rx="7" fill="#04121a"/>
      <circle class="eye" cx="70" cy="58" r="3.2" fill="var(--c)"/><circle class="eye" cx="82" cy="58" r="3.2" fill="var(--c)"/>
    </g>
    <path class="armL" d="M86 92 q14 6 22 16" stroke="var(--c)" stroke-width="4" stroke-linecap="round" fill="none" opacity=".7"/>
    <path class="armR" d="M88 96 q16 6 28 14" stroke="var(--c)" stroke-width="4" stroke-linecap="round" fill="none"/>
  </g>
  <rect x="30" y="116" width="184" height="7" rx="3" fill="#0f2c3a" stroke="var(--c)" stroke-opacity=".6"/>
  <rect x="40" y="123" width="5" height="18" fill="#0f2c3a"/><rect x="200" y="123" width="5" height="18" fill="#0f2c3a"/>
  <rect x="104" y="110" width="36" height="5" rx="2" fill="var(--c)" opacity=".45"/>
  <rect x="166" y="98" width="6" height="18" fill="#0f2c3a"/>
  <g class="screen"><rect x="132" y="50" width="74" height="50" rx="5" fill="#04121a" stroke="var(--c)" stroke-width="1.5"/>
    <clipPath id="clipS"><rect x="136" y="54" width="66" height="42"/></clipPath>
    <g clip-path="url(#clipS)"><g class="code">
      <rect x="140" y="58" width="40" height="3"/><rect x="146" y="66" width="48" height="3"/><rect x="146" y="74" width="30" height="3"/><rect x="140" y="82" width="44" height="3"/><rect x="146" y="90" width="36" height="3"/><rect x="140" y="98" width="46" height="3"/><rect x="146" y="106" width="28" height="3"/>
    </g></g></g>
  <text class="zz" x="96" y="38" fill="var(--c)" font-size="14" font-family="Chakra Petch,sans-serif">z z</text>
  <g class="yay" fill="var(--c)"><circle cx="112" cy="40" r="3"/><circle cx="40" cy="36" r="2.5"/><circle cx="104" cy="22" r="2"/><circle cx="30" cy="58" r="2"/></g>
</svg>`;

// How long earlier answers took. 0 means there are none yet, and then no time is shown at all.
const avgMs = k => { const a = (S.stats?.[k] || []).filter(x => x > 2000 && x < 15 * 60e3); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0; };
const fmt = ms => ms < 57e3 ? Math.max(5, Math.round(ms / 5e3) * 5) + ' sec' : ms < 90 * 60e3 ? Math.round(ms / 60e3) + ' min' : ms < 36 * 3600e3 ? Math.round(ms / 3600e3) + ' hr' : Math.round(ms / 86400e3) + ' days';

function buildOffice() {
  $('pods').innerHTML = Object.entries(AGENTS).map(([k, a]) => `
    <div class="pod idle" data-a="${k}" style="--c:${a.color}" role="button" tabindex="0" aria-label="Open ${a.name}">
      <div class="ringwrap"><svg viewBox="0 0 120 120"><circle class="rbg" cx="60" cy="60" r="50"/><circle class="rfg" cx="60" cy="60" r="50" pathLength="100"/></svg>
        <div class="rtxt"><b>0%</b><span>Idle</span></div></div>
      ${SCENE.replace('clipS', 'clip' + k).replace('url(#clipS)', 'url(#clip' + k + ')')}
      <h3>${a.title}</h3>
      <p class="pfrom"></p>
      <p class="ptask"></p>
      <div class="pbar"><i style="width:0"></i></div>
      <p class="peta"></p>
      <div class="pbtns"><button type="button" data-autorun aria-pressed="false">Auto: off</button><button type="button" data-startq>Start</button></div>
    </div>`).join('');
}
function office() {
  let working = 0, sumP = 0, n = 0;
  for (const k of Object.keys(AGENTS)) {
    const pod = document.querySelector(`.pod[data-a="${k}"]`); if (!pod) continue;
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
    if (cur || away.length) working++;
    const proj = q.length ? Math.round((done + (cur && pct ? pct / 100 : 0)) / q.length * 100) : 0;
    if (q.length) { sumP += proj; n++; eta.unshift(`Queue ${done}/${q.length} done (${proj}%)`); }
    pod.className = 'pod ' + state + (pct === null ? ' unsure' : '');
    pod.querySelector('.rfg').style.strokeDashoffset = pct === null ? 75 : 100 - pct;
    pod.querySelector('.rtxt b').textContent = pct === null ? big : pct + '%';
    pod.querySelector('.rtxt span').textContent = label;
    pod.querySelector('.ptask').textContent = t ? t.t : task;
    pod.querySelector('.pfrom').textContent = t && projectOf(t)?.name || '';
    pod.querySelector('.pbar i').style.width = proj + '%';
    eta = eta.filter(Boolean); pod.querySelector('.peta').innerHTML = eta.map((x, i) => `<span>${x}${i < eta.length - 1 ? ' \u00b7' : ''}</span>`).join(' ');      // numbers and our own words only; lines break between parts, not inside them
    const ab = pod.querySelector('[data-autorun]'); ab.setAttribute('aria-pressed', auto); ab.textContent = 'Auto: ' + (auto ? 'on' : 'off');
    pod.querySelector('[data-startq]').disabled = !!cur || !waiting;
  }
  $('teamLine').textContent = `${working} working \u00b7 team ${n ? Math.round(sumP / n) : 0}% through their queues`;
}
buildOffice();
setInterval(office, 1000);
$('pods').addEventListener('click', e => {
  const pod = e.target.closest('.pod'); if (!pod) return; const k = pod.dataset.a;
  if (e.target.closest('[data-autorun]')) { S.autoRun = S.autoRun || {}; S.autoRun[k] = !S.autoRun[k]; save(); office(); return; }
  if (e.target.closest('[data-startq]')) return startNext(k);
  showPanel(k);
});
$('pods').addEventListener('keydown', e => { const pod = e.target.closest('.pod'); if (pod && e.target === pod && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); showPanel(pod.dataset.a); } });
$('startAll').addEventListener('click', () => {
  S.autoRun = { grok: true, gpt: true, claude: true }; save();
  Object.keys(AGENTS).forEach(startNext);
  office();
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

/* ---------- spoken briefing ---------- */
function pickVoice() {
  const v = speechSynthesis.getVoices().filter(x => /^en/i.test(x.lang));
  return v.find(x => /Daniel|George|Ryan|Arthur|Oliver/.test(x.name)) || v.find(x => /en-GB/i.test(x.lang)) || v.find(x => x.default) || v[0];
}
function briefing() {
  const h = new Date().getHours();
  const parts = [(h < 5 ? 'Working late, I see.' : h < 12 ? 'Good morning.' : h < 17 ? 'Good afternoon.' : 'Good evening.') + ' It is ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.'];
  const w = S.weather;
  if (w) parts.push(`It's ${Math.round(w.temp)} degrees and ${WMO(w.code)[0].toLowerCase()} in ${w.place.split(',')[0]}, with a high of ${Math.round(w.days[0].hi)} and a low of ${Math.round(w.days[0].lo)}.`);
  const open = S.lists.daily.filter(i => !i.done);
  parts.push(open.length ? `You have ${open.length} item${open.length === 1 ? '' : 's'} left today. First up: ${open[0].t}.` : 'Your daily checklist is complete. Nicely done.');
  const urgent = S.emails.filter(m => m.p === 'h');
  if (urgent.length) parts.push(`${urgent.length} urgent email${urgent.length === 1 ? '' : 's'}, including ${urgent[0].sub} from ${urgent[0].from}.`);
  const busy = Object.entries(AGENTS).map(([k, a]) => {
    const going = S.agents[k].filter(t => t.s === 'working').length, waiting = S.agents[k].filter(t => t.s === 'queued').length;
    return (going || waiting) && a.title.split(' / ').pop() + ' has ' + [going && going + ' in progress', waiting && waiting + ' waiting'].filter(Boolean).join(' and ');
  }).filter(Boolean);
  if (busy.length) parts.push('In the AI queues: ' + busy.join(', ') + '.');
  return parts.join(' ');
}
function speak() {
  if (!('speechSynthesis' in window)) { $('brief').textContent = briefing(); return; }
  if (speechSynthesis.speaking) { speechSynthesis.cancel(); return; }
  const u = new SpeechSynthesisUtterance(briefing());
  const v = pickVoice(); if (v) u.voice = v;
  u.rate = 1.02; u.pitch = .9;
  u.onstart = () => { core.think(true); $('briefBtn').textContent = 'Stop'; };
  u.onend = u.onerror = () => { core.think(false); $('briefBtn').textContent = 'Brief me'; };
  speechSynthesis.speak(u);
}
$('briefBtn').addEventListener('click', speak);

/* ---------- clock ---------- */
function tick() {
  const d = new Date();
  $('clock').textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  $('date').textContent = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  const h = d.getHours(); $('greet').textContent = h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
tick(); setInterval(tick, 15000);

/* ---------- floating pixel dust ---------- */
const dc = $('dust'), dx = dc.getContext('2d'); let P = [];
function sizeDust() { dc.width = innerWidth * devicePixelRatio; dc.height = innerHeight * devicePixelRatio; P = Array.from({ length: Math.min(160, innerWidth / 7) }, () => ({ x: Math.random() * dc.width, y: Math.random() * dc.height, s: (Math.random() * 2 + 1) * devicePixelRatio, v: (Math.random() * .25 + .05) * devicePixelRatio, a: Math.random() * .6 + .15, ph: Math.random() * 6 })); }
addEventListener('resize', sizeDust); sizeDust();
function dust(t) {
  dx.clearRect(0, 0, dc.width, dc.height);
  for (const p of P) { p.y -= p.v; p.x += Math.sin(t / 2000 + p.ph) * .2; if (p.y < 0) { p.y = dc.height; p.x = Math.random() * dc.width; }
    dx.fillStyle = `rgba(79,227,255,${p.a * (.6 + .4 * Math.sin(t / 700 + p.ph))})`; dx.fillRect(p.x, p.y, p.s, p.s); }
  if (!reduce) requestAnimationFrame(dust);
}
requestAnimationFrame(dust);

/* ---------- 3D core ---------- */
const core = { think() {} };
if (window.THREE) try {
  const cv = $('core'), R = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  R.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(45, 1, .1, 100); cam.position.z = 7.2;
  const grp = new THREE.Group(); scene.add(grp);
  const dotTex = () => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.25, 'rgba(140,240,255,.9)'); r.addColorStop(1, 'rgba(0,120,200,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); };
  const tex = dotTex();
  const pts = (geo, size, color, opacity = 1) => new THREE.Points(geo, new THREE.PointsMaterial({ size, map: tex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
  const N = 2600, pos = new Float32Array(N * 3), base = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { const y = 1 - i / (N - 1) * 2, r = Math.sqrt(1 - y * y), th = i * 2.39996; base[i*3] = Math.cos(th) * r * 2; base[i*3+1] = y * 2; base[i*3+2] = Math.sin(th) * r * 2; }
  pos.set(base);
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const sphere = pts(sg, .07, 0x7ff0ff); grp.add(sphere);
  const ico = new THREE.Mesh(new THREE.IcosahedronGeometry(.9, 1), new THREE.MeshBasicMaterial({ color: 0x4fe3ff, wireframe: true, transparent: true, opacity: .35 })); grp.add(ico);
  const glow = pts(new THREE.IcosahedronGeometry(.9, 1), .16, 0xffffff); grp.add(glow);
  const rings = [];
  [[2.7, 0x4fe3ff, 1.2, .3], [3.1, 0xff6b5a, .5, -.6], [3.5, 0x1aa6d6, 1.9, .9]].forEach(([r, c, rx, ry]) => {
    const n = 420, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; p[i*3] = Math.cos(a) * r; p[i*3+1] = Math.sin(a) * r; p[i*3+2] = (Math.random() - .5) * .06; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = pts(g, .05, c, .8); m.rotation.x = rx; m.rotation.y = ry; grp.add(m); rings.push(m);
  });
  const M = 900, op = new Float32Array(M * 3); for (let i = 0; i < M; i++) { const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = 3.8 + Math.random() * 2.5, s = Math.sqrt(1 - u * u); op[i*3] = Math.cos(a) * s * r; op[i*3+1] = u * r; op[i*3+2] = Math.sin(a) * s * r; }
  const og = new THREE.BufferGeometry(); og.setAttribute('position', new THREE.BufferAttribute(op, 3));
  const outer = pts(og, .035, 0x9feaff, .6); scene.add(outer);
  let thinking = 0, target = 0, mx = 0, my = 0, running = false;
  addEventListener('pointermove', e => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; });
  const size = () => { const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  const coreObs = new ResizeObserver(size); coreObs.observe(cv); size();
  function loop(ms) {
    const t = ms / 1000; thinking += (target - thinking) * .05;
    const amp = .08 + thinking * .25, spd = 1 + thinking * 3;
    for (let i = 0; i < N; i++) { const bx = base[i*3], by = base[i*3+1], bz = base[i*3+2];
      const w = 1 + amp * Math.sin(bx * 2.1 + t * 1.7 * spd) * Math.cos(by * 2.3 + t * 1.3 * spd) * Math.sin(bz * 1.9 + t * spd);
      pos[i*3] = bx * w; pos[i*3+1] = by * w; pos[i*3+2] = bz * w; }
    sg.attributes.position.needsUpdate = true;
    sphere.rotation.y = t * .15 * spd; ico.rotation.x = t * .4 * spd; ico.rotation.y = -t * .3 * spd; glow.rotation.copy(ico.rotation);
    const pulse = 1 + Math.sin(t * 3 * spd) * .06 * (1 + thinking * 2); ico.scale.setScalar(pulse); glow.scale.setScalar(pulse);
    rings.forEach((r, i) => r.rotation.z = t * (.2 + i * .12) * (i % 2 ? -1 : 1) * spd);
    outer.rotation.y = t * .03; outer.rotation.x = t * .01;
    grp.rotation.x += (my * .5 - grp.rotation.x) * .05; grp.rotation.y += (mx * .8 - grp.rotation.y) * .05;
    R.render(scene, cam);
    if (!reduce || thinking > .01 || target) requestAnimationFrame(loop); else running = false;
  }
  running = true; requestAnimationFrame(loop);
  core.think = on => { target = on ? 1 : 0; $('hudSys').textContent = on ? 'Processing\u2026' : 'Systems nominal'; if (!running) { running = true; requestAnimationFrame(loop); } };
} catch (e) { $('hudSys').textContent = '3D view unavailable on this device'; }

/* ---------- boot ---------- */
(async () => {
  if (!cc) { $('sync').textContent = 'Open this with the Start file, not directly in a browser.'; render(); return; }
  try { const v = await cc.load(); if (v && v.lists) S = { ...SAMPLE(), ...v, sample: false, panel: v.panel || SAMPLE().panel, board: { ...SAMPLE().board, ...v.board } }; } catch (e) {}
  S.agents = Object.fromEntries(Object.keys(AGENTS).map(k => [k, (S.agents?.[k] || []).filter(t => !unusedExample(t))]));
  ready = true; $('sync').textContent = WEB ? 'Saved on this phone' : 'Saved on this computer';
  if (WEB) {
    document.body.classList.add('web');
    $('cmdNote').textContent = 'Your prompt is copied and the assistant\u2019s app opens. Paste it there.';
    $('aiNote').textContent = 'Copy & open a task, then paste the answer back here';
  }
  autoReset(); setInterval(autoReset, 60e3);
  render(); panel();
  syncBoard();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - checkedAt > 2 * 60e3) syncBoard(); });
  addEventListener('online', () => syncBoard());
  setInterval(() => { if (!document.hidden) syncBoard(); }, 10 * 60e3);
  if (S.useGPS !== false) locate(); else refreshWx();
  setInterval(refreshWx, 30 * 60e3);
})();
}
