// The shared project board: projects.json, plus whatever was changed on this device.
// projects.json on GitHub is the one list everybody reads. Changes made here sit in a thin
// layer on top of it until the shared file has them too, so nothing typed on this device is
// lost and nothing new from the other assistants is hidden.
// There is no page or storage code in this file, so tests/ can run it in Node as well.
(root => {
  const STATUSES = ['In Progress', 'Active', 'Needs Review', 'Ready to Ship', 'Blocked', 'Automated', 'Queued', 'Completed'];
  const STATUS_WORDS = { complete: 'Completed', done: 'Completed', finished: 'Completed', shipped: 'Completed' };      // what people write instead
  const OWNERS = { Claude: 'Claude Max', ChatGPT: 'ChatGPT', Jarvis: 'Jarvis', Timothy: 'Timothy' };   // filter name -> name used in the file
  const QUEUES = ['jarvis', 'chatgpt', 'claude'];      // the assistants this app can hand a task to; other queues in the file are only shown
  const TASK_STATUSES = ['queued', 'working', 'review', 'done'];      // review: finished enough for Timothy to look at
  const TASK_WORDS = { 'in progress': 'working', active: 'working', running: 'working', started: 'working', 'in review': 'review', 'needs review': 'review', 'ready for review': 'review', complete: 'done', completed: 'done', finished: 'done' };   // what people write instead
  const AGENT_STATUSES = ['working', 'review', 'standby'];
  const AGENT_WORDS = { busy: 'working', 'needs review': 'review', 'in review': 'review', 'waiting on review': 'review', 'waiting for review': 'review', blocked: 'review', 'stand by': 'standby', idle: 'standby', ready: 'standby', off: 'standby', paused: 'standby', queued: 'standby', done: 'standby' };

  const str = v => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
  const words = v => str(v).toLowerCase().replace(/[\s_-]+/g, ' ');      // "In-Progress" and "in_progress" are the same words
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k) ? o[k] : undefined;
  const slug = s => (str(s).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 60).replace(/-$/, '') || 'item').replace(/^constructor$/, 'constructor-1');      // every object in JavaScript has a "constructor" already
  // An id that nothing else has yet: forge, forge-2, forge-3.
  function free(id, taken) {
    let out = id;
    for (let n = 2; taken.has(out); n++) out = id.slice(0, 55).replace(/-$/, '') + '-' + n;
    taken.add(out); return out;
  }

  /* ---------- reading the file ----------
     People and assistants edit it by hand, so small slips are tidied up instead of breaking the page.
     The file itself is kept as it was read. That is what gets written back, so anything the app
     doesn't know or can't show stays in it. */
  const CLEAN = {
    name: str,
    status: v => STATUSES.find(x => x.toLowerCase() === words(v)) || own(STATUS_WORDS, words(v)) || str(v) || 'Queued',
    owners: v => [...new Set((Array.isArray(v) ? v : [v]).flatMap(o => str(o).split(/\s*[+/,&]\s*|\s+and\s+/i)).filter(Boolean))],
    next: str,
    blocker: str,
    notes: str,
    steps: v => (Array.isArray(v) ? v : []).map(s => typeof s === 'string' ? { text: str(s), done: false } : { ...s, text: str(s?.text) || str(s?.title) || str(s?.name), done: s?.done === true }).filter(s => s.text),
    progress: v => { const n = typeof v === 'string' ? parseFloat(v) : v; return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : null; },
    repo: str,
  };
  const FIELDS = Object.keys(CLEAN);
  const clean = fields => Object.fromEntries(Object.entries(fields).map(([f, v]) => [f, CLEAN[f] ? CLEAN[f](v) : v]));

  function readProject(raw) {
    const name = str(raw.name) || str(raw.title) || str(raw.id); if (!name) return null;
    const p = { id: slug(str(raw.id) || name) };
    for (const f of FIELDS) p[f] = CLEAN[f](f === 'name' ? name : f === 'owners' ? raw.owners ?? raw.owner : raw[f]);
    return { ...p, updated: str(raw.updated), ...(str(raw.domain) && { domain: slug(raw.domain) }) };      // domain: its place on the front screen (see crew.js)
  }
  function readTask(raw) {
    const title = str(raw.title) || str(raw.name) || str(raw.prompt).slice(0, 80); if (!title) return null;
    const s = words(raw.status);
    return { id: slug(str(raw.id) || title), project: str(raw.project) && slug(raw.project), title, prompt: str(raw.prompt) || title, status: TASK_STATUSES.includes(s) ? s : own(TASK_WORDS, s) || 'queued' };
  }
  // One of Timothy's AIs, and what it says about itself. With no status, crew.js works it out from the board.
  function readAgent(raw) {
    const name = str(raw.name) || str(raw.title); if (!name && !str(raw.id)) return null;      // crew.js knows the names of the usual ones
    const s = words(raw.status), status = AGENT_STATUSES.includes(s) ? s : own(AGENT_WORDS, s) || (own(TASK_WORDS, s) === 'working' ? 'working' : '');
    return { id: slug(str(raw.id) || name), name, runsOn: str(raw.runsOn), ...(str(raw.office) && { office: str(raw.office) }), role: str(raw.role), status, now: str(raw.now), review: str(raw.review), updated: str(raw.updated) };
  }
  // `at` is the place in the file. With the same id twice one of the two would disappear, so the
  // second one gets an id of its own.
  function readList(list, readOne) {
    const items = (Array.isArray(list) ? list : []).map((raw, at) => { const x = raw && typeof raw === 'object' && readOne(raw); return x && { ...x, at }; }).filter(Boolean);
    const taken = new Set(items.map(x => x.id)), seen = new Set();
    for (const x of items) { if (seen.has(x.id)) x.id = free(x.id, taken); seen.add(x.id); }
    return items;
  }

  function read(file) {
    if (!file || !Array.isArray(file.projects)) throw new Error('projects.json has no "projects" list');
    const projects = readList(file.projects, readProject);
    if (file.projects.length && !projects.length) throw new Error('projects.json has no readable projects');
    const others = Object.keys(file.queues || {}).filter(k => !QUEUES.includes(k) && Array.isArray(file.queues[k]));
    return {
      updated: str(file.updated), updatedBy: str(file.updatedBy), projects, queues: Object.fromEntries(QUEUES.map(k => [k, readList(file.queues?.[k], readTask)])),
      agents: readList(file.agents, readAgent), crewQueues: Object.fromEntries(others.map(k => [slug(k), readList(file.queues[k], readTask)])), file,
    };
  }

  /* ---------- this device's changes ----------
     edits: { projectId: { was: {field: shared value when edited}, now: {field: value here}, at: when, in milliseconds } } */
  const blank = () => ({ edits: {}, added: [], removed: [] });

  // Steps are merged one by one, so a tick here and a tick by somebody else both count.
  // Two steps can have the same text, so a step is known by its text and which one of those it is.
  function named(steps) {
    const count = new Map();
    return new Map(steps.map(s => { const n = (count.get(s.text) || 0) + 1; count.set(s.text, n); return [n + ' ' + s.text, s]; }));
  }
  function mergeSteps(was, now, theirs) {
    if (same(was, theirs)) return now;
    const w = named(was), n = named(now), t = named(theirs), all = new Map();
    for (const [k, s] of t) {
      const here = n.get(k), before = w.get(k);
      if (!here && before) continue;                                                          // removed here
      if (here && !before) all.set(k, { ...s, done: s.done || here.done });                   // added on both sides: either tick counts
      else all.set(k, here && here.done !== before.done ? { ...s, done: here.done } : s);     // ticked or unticked here
    }
    for (const [k, s] of n) if (!w.has(k) && !t.has(k)) all.set(k, s);                        // added here
    // They come in the shared order, unless they were put in another order here. A step that only
    // the other side has goes after the one it follows there.
    const keys = m => [...m.keys()].filter(k => all.has(k)), old = keys(w).filter(k => n.has(k));
    const [first, other] = same(old, keys(n).filter(k => w.has(k))) ? [keys(t), keys(n)] : [keys(n), keys(t)];
    other.forEach((k, i) => { if (!first.includes(k)) first.splice(i ? first.indexOf(other[i - 1]) + 1 : 0, 0, k); });
    return first.map(k => all.get(k));
  }

  // What to show: the shared projects with this device's changes on top.
  // Each changed project gets local: 'edited' | 'added', clash: fields that somebody else has
  // changed in the shared file since they were edited here, and touched: when it was edited here.
  function view(shared, mine) {
    const list = (shared?.projects || []).filter(p => !mine.removed.includes(p.id)).map(p => {
      const e = own(mine.edits, p.id); if (!e) return p;
      const out = { ...p, local: 'edited', clash: [], touched: e.at || 0 };
      for (const f of Object.keys(e.now)) {
        if (f === 'steps') { out.steps = mergeSteps(e.was.steps, e.now.steps, p.steps); continue; }
        out[f] = e.now[f];
        if (!same(p[f], e.was[f])) out.clash.push(f);
      }
      return out;
    });
    return [...list, ...mine.added.map(p => ({ ...p, local: 'added', clash: [] }))];
  }

  // A new copy of the shared file arrived: forget the changes it already contains.
  function settle(shared, mine) {
    const by = new Map(shared.projects.map(p => [p.id, p])), edits = {}, added = [];
    for (const [id, e] of Object.entries(mine.edits)) {
      const p = by.get(id);
      if (!p) { edits[id] = e; continue; }        // not in the file right now; kept in case the project comes back
      const was = {}, now = {};
      for (const f of Object.keys(e.now)) {
        const v = f === 'steps' ? mergeSteps(e.was.steps, e.now.steps, p.steps) : e.now[f];
        if (!same(v, p[f])) { now[f] = v; was[f] = f === 'steps' ? p.steps : e.was[f]; }
      }
      if (Object.keys(now).length) edits[id] = { ...e, was, now };
    }
    for (const a of mine.added) {
      const p = by.get(a.id); if (!p) { added.push(a); continue; }
      // The shared file has this project now. Usually that is our own export coming back; if it says
      // something else, what was typed here becomes a clash to settle instead of vanishing.
      const now = Object.fromEntries(Object.entries(diff(p, a)).filter(([, v]) => v !== null && v.length !== 0));
      if (now.steps && same(now.steps = mergeSteps([], now.steps, p.steps), p.steps)) delete now.steps;
      if (Object.keys(now).length) edits[a.id] = { now, was: Object.fromEntries(Object.keys(now).map(f => [f, f === 'steps' ? p.steps : null])) };
    }
    return { edits, added, removed: mine.removed.filter(id => by.has(id)) };
  }

  // Which fields differ between two versions of a project (what a form actually changed).
  const diff = (before, after) => Object.fromEntries(FIELDS.filter(f => f in after).map(f => [f, CLEAN[f](after[f])]).filter(([f, v]) => !same(v, before[f])));

  // at: when this is done, in milliseconds.
  function edit(shared, mine, id, patch, at) {
    patch = clean(patch);
    if (mine.added.some(p => p.id === id)) return { ...mine, added: mine.added.map(p => p.id === id ? { ...p, ...patch, ...(at && { updated: today(new Date(at)) }) } : p) };
    const p = shared.projects.find(p => p.id === id); if (!p) return mine;
    const e = own(mine.edits, id), was = { ...e?.was }, now = { ...e?.now };
    for (const [f, v] of Object.entries(patch)) {
      if (same(v, p[f])) { delete now[f]; delete was[f]; } else { now[f] = v; was[f] = p[f]; }
    }
    const edits = { ...mine.edits, [id]: { was, now, ...(at && { at }) } };
    if (!Object.keys(now).length) delete edits[id];
    return { ...mine, edits };
  }
  function add(shared, mine, fields, today) {
    const taken = new Set([...(shared?.projects || []), ...mine.added].map(p => p.id));
    const p = readProject({ ...fields, id: free(slug(fields.id || fields.name), taken), updated: today });
    return { ...mine, added: [...mine.added, p] };
  }
  function remove(shared, mine, id) {
    const { [id]: _, ...edits } = mine.edits;
    return { edits, added: mine.added.filter(p => p.id !== id), removed: shared?.projects.some(p => p.id === id) ? [...new Set([...mine.removed, id])] : mine.removed };
  }
  // Forgets everything that was done to a project here.
  function undo(mine, id) { const { [id]: _, ...edits } = mine.edits; return { ...mine, edits, removed: mine.removed.filter(x => x !== id) }; }
  // Somebody else changed the same fields: take their version of those, or keep the one here.
  function takeShared(shared, mine, id) {
    const e = own(mine.edits, id), p = shared.projects.find(p => p.id === id); if (!e || !p) return mine;
    const only = Object.keys(e.now).filter(f => f === 'steps' || same(p[f], e.was[f])), pick = o => Object.fromEntries(only.map(f => [f, o[f]]));
    return only.length ? { ...mine, edits: { ...mine.edits, [id]: { ...e, was: pick(e.was), now: pick(e.now) } } } : undo(mine, id);
  }
  function keepMine(shared, mine, id) {
    const e = own(mine.edits, id), p = shared.projects.find(p => p.id === id); if (!e || !p) return mine;
    return { ...mine, edits: { ...mine.edits, [id]: { ...e, was: Object.fromEntries(Object.keys(e.now).map(f => [f, f === 'steps' ? e.was.steps : p[f]])) } } };
  }

  /* ---------- assistants' queues ----------
     A task on this device: { id, t: title, p: prompt, s: status, reply, ... }. Tasks that came from
     the shared file also have sid (its id there), pid (its project), base (the shared status last
     seen) and away (true while it is being worked on somewhere other than this device). */
  const runningHere = t => t.s === 'working' && !t.away;

  // Bring one queue in line with the shared file and keep what was done here. `seen` lists the
  // shared ids as they were last time, in that order: a task deleted here does not come back, and an
  // order changed here stays. Task objects are updated in place: a prompt that is running holds on
  // to its task until the answer arrives, and that has to stay the task in the queue.
  function syncTasks(local, shared, seen = []) {
    const file = new Map(shared.map(s => [s.id, s])), before = new Set(seen);
    const out = local.filter(t => !t.sid || file.has(t.sid) || t.reply || runningHere(t));
    for (const t of out) if (!file.has(t.sid)) { if (t.away) t.s = 'done'; delete t.sid; delete t.pid; delete t.base; delete t.away; }   // gone from the file but has work in it: now this device's own, and no longer running anywhere
    const here = new Map(out.filter(t => t.sid).map(t => [t.sid, t]));
    if (same([...here.keys()], seen.filter(id => here.has(id)))) {                       // not put in another order here, so the file's order counts
      const next = shared.filter(s => here.has(s.id)).map(s => here.get(s.id));
      out.forEach((t, i) => { if (t.sid) out[i] = next.shift(); });
    }
    let at = here.size ? -1 : out.length - 1;      // where the previous shared task sits
    for (const s of shared) {
      const t = here.get(s.id);
      if (!t) {
        if (before.has(s.id)) continue;
        out.splice(++at, 0, { id: free(s.id, new Set(out.map(t => t.id))), sid: s.id, pid: s.project, t: s.title, p: s.prompt, s: s.status, base: s.status, away: s.status === 'working', reply: '' });
        continue;
      }
      at = out.indexOf(t);
      if (runningHere(t)) { t.base = s.status; continue; }      // until that is over, what happens here counts
      const doneHere = t.s === 'done' && t.base !== 'done';
      if (s.status !== t.base && !(doneHere && s.status !== 'done')) { t.s = s.status; t.away = s.status === 'working'; }
      t.base = s.status;
      if (t.s !== 'done') { t.t = s.title; t.p = s.prompt; t.pid = s.project; }
    }
    return out;
  }

  // What the file is to say about a task. Asking again about one that is finished there does not open it again for everybody.
  const told = (t, s) => runningHere(t) && s.status === 'done' ? 'done' : t.s;

  // How many things here are not in the shared file yet. `queues` = { jarvis: [local tasks], ... }
  function pending(shared, mine, queues = {}) {
    if (!shared) return mine.added.length;
    const has = id => shared.projects.some(p => p.id === id);
    let n = Object.keys(mine.edits).filter(has).length + mine.added.length + mine.removed.filter(has).length;
    for (const k of QUEUES) if (queues[k]) {
      const file = shared.queues[k], here = new Map(queues[k].filter(t => t.sid).map(t => [t.sid, t]));
      n += file.filter(s => !here.has(s.id) || told(here.get(s.id), s) !== s.status).length;
      if (!same([...here.keys()], file.map(s => s.id).filter(id => here.has(id)))) n++;      // another order
    }
    return n;
  }

  /* ---------- writing the file ----------
     The complete file with this device's changes in it, ready to commit. Everything else in it stays
     exactly as it was read. Tasks typed on this device, and every answer, stay on this device. */
  function write(shared, mine, queues, { now, today, by }) {
    const { file } = shared, out = { ...file };
    if (pending(shared, mine, queues)) { out.updated = now; out.updatedBy = by; }
    const put = (raw, id, changes) => ({ ...('id' in raw ? raw : { id, ...raw }), id, ...changes });
    // What the app can't show goes back to its place between the rest.
    const whole = (list, known, items) => { const at = new Set(known.map(x => x.at)); list.forEach((raw, i) => { if (!at.has(i)) items.splice(i, 0, raw); }); return items; };

    const was = new Map(shared.projects.map(p => [p.id, p]));
    out.projects = whole(file.projects, shared.projects, view(shared, mine).map(({ local, clash, ...p }) => {
      if (local === 'added') return { ...p, updated: today };
      const changes = diff(was.get(p.id), p);
      return put(file.projects[p.at], p.id, Object.keys(changes).length ? { ...changes, updated: today } : {});
    }));
    if (file.queues) out.queues = { ...file.queues };
    for (const k of QUEUES) if (queues[k] && shared.queues[k].length) {
      const tasks = new Map(shared.queues[k].map(s => [s.id, s]));
      out.queues[k] = whole(file.queues[k], shared.queues[k], queues[k].filter(t => tasks.has(t.sid)).map(t => { const s = tasks.get(t.sid), status = told(t, s); return put(file.queues[k][s.at], s.id, status === s.status ? {} : { status }); }));
    }
    return JSON.stringify(out, null, 2) + '\n';
  }

  /* ---------- showing it ---------- */
  // Clearly newer, going by the "updated" line. Used only when GitHub itself can't be asked.
  const newer = (a, b) => (day(a?.updated) || 0) > (day(b?.updated) || 0);
  // Progress comes from the steps when there are any. null means nobody has said yet. Marked Completed is all of it, also with a step left open.
  function progress(p) {
    const done = p.steps.filter(s => s.done).length, of = p.steps.length;
    return { pct: p.status === 'Completed' ? 100 : of ? Math.round(done / of * 100) : p.progress, done, of };
  }
  const ownerGroup = name => { const s = str(name).toLowerCase(); return /claude/.test(s) ? 'Claude' : /chat\s*gpt|astro/.test(s) ? 'ChatGPT' : /jarvis|grok/.test(s) ? 'Jarvis' : /^tim/.test(s) ? 'Timothy' : ''; };
  // "Active" projects are under way too, so they show under the In Progress filter.
  const matches = (p, status, owner) => (status === 'All' || p.status === status || (status === 'In Progress' && p.status === 'Active')) && (owner === 'All' || p.owners.some(o => ownerGroup(o) === owner));

  /* ---------- current and completed ----------
     Current is what was worked on within the last four days, and that is what the app opens with. It goes by the
     project's "updated" date, by a change made to it on this device, and by the tasks that belong to it:
     [{ project, status, at }], at being when it was last started or finished here. A job that is running right now
     counts too. A project that says nothing about when stays current: a missing date must not make it disappear. */
  const CURRENT_DAYS = 4;
  // When it was last worked on. null: nobody has said.
  function lastWorked(p, tasks = []) {
    const at = Math.max(+day(p.updated) || 0, p.touched || 0, ...tasks.filter(t => t.project === p.id).map(t => t.at || 0));
    return at ? new Date(at) : null;
  }
  const dayNumber = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5;      // whole days, so it makes no difference what time it is or when the clocks change
  function current(p, now = new Date(), tasks = []) {
    if (tasks.some(t => t.project === p.id && t.status === 'working')) return true;
    const at = lastWorked(p, tasks); return !at || dayNumber(now) - dayNumber(at) <= CURRENT_DAYS;
  }
  // Completed is what says so, or has every step ticked. Unless its status says that something is still to come: a look from Timothy, putting it out, or the next run.
  const TO_COME = ['Needs Review', 'Ready to Ship', 'Blocked', 'Automated', 'Queued'];
  const completed = p => p.status === 'Completed' || (!TO_COME.includes(p.status) && (p.steps.length ? p.steps.every(s => s.done) : p.progress === 100));
  // The three lists to choose from. crew.js puts "current" on each project; one without it counts as current.
  const VIEWS = { current: p => p.current !== false, all: () => true, completed };

  // "owner/name" or a full https link; anything else (javascript:, http:) is not turned into a link.
  function repoLink(repo) {
    const s = str(repo);
    if (/^[\w.-]+\/[\w.-]+$/.test(s)) return 'https://github.com/' + s;
    try { const u = new URL(s); return u.protocol === 'https:' ? u.href : ''; } catch (e) { return ''; }
  }
  // Plain dates (2026-12-21) are that day wherever you are, not midnight in London.
  // Without a year it is no date: for "Dec 22" a browser makes one up, and that is 2001.
  function day(v) { const s = str(v), m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s), d = m ? new Date(+m[1], m[2] - 1, +m[3]) : new Date(/\b\d{4}\b/.test(s) ? s : NaN); return isNaN(d) ? null : d; }
  const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const Board = { STATUSES, OWNERS, QUEUES, TASK_STATUSES, AGENT_STATUSES, FIELDS, slug, read, blank, view, settle, diff, edit, add, remove, undo, takeShared, keepMine, runningHere, syncTasks, pending, write, newer, progress, ownerGroup, matches, CURRENT_DAYS, lastWorked, current, completed, VIEWS, repoLink, day, today };
  if (typeof module === 'object' && module.exports) module.exports = Board; else root.Board = Board;
})(globalThis);
