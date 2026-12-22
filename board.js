// The shared project board: projects.json, plus whatever was changed on this device.
// projects.json on GitHub is the one list everybody reads. Changes made here sit in a thin
// layer on top of it until the shared file has them too, so nothing typed on this device is
// lost and nothing new from the other assistants is hidden.
// There is no page or storage code in this file, so tests/ can run it in Node as well.
(root => {
  const STATUSES = ['In Progress', 'Active', 'Blocked', 'Automated', 'Queued'];
  const OWNERS = { Claude: 'Claude Max', ChatGPT: 'ChatGPT', Jarvis: 'Jarvis', Timothy: 'Timothy' };   // filter name -> name used in the file
  const QUEUES = ['jarvis', 'chatgpt', 'claude'];
  const TASK_STATUSES = ['queued', 'working', 'done'];

  const str = v => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k) ? o[k] : undefined;
  const slug = s => str(s).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';

  /* ---------- reading the file ----------
     People and assistants edit it by hand, so small slips are tidied up instead of breaking the page. */
  const CLEAN = {
    name: str,
    status: v => { const s = str(v), k = s.toLowerCase().replace(/[\s_-]+/g, ' '); return STATUSES.find(x => x.toLowerCase() === k) || s || 'Queued'; },
    owners: v => [...new Set((Array.isArray(v) ? v : str(v).split(/\s*[+/,&]\s*|\s+and\s+/i)).map(str).filter(Boolean))],
    next: str,
    blocker: str,
    notes: str,
    steps: v => (Array.isArray(v) ? v : []).map(s => typeof s === 'string' ? { text: str(s), done: false } : { text: str(s?.text), done: s?.done === true }).filter(s => s.text),
    progress: v => { const n = typeof v === 'string' ? parseFloat(v) : v; return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : null; },
    repo: str,
  };
  const FIELDS = Object.keys(CLEAN);
  const clean = fields => Object.fromEntries(Object.entries(fields).map(([f, v]) => [f, CLEAN[f] ? CLEAN[f](v) : v]));

  function readProject(raw) {
    if (!raw || typeof raw !== 'object' || !str(raw.name)) return null;
    const p = { ...raw, id: slug(raw.id || raw.name) };
    for (const f of FIELDS) p[f] = CLEAN[f](f === 'owners' ? raw.owners ?? raw.owner : raw[f]);
    p.updated = str(raw.updated);
    return p;
  }
  function readTask(raw) {
    const title = str(raw?.title) || str(raw?.prompt).slice(0, 80);
    if (!title) return null;
    const s = str(raw.status).toLowerCase();
    return { ...raw, id: slug(raw.id || title), project: str(raw.project) && slug(raw.project), title, prompt: str(raw.prompt) || title, status: TASK_STATUSES.includes(s) ? s : 'queued' };
  }
  const unique = list => { const ids = new Set(); return list.filter(x => x && !ids.has(x.id) && ids.add(x.id)); };

  function read(raw) {
    if (!raw || !Array.isArray(raw.projects)) throw new Error('projects.json has no "projects" list');
    const projects = unique(raw.projects.map(readProject));
    if (raw.projects.length && !projects.length) throw new Error('projects.json has no readable projects');
    const queues = Object.fromEntries(QUEUES.map(k => [k, unique((Array.isArray(raw.queues?.[k]) ? raw.queues[k] : []).map(readTask))]));
    return { ...raw, updated: str(raw.updated), updatedBy: str(raw.updatedBy), projects, queues };
  }

  /* ---------- this device's changes ----------
     edits: { projectId: { was: {field: shared value when edited}, now: {field: value here} } } */
  const blank = () => ({ edits: {}, added: [], removed: [] });

  // Steps are merged one by one, so a tick here and a tick by somebody else both count.
  // Two steps can have the same text, so a step is known by its text and which one of those it is.
  function named(steps) {
    const count = new Map();
    return new Map(steps.map(s => { const n = (count.get(s.text) || 0) + 1; count.set(s.text, n); return [n + ' ' + s.text, s]; }));
  }
  function mergeSteps(was, now, theirs) {
    if (same(was, theirs)) return now;
    const w = named(was), n = named(now), t = named(theirs), out = [];
    for (const [k, s] of t) {
      const here = n.get(k), before = w.get(k);
      if (!here && before) continue;                                                        // removed here
      if (here && !before) out.push({ ...s, done: s.done || here.done });                   // added on both sides: either tick counts
      else out.push(here && here.done !== before.done ? { ...s, done: here.done } : s);     // ticked or unticked here
    }
    for (const [k, s] of n) if (!w.has(k) && !t.has(k)) out.push(s);                        // added here
    return out;
  }

  // What to show: the shared projects with this device's changes on top.
  // Each changed project gets local: 'edited' | 'added', and clash: fields that somebody else
  // has changed in the shared file since they were edited here.
  function view(shared, mine) {
    const list = (shared?.projects || []).filter(p => !mine.removed.includes(p.id)).map(p => {
      const e = own(mine.edits, p.id); if (!e) return p;
      const out = { ...p, local: 'edited', clash: [] };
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
      if (Object.keys(now).length) edits[id] = { was, now };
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

  function edit(shared, mine, id, patch) {
    patch = clean(patch);
    if (mine.added.some(p => p.id === id)) return { ...mine, added: mine.added.map(p => p.id === id ? { ...p, ...patch } : p) };
    const p = shared.projects.find(p => p.id === id); if (!p) return mine;
    const e = own(mine.edits, id), was = { ...e?.was }, now = { ...e?.now };
    for (const [f, v] of Object.entries(patch)) {
      if (same(v, p[f])) { delete now[f]; delete was[f]; } else { now[f] = v; was[f] = p[f]; }
    }
    const edits = { ...mine.edits, [id]: { was, now } };
    if (!Object.keys(now).length) delete edits[id];
    return { ...mine, edits };
  }
  function add(shared, mine, fields, today) {
    const taken = new Set([...(shared?.projects || []), ...mine.added].map(p => p.id));
    const base = slug(fields.name); let id = base;
    for (let n = 2; taken.has(id); n++) id = base + '-' + n;
    const p = readProject({ id, name: '', status: '', owners: [], next: '', blocker: '', notes: '', steps: [], progress: null, repo: '', ...fields, updated: today });
    return p ? { ...mine, added: [...mine.added, p] } : mine;
  }
  function remove(shared, mine, id) {
    const { [id]: _, ...edits } = mine.edits;
    return { edits, added: mine.added.filter(p => p.id !== id), removed: shared?.projects.some(p => p.id === id) ? [...new Set([...mine.removed, id])] : mine.removed };
  }
  // Somebody else changed the same fields: take their version, or keep the one here.
  function takeShared(mine, id) { const { [id]: _, ...edits } = mine.edits; return { ...mine, edits, removed: mine.removed.filter(x => x !== id) }; }
  function keepMine(shared, mine, id) {
    const e = own(mine.edits, id), p = shared.projects.find(p => p.id === id); if (!e || !p) return mine;
    return { ...mine, edits: { ...mine.edits, [id]: { now: e.now, was: Object.fromEntries(Object.keys(e.now).map(f => [f, f === 'steps' ? e.was.steps : p[f]])) } } };
  }

  /* ---------- assistants' queues ----------
     A task on this device: { id, t: title, p: prompt, s: status, reply, ... }. Tasks that came from
     the shared file also have sid (its id there), pid (its project), base (the shared status last
     seen) and away (true while it is being worked on somewhere other than this device). */
  const runningHere = t => t.s === 'working' && !t.away;

  // Bring one queue in line with the shared file and keep what was done here. `seen` lists the
  // shared ids this device already had, so a task deleted here does not come back.
  // Task objects are updated in place: a prompt that is running holds on to its task until the
  // answer arrives, and that has to stay the task in the queue.
  function syncTasks(local, shared, seen = []) {
    const ids = new Set(shared.map(s => s.id));
    const out = local.filter(t => !t.sid || ids.has(t.sid) || t.reply || runningHere(t));
    for (const t of out) if (t.sid && !ids.has(t.sid)) { if (t.away) t.s = 'done'; delete t.sid; delete t.pid; delete t.base; delete t.away; }   // gone from the file but has work in it: now this device's own, and no longer running anywhere
    let at = out.some(t => t.sid) ? -1 : out.length - 1;      // where the previous shared task sits
    for (const s of shared) {
      const i = out.findIndex(t => t.sid === s.id);
      if (i < 0) {
        if (seen.includes(s.id)) continue;
        out.splice(++at, 0, { id: s.id, sid: s.id, pid: s.project, t: s.title, p: s.prompt, s: s.status, base: s.status, away: s.status === 'working', reply: '' });
        continue;
      }
      const t = out[i]; at = i;
      const doneHere = t.s === 'done' && t.base !== 'done';
      if (s.status !== t.base && !runningHere(t) && !(doneHere && s.status !== 'done')) { t.s = s.status; t.away = s.status === 'working'; }
      t.base = s.status;
      if (t.s !== 'done' && !runningHere(t)) { t.t = s.title; t.p = s.prompt; t.pid = s.project; }
    }
    return out;
  }

  /* ---------- writing the file ---------- */
  // The shared queues as they stand here: same tasks, this device's order and statuses.
  // Tasks typed on this device, and every answer, stay on this device.
  const writeTasks = (shared, local) => { const by = new Map(shared.map(s => [s.id, s])); return local.filter(t => by.has(t.sid)).map(t => ({ ...by.get(t.sid), status: t.s })); };

  // How many things here are not in the shared file yet. `queues` = { jarvis: [local tasks], ... }
  function pending(shared, mine, queues = {}) {
    if (!shared) return mine.added.length;
    const has = id => shared.projects.some(p => p.id === id);
    let n = Object.keys(mine.edits).filter(has).length + mine.added.length + mine.removed.filter(has).length;
    for (const k of QUEUES) if (queues[k]) for (const s of shared.queues[k]) { const t = queues[k].find(t => t.sid === s.id); if (!t || t.s !== s.status) n++; }
    return n;
  }

  // The complete file with this device's changes in it, ready to commit.
  function write(shared, mine, queues, { now, today, by }) {
    const out = { ...shared };
    if (pending(shared, mine, queues)) { out.updated = now; out.updatedBy = by; }
    out.projects = view(shared, mine).map(({ local, clash, ...p }) => local ? { ...p, updated: today } : p);
    out.queues = { ...shared.queues };
    for (const k of QUEUES) if (queues[k]) out.queues[k] = writeTasks(shared.queues[k], queues[k]);
    return JSON.stringify(out, null, 2) + '\n';
  }

  /* ---------- showing it ---------- */
  // Clearly newer, going by the "updated" line. Used only when GitHub itself can't be asked.
  const newer = (a, b) => (day(a?.updated) || 0) > (day(b?.updated) || 0);
  // Progress comes from the steps when there are any. null means nobody has said yet.
  function progress(p) {
    const done = p.steps.filter(s => s.done).length;
    return p.steps.length ? { pct: Math.round(done / p.steps.length * 100), done, of: p.steps.length } : { pct: p.progress, done: 0, of: 0 };
  }
  const ownerGroup = name => { const s = str(name).toLowerCase(); return /claude/.test(s) ? 'Claude' : /chat\s*gpt|astro/.test(s) ? 'ChatGPT' : /jarvis|grok/.test(s) ? 'Jarvis' : /^tim/.test(s) ? 'Timothy' : ''; };
  // "Active" projects are under way too, so they show under the In Progress filter.
  const matches = (p, status, owner) => (status === 'All' || p.status === status || (status === 'In Progress' && p.status === 'Active')) && (owner === 'All' || p.owners.some(o => ownerGroup(o) === owner));
  // "owner/name" or a full https link; anything else (javascript:, http:) is not turned into a link.
  function repoLink(repo) {
    const s = str(repo);
    if (/^[\w.-]+\/[\w.-]+$/.test(s)) return 'https://github.com/' + s;
    try { const u = new URL(s); return u.protocol === 'https:' ? u.href : ''; } catch (e) { return ''; }
  }
  // Plain dates (2026-12-21) are that day wherever you are, not midnight in London.
  function day(v) { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(str(v)), d = m ? new Date(+m[1], m[2] - 1, +m[3]) : new Date(str(v) || NaN); return isNaN(d) ? null : d; }
  const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const Board = { STATUSES, OWNERS, QUEUES, TASK_STATUSES, FIELDS, read, blank, view, settle, diff, edit, add, remove, takeShared, keepMine, runningHere, syncTasks, pending, write, newer, progress, ownerGroup, matches, repoLink, day, today };
  if (typeof module === 'object' && module.exports) module.exports = Board; else root.Board = Board;
})(globalThis);
