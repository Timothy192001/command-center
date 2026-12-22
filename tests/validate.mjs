// Checks the app's files before they are published. Needs only Node 22 or newer:
//   node tests/validate.mjs                    everything
//   node tests/validate.mjs my/projects.json   only that copy of the board, such as an exported one
// Errors are things that would break the page, hide something from it or leak a password, and they
// stop the deploy. Warnings are worth a look and stop nothing.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASES = ['https://x.github.io/command-center/', 'https://x.com/'];   // a folder on GitHub Pages, and the root of any other host
const count = { error: 0, warning: 0 };
const read = file => fs.readFileSync(path.resolve(ROOT, file), 'utf8');
const exists = file => fs.existsSync(path.join(ROOT, file)) && fs.statSync(path.join(ROOT, file)).isFile();

// One line per finding. On GitHub the same line is also shown at that place in the file.
function say(kind, file, line, text, column) {
  count[kind]++;
  if (process.env.GITHUB_ACTIONS) console.log(`::${kind} file=${file}${line ? ',line=' + line : ''}${column ? ',col=' + column : ''}::${text.replace(/%/g, '%25').replace(/\n/g, '%0A')}`);
  else console.log(`${kind === 'error' ? 'ERROR  ' : 'warning'}  ${file}${line ? ', line ' + line : ''}${column ? ', column ' + column : ''}: ${text}`);
}
const error = (...a) => say('error', ...a), warn = (...a) => say('warning', ...a);
// Something unexpected in one part must not hide what the other parts have to say.
const part = (file, run) => { try { return run(); } catch (e) { error(file, 0, 'could not be checked: ' + e.message); } };

/* ---------- reading JSON ----------
   JSON.parse does not always say where a mistake is, and says nothing about a name that is used
   twice. This walks the text once and notes the line of every value, so messages can point at it. */
const CURLY = /^['\u2018\u2019\u201c\u201d]/;
function walk(text) {
  let i = 0, line = 1; const lines = {}, twice = [];
  const fail = (why, at = i) => { const head = text.slice(0, at).split('\n'); throw Object.assign(new Error(why), { line: head.length, column: head.at(-1).length + 1 }); };
  const space = () => { for (; ' \t\r\n'.includes(text[i] || 'x'); i++) if (text[i] === '\n') line++; };
  const found = () => i >= text.length ? 'the file ends here' : 'what follows is ' + text.slice(i, i + 24).split('\n')[0].trim();
  const string = () => {
    const from = i++;
    for (; text[i] !== '"'; i++) {
      if (i >= text.length || text[i] === '\n') fail('this text never ends. Close it with " on the same line, and write \\n where you want a line break', from);
      if (text[i] === '\\') i++;
    }
    try { return JSON.parse(text.slice(from, ++i)); } catch { fail('this text has a \\ or an invisible character in it that JSON cannot read. Write \\\\ for a real backslash', from); }
  };
  const items = (close, item) => {   // everything between { and }, or [ and ]
    i++; space(); if (text[i] === close) { i++; return; }
    for (;;) {
      item(); const end = i; space();
      if (text[i] === close) { i++; return; }
      if (text[i] !== ',') fail(i >= text.length ? `the closing ${close} is missing` : `a comma is missing here, or a closing ${close} (${found()}). To use " inside a text, write \\"`, end);
      const comma = i++; space(); if (text[i] === close) fail('take out this comma, nothing comes after it', comma);
    }
  };
  const value = where => {
    space(); lines[where] = line;
    if (text[i] === '{') {
      const names = new Set();
      return items('}', () => {
        space(); if (text[i] !== '"') fail(CURLY.test(text[i]) ? 'use straight double quotes: "' : `a name in "double quotes" is missing here (${found()})`);
        const at = line, name = string(); if (names.has(name)) twice.push({ line: at, name }); names.add(name);
        space(); if (text[i] !== ':') fail(`a : is missing after "${name}"`); i++; value(where + '.' + name);
      });
    }
    if (text[i] === '[') { let n = 0; return items(']', () => value(where + '.' + n++)); }
    if (text[i] === '"') { string(); return; }
    const word = /^[^\s,\]}]*/.exec(text.slice(i, i + 80))[0];
    if (!/^(true|false|null|-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?)$/.test(word)) fail(CURLY.test(word) ? 'use straight double quotes: "' : /^\/[/*]/.test(word) ? 'JSON cannot have comments, take this out'
      : /^(true|false|null|none)$/i.test(word) ? `write ${/^n/i.test(word) ? 'null' : word.toLowerCase()} in small letters` : word ? 'text needs "double quotes" around it' : 'a value is missing here');
    i += word.length;
  };
  if (text[0] === '\ufeff') fail('the file starts with an invisible mark (a BOM). Save it as plain UTF-8');
  value(''); space(); if (i < text.length) fail(`the file should end here, but ${found()}`);
  return { lines, twice };
}
// The file's contents, or nothing if it cannot be read (that is reported here).
// lineOf('projects.0.repo') is the line that value is on.
function readJSON(file, name = file) {
  const text = read(file), merge = /^(<{7}|={7}|>{7})/m.exec(text);
  if (merge) return error(name, lineAt(text, merge.index), 'git put two versions in this file and one still has to be picked. Take out the version you do not want and the lines with <<<<<<<, ======= and >>>>>>>.');
  let data, broken, map = { lines: {}, twice: [] };
  try { data = JSON.parse(text); } catch (e) { broken = e; }
  try { map = walk(text); } catch (e) { if (broken) broken = e; }
  if (broken) return error(name, broken.line, `not valid JSON, so nothing in this file can be read: ${broken.message}.`, broken.column);
  for (const t of map.twice) warn(name, t.line, `"${t.name}" is in the same block twice and only the last one counts. Take one out.`);
  return { text, data, lineOf: where => map.lines['.' + where], lines: map.lines };
}

/* ---------- the board ---------- */
const Board = part('board.js', () => createRequire(import.meta.url)('../board.js'));   // the lists of statuses, owners and queues come from the app itself
const Crew = part('crew.js', () => createRequire(import.meta.url)('../crew.js'));      // and so do the robots and the domains

// How the app reads a project or a task. It understands small slips, and the messages should say what it makes of them.
const asProject = fields => Board.read({ projects: [{ name: 'x', ...fields }] }).projects[0];
const asOwners = owners => asProject({ owners }).owners.map(o => Board.OWNERS[Board.ownerGroup(o)] || o);
const asTask = fields => { const k = Board.QUEUES[0]; return Board.read({ projects: [], queues: { [k]: [{ title: 'x', ...fields }] } }).queues[k][0]; };

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const idFrom = s => String(s ?? '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50).replace(/^-+|-+$/g, '') || 'my-project';
const isBlock = v => !!v && typeof v === 'object' && !Array.isArray(v);
const empty = v => v === undefined || v === null || v === '';
const quote = v => { const s = typeof v === 'string' ? v : JSON.stringify(v) ?? String(v); return `"${s.length > 60 ? s.slice(0, 60) + '...' : s}"`; };

// This repository is public. These are the shapes that passwords and keys have.
const SECRETS = [
  [/\b(gh[pousr]_\w{30,}|github_pat_\w{30,})/, 'a GitHub token'],
  [/\bsk-ant-[\w-]{20,}/, 'an Anthropic key'],
  [/\b(sk|rk|pk)[-_](proj|live|test|svcacct|admin|or)[-_][\w-]{16,}|\bsk-\w{20,}|\b(xai-|gsk_|hf_|npm_|glpat-|shp(at|ss)_)[\w-]{20,}/, 'an API key'],
  [/\bAIza[\w-]{30,}|\bGOCSPX-[\w-]{20,}|\bya29\.[\w-]{20,}/, 'a Google key'],
  [/\b(AKIA|ASIA)[A-Z0-9]{16}\b/, 'an AWS key'],
  [/\bxox[a-z]-[\w-]{10,}|hooks\.slack\.com\/services\/\w+|discord(app)?\.com\/api\/webhooks\/\d+/, 'a Slack or Discord key'],
  [/\bEAA[A-Za-z0-9]{40,}/, 'a Facebook or Instagram key'],
  [/_\|WARNING:-DO-NOT-SHARE|\.ROBLOSECURITY/i, 'a Roblox sign-in cookie'],
  [/\b\d{8,10}:[\w-]{35}\b/, 'a Telegram key'],
  [/\beyJ[\w-]{10,}\.[\w-]{10,}/, 'a sign-in token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/https?:\/\/[^\s/:@"]+:[^\s/@"]+@/i, 'a link with a password in it'],
  [/[?&](access_token|api_?key|token|key|secret|sig|signature|password)=[^&\s"]{8,}/i, 'a link with a key in it'],
  // "password: hunter22" and the like, but not "the password is still missing"
  [/\b(password|passcode|passwd|pwd|(api|access|private|secret)[ _-]?key)"?\s*(:|=|\bis\b)\s*"?(?!(null|none|not|the|a|an|in|on|to|my|still|now|only|needed|required|missing|set|saved|stored|safe|kept|changed)\b)[^\s",]{4,}/i, 'a password or key'],
  [/\b(secret|token|pin|pw)"?\s*(:|=|\bis\b)\s*"?(?=[^\s",]*\d)[^\s",]{4,}/i, 'a password or key'],
];
// A long run that keeps switching between small letters, capitals and digits. File names like
// AthleteV68_Fit14_RobePatches switch far less often. Web addresses are left out, they are full of such runs.
const looksRandom = s => (s.replace(/https?:\/\/\S+/g, ' ').match(/[A-Za-z0-9+/_-]{32,}/g) || []).some(w => {
  const kinds = w.replace(/[^A-Za-z0-9]/g, '').replace(/[a-z]/g, 'a').replace(/[A-Z]/g, 'A').replace(/\d/g, '0');
  return new Set(kinds).size === 3 && kinds.match(/(.)(?!\1)/g).length / kinds.length > .45;
});
function checkSecrets({ text, data, lines }, name) {
  text.split('\n').forEach((l, n) => {
    const kind = SECRETS.find(([shape]) => shape.test(l))?.[1] || (looksRandom(l) && 'a key (a long run of random letters and digits)'); if (!kind) return;
    const [, group, i, field] = Object.keys(lines).findLast(k => lines[k] === n + 1)?.split('.') || [];   // which project it is in
    // The text itself is not repeated: this output is public too.
    error(name, n + 1, `${group === 'projects' && field ? `project ${+i + 1} (${data.projects[i]?.name || data.projects[i]?.id}), "${field}": ` : ''}this looks like ${kind}, and everybody can read this file. First change that password or key where it came from, because taking it out here does not make it secret again. Then delete it here.`);
  });
}

function checkDate(v, name, line, who) {
  if (empty(v)) return;
  const m = /^(\d{4})-(\d\d)-(\d\d)(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/.exec(v), at = m && new Date(v);
  if (!m || isNaN(at) || new Date(Date.UTC(m[1], m[2] - 1, m[3])).getUTCDate() !== +m[3]) warn(name, line, `${who}: "updated" is ${quote(v)}. Write the date like ${new Date().toISOString().slice(0, 10)} (year-month-day).`);
  // Up to 14 hours ahead is fine: it can already be tomorrow where it was written.
  else if (at - Date.now() > 14 * 36e5) warn(name, line, `${who}: "updated" is ${quote(v)}, which is in the future. Write today's date.`);
}

function checkBoard(file, name = file) {
  const json = readJSON(file, name); if (!json) return;
  const { text, data, lineOf } = json;
  checkSecrets(json, name);
  if (!Array.isArray(data?.projects)) return error(name, 1, 'there is no "projects" list, so the app has nothing to show. The file should look like { "projects": [ ... ], "queues": { ... } }.');
  if (!Board || !Crew) return;   // the app's own rules are broken, which is reported already
  const owners = Object.values(Board.OWNERS), domains = Crew.DOMAINS.map(d => d.id), named = Array.isArray(data.agents) ? data.agents.filter(isBlock) : [];
  const robots = new Set([...Crew.ROBOTS.map(r => r.id), ...named.map(a => a.id)]);      // every AI with a desk in the office
  const isOwner = o => owners.includes(o) || named.some(a => a.name === o) || Crew.ROBOTS.some(r => r.name === o), knows = o => isOwner(o) || robots.has(Board.slug(o));
  const blankQueues = `{ ${Board.QUEUES.map(q => `"${q}": []`).join(', ')} }`;
  checkDate(data.updated, name, lineOf('updated'), 'at the top');
  if (!data.projects.length) warn(name, lineOf('projects'), 'the "projects" list is empty, so the board will be too.');

  // Every device uses the id to match its own saved changes, so it has to be there, be the only one and stay the same.
  function checkId(thing, at, who, seen, what) {
    const v = thing.id, line = lineOf(at + '.id') || lineOf(at);
    if (empty(v)) return error(name, line, `${who} has no "id". Add one, such as "id": "${idFrom(thing.name || thing.title)}", and never change it afterwards.`);
    if (typeof v === 'number') warn(name, line, `${who}: put "id" in quotes: "${v}".`);
    else if (typeof v !== 'string' || !ID.test(v)) error(name, line, `${who} has the id ${quote(v)}. Use only small letters, digits and single dashes, such as "${idFrom(v)}".`);
    else if (v.length > 60) error(name, line, `${who} has an id of ${v.length} characters, and the app reads only 60. Use a shorter one.`);
    if (seen.has(v)) error(name, line, `${who} has the same id as the ${what} on line ${seen.get(v)}: ${quote(v)}. Changes made on a phone or computer could end up at the wrong one. Give this one an id of its own.`);
    else seen.set(v, line);
  }
  // Numbers still show. Lists and blocks do not.
  function checkText(thing, at, who, field) {
    const v = thing[field], line = lineOf(`${at}.${field}`);
    if (typeof v === 'number') warn(name, line, `${who}: put "${field}" in quotes: "${v}".`);
    else if (!empty(v) && typeof v !== 'string') error(name, line, `${who}: "${field}" should be text in quotes. The app cannot show what is there now.`);
  }

  const ids = new Map(), tasks = new Map(), agents = new Map();
  data.projects.forEach((p, n) => {
    const at = 'projects.' + n, line = lineOf(at), lineIn = f => lineOf(at + '.' + f) || line;
    if (!isBlock(p)) return error(name, line, `project ${n + 1} should be a block like { "id": "...", "name": "..." }, but it is ${quote(p)}.`);
    const who = `project ${n + 1} (${p.name || p.id || 'no name'})`;
    if (empty(p.name) || typeof p.name === 'string' && !p.name.trim()) error(name, lineIn('name'), `${who} has no "name". ${p.title ? 'Write "name" instead of "title".' : 'Add one, it is what the card shows.'}`);
    checkId(p, at, who, ids, 'project');
    for (const f of ['name', 'status', 'next', 'blocker', 'notes', 'repo', 'updated']) checkText(p, at, who, f);

    if (empty(p.status)) warn(name, line, `${who} has no "status", so the app shows it as Queued. Pick one of ${Board.STATUSES.join(', ')}.`);
    else if (typeof p.status === 'string' && !Board.STATUSES.includes(p.status)) {
      const meant = asProject({ status: p.status }).status;
      warn(name, lineIn('status'), `${who}: the status ${quote(p.status)} should be ${Board.STATUSES.includes(meant) ? `written "${meant}"` : `one of ${Board.STATUSES.join(', ')}. No status filter finds it now`}.`);
    }

    const who2 = p.owners ?? p.owner, ownerLine = lineIn(p.owners === undefined ? 'owner' : 'owners');
    if (typeof who2 === 'string') warn(name, ownerLine, `${who}: write the owners as a list: "owners": ["${asOwners(who2).join('", "')}"].`);
    else if (Array.isArray(who2)) who2.forEach((o, i) => {
      const l = lineOf(`${at}.owners.${i}`) || ownerLine;
      if (typeof o !== 'string') return error(name, l, `${who}: every owner should be a name in quotes. The app cannot show ${quote(o)}.`);
      const meant = asOwners([o]);
      if (!isOwner(o)) warn(name, l, `${who}: the owner ${quote(o)} should be ${meant.length && meant.every(knows) ? `written "${meant.join('", "')}"` : `one of ${owners.join(', ')}. No owner filter finds it now`}.`);
    });
    else if (!empty(who2)) error(name, ownerLine, `${who}: "owners" should be a list, like "owners": ["ChatGPT"].`);

    if (Array.isArray(p.steps)) p.steps.forEach((s, i) => {
      const l = lineOf(`${at}.steps.${i}`), shown = asProject({ steps: [s] }).steps[0]?.text;
      if (!shown) return error(name, l, `${who}, step ${i + 1} has no "text", so the app leaves it out. Write it as { "text": "...", "done": false }.`);
      if (typeof s.text !== 'string' || !s.text.trim()) warn(name, l, `${who}, step ${i + 1}: write it as { "text": ${quote(shown)}, "done": ${s.done === true} }.`);
      if (s.done !== undefined && typeof s.done !== 'boolean') error(name, lineOf(`${at}.steps.${i}.done`), `${who}, step ${quote(shown)}: "done" should be true or false, without quotes. It counts as not done now.`);
    });
    else if (!empty(p.steps)) error(name, lineIn('steps'), `${who}: "steps" should be a list, like "steps": [{ "text": "...", "done": false }]. The app shows no steps now.`);

    const v = p.progress;
    if (typeof v === 'string' && Number.isFinite(parseFloat(v))) warn(name, lineIn('progress'), `${who}: write "progress" as a number without quotes: ${parseFloat(v)}.`);
    else if (!empty(v) && typeof v !== 'number') error(name, lineIn('progress'), `${who}: "progress" should be a number from 0 to 100, or null when nobody knows. The app cannot read ${quote(v)}.`);
    else if (v < 0 || v > 100) warn(name, lineIn('progress'), `${who}: "progress" is ${v}. It goes from 0 to 100.`);

    if (typeof p.repo === 'string' && p.repo.trim() && !Board.repoLink(p.repo)) {
      const m = /github\.com[/:]([\w.-]+\/[\w.-]+?)(\.git)?\/?$/.exec(p.repo.trim());
      error(name, lineIn('repo'), `${who}: the app cannot open the repo ${quote(p.repo)}. Write ${m ? `"${m[1]}" or "https://github.com/${m[1]}"` : 'it as "owner/name" or as a full https:// link'}.`);
    }
    if (!empty(p.domain) && !domains.includes(p.domain)) warn(name, lineIn('domain'), `${who}: the domain ${quote(p.domain)} should be one of ${domains.join(', ')}. The front screen guesses where it belongs now.`);
    if (empty(p.updated)) warn(name, line, `${who} has no "updated", so it always counts as current. Write the day somebody last worked on it, like ${new Date().toISOString().slice(0, 10)}.`);
    else if (typeof p.updated === 'string') checkDate(p.updated, name, lineIn('updated'), who);
    if (p.status === 'Blocked' && (empty(p.blocker) || !String(p.blocker).trim())) warn(name, lineIn('blocker'), `${who} is Blocked, but "blocker" does not say what is in the way.`);
  });

  // The robots in the office. Each AI keeps its own entry, so the messages say who made the slip.
  if (!empty(data.agents) && !Array.isArray(data.agents)) error(name, lineOf('agents'), '"agents" should be a list of blocks in [ ]. The office works out what every robot does from the queues and projects now.');
  else (data.agents || []).forEach((a, n) => {
    const at = 'agents.' + n, line = lineOf(at), lineIn = f => lineOf(at + '.' + f) || line;
    if (!isBlock(a)) return error(name, line, `agent ${n + 1} should be a block like { "id": "...", "status": "working", "now": "..." }, but it is ${quote(a)}.`);
    const who = `agent ${n + 1} (${a.name || a.id || 'no name'})`;
    checkId(a, at, who, agents, 'agent');
    for (const f of ['name', 'runsOn', 'office', 'role', 'status', 'now', 'review', 'updated']) checkText(a, at, who, f);
    if (typeof a.office === 'string' && a.office && !Crew.OFFICES.some(o => o.id === a.office)) warn(name, lineIn('office'), `${who}: there is no office ${quote(a.office)}, so it sits where it would without that. The offices are ${Crew.OFFICES.map(o => o.id).join(', ')}.`);
    if (typeof a.status === 'string' && a.status && !Board.AGENT_STATUSES.includes(a.status)) {
      const meant = Board.read({ projects: [], agents: [{ id: 'x', status: a.status }] }).agents[0].status;
      warn(name, lineIn('status'), `${who}: the status ${quote(a.status)} should be ${meant ? `written "${meant}"` : `one of ${Board.AGENT_STATUSES.join(', ')}, or empty to let its queue and projects say it`}.`);
    }
    if (typeof a.updated === 'string') checkDate(a.updated, name, lineIn('updated'), who);
  });

  if (empty(data.queues)) warn(name, 1, `there are no "queues", so every assistant's task list is empty. It should be "queues": ${blankQueues}.`);
  else if (!isBlock(data.queues)) error(name, lineOf('queues'), `"queues" should look like ${blankQueues}. The app shows no tasks now.`);
  else for (const [k, q] of Object.entries(data.queues)) {
    if (!Board.QUEUES.includes(k) && !robots.has(k)) warn(name, lineOf('queues.' + k), `nobody has the queue "${k}", so the app does not show it. It knows ${[...robots].join(', ')}.`);
    if (!Array.isArray(q)) { error(name, lineOf('queues.' + k), `the queue "${k}" should be a list of tasks in [ ]. The app shows none of it now.`); continue; }
    q.forEach((t, n) => {
      const at = `queues.${k}.${n}`, line = lineOf(at);
      if (!isBlock(t)) return error(name, line, `${k} task ${n + 1} should be a block like { "id": "...", "title": "...", "prompt": "..." }, but it is ${quote(t)}.`);
      const who = `${k} task ${n + 1} (${t.title || t.id || 'no title'})`;
      checkId(t, at, who, tasks, 'task');
      for (const f of ['title', 'prompt', 'project', 'status']) checkText(t, at, who, f);
      if (empty(t.title)) error(name, line, `${who} has no "title". Add a short one, it is what the card shows.`);
      if (empty(t.prompt)) error(name, line, `${who} has no "prompt". Add the full text the assistant should get.`);
      if (empty(t.status) || typeof t.status === 'string' && !Board.TASK_STATUSES.includes(t.status)) {
        const meant = asTask({ status: t.status }).status;
        warn(name, lineOf(at + '.status') || line, `${who}: ${t.status ? `the status ${quote(t.status)} should be one of` : 'there is no "status". Pick one of'} ${Board.TASK_STATUSES.join(', ')}. The app reads it as ${meant}${meant === 'queued' ? ', so it may start this task' : ''}.`);
      }
      if (typeof t.project === 'string' && t.project && !ids.has(t.project)) warn(name, lineOf(at + '.project'), `${who} belongs to the project ${quote(t.project)}, but no project has that id.`);
    });
  }
  if (text !== JSON.stringify(data, null, 2) + '\n') warn(name, 0, 'the layout is not what the app writes (2 spaces, one item per line). It works, but the next export will change many lines at once.');
  return `${data.projects.length} projects, ${tasks.size} tasks, ${robots.size} robots`;
}

/* ---------- code ---------- */
// Skips dot folders and downloaded packages.
const filesIn = (dir = '') => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).filter(f => !f.name.startsWith('.') && f.name !== 'node_modules')
  .flatMap(f => f.isDirectory() ? filesIn(dir + f.name + '/') : [dir + f.name]);
const lineAt = (text, index) => text.slice(0, index).split('\n').length;
const all = (text, re) => [...text.matchAll(re)].map(m => Object.assign(m, { line: lineAt(text, m.index) }));

function checkSyntax(files, inPage) {
  for (const f of files) {
    let problem, line;
    if (inPage.has(f)) {   // read the way a <script> is, where import and a loose return are mistakes
      try { new vm.Script(read(f), { filename: f }); } catch (e) { problem = e.message; line = /:(\d+)/.exec(e.stack)?.[1]; }
    } else {
      const r = spawnSync(process.execPath, ['--check', path.join(ROOT, f)], { encoding: 'utf8' });
      if (r.status && !/Invalid package config/.test(r.stderr)) { problem = /^\w*Error: (.*)$/m.exec(r.stderr)?.[1] || r.stderr; line = /:(\d+)\n/.exec(r.stderr)?.[1]; }   // a broken package.json is reported by itself
    }
    if (problem) error(f, line, `the code cannot be read, so nothing in this file runs: ${problem}`);
  }
}

/* ---------- the page and its offline copy ---------- */
const isLocal = url => !/^([a-z][a-z\d+.-]*:|\/\/|#)/i.test(url);
const fileOf = url => decodeURI(url.split(/[?#]/)[0]).replace(/^\.\//, '') || 'index.html';
// "/file" is the top of the site. On GitHub Pages this app lives in a folder, so that is not ours.
const slash = (url, file, line) => /^\/(?!\/)/.test(url) && (error(file, line, `"${url}" starts with a slash, which breaks at ${BASES[0]}. Write "${url.replace(/^\/+/, '') || './'}".`), true);
const blank = s => s.replace(/[^\n]/g, ' ');   // hides something without moving the lines after it

function checkHTML(html) {
  const ids = new Map();
  for (const m of all(html, /\sid=(["'])(.*?)\1/g)) ids.has(m[2]) ? error('index.html', m.line, `the id "${m[2]}" is used twice (also on line ${ids.get(m[2])}). Only the first one works.`) : ids.set(m[2], m.line);
  // The page's own security rule blocks code that is written straight into it, so that would silently do nothing.
  for (const m of all(html, /<script(?![^>]*\ssrc=)[^>]*>|<[a-z][^>]*\son[a-z]+=["']/gi)) error('index.html', m.line, 'code written inside the page is blocked by its security rule. Put it in one of the scripts.');
  // One } too few, or a tag that is never closed, spoils everything after it.
  for (const m of all(html, /<style[^>]*>([^]*?)<\/style>/g)) { const n = c => m[1].split(c).length - 1; if (n('{') !== n('}')) error('index.html', m.line, `the styles that start here have ${n('{')} { but ${n('}')} }. Every { needs its }.`); }
  const open = [];
  for (const m of all(html.replace(/<(style|script)[^>]*>[^]*?<\/\1>/g, blank), /<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/?)>/gi)) {
    const tag = m[2].toLowerCase(); if (m[4] || /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/.test(tag)) continue;
    if (!m[1]) { open.push({ tag, line: m.line }); continue; }
    while (open.length && open.at(-1).tag !== tag && /^(li|p|option|td|th|tr|dt|dd)$/.test(open.at(-1).tag)) open.pop();   // these may stay open
    const last = open.pop(); if (last?.tag === tag) continue;
    error('index.html', m.line, last ? `</${tag}> closes nothing here, because the <${last.tag}> on line ${last.line} is still open.` : `</${tag}> closes nothing, its start is missing.`); break;
  }
  return ids;
}

function checkPage() {
  const app = read('app.js'), sw = read('sw.js'), html = read('index.html').replace(/<!--[^]*?-->/g, blank);
  const ids = checkHTML(html), local = tag => all(html, new RegExp(`<${tag}[^>]*?\\s(?:src|href)=(["'])(.*?)\\1`, 'g')).map(m => fileOf(m[2])).filter(f => isLocal(f) && exists(f));
  const scripts = local('script').filter(f => !f.endsWith('.min.js')).map(f => [f, read(f)]);
  // Every id that the code asks for. The code also makes a few elements of its own.
  const made = new Set(scripts.flatMap(([, code]) => all(code, /\sid="([\w-]+)"/g).map(m => m[1])));
  for (const [f, code] of scripts) {
    const missing = new Map();
    const asked = [...all(code, /\$\(\s*(['"`])([\w-]+)\1\s*\)/g).map(m => [m[2], m.line]), ...all(code, /querySelector(?:All)?\(\s*(['"`])(.*?)\1/g).flatMap(m => [...m[2].matchAll(/#([A-Za-z][\w-]*)/g)].map(i => [i[1], m.line]))];
    for (const [id, line] of asked) if (!ids.has(id) && !made.has(id) && !missing.has(id)) missing.set(id, line);
    for (const [id, line] of missing) error(f, line, `uses "${id}", but nothing in index.html has id="${id}".`);
  }

  const needed = new Set();   // what the page loads, so what the offline copy needs as well
  const need = (url, file, line) => { if (!isLocal(url) || slash(url, file, line)) return; if (exists(fileOf(url))) needed.add(fileOf(url)); else error(file, line, `the file "${url}" is missing.`); };
  for (const m of all(html, /\s(?:src|href)=(["'])(.*?)\1/g)) {
    if (m[2].startsWith('#') && m[2].length > 1 && !ids.has(m[2].slice(1))) error('index.html', m.line, `the link "${m[2]}" goes to a part of the page that is not there.`);
    need(m[2], 'index.html', m.line);
  }
  // Styles are read the same way: one { too many spoils the rest of the file, and a font or picture has to be there.
  for (const f of local('link').filter(f => f.endsWith('.css'))) {
    const css = read(f).replace(/\/\*[^]*?\*\//g, blank); let deep = 0, line = 1;
    for (const c of css) { if (c === '\n') line++; else if (c === '{') deep++; else if (c === '}' && --deep < 0) break; }
    if (deep) error(f, deep < 0 ? line : 0, deep < 0 ? 'this } closes nothing, so the styles after it are read wrongly.' : `${deep} { never closed. Every { needs its }.`);
    for (const m of all(css, /url\(\s*(["']?)([^"')]+)\1\s*\)/g)) need(m[2], f, m.line);
  }
  for (const [f, code] of scripts) {
    for (const m of all(code, /\bfetch\(\s*(['"`])([^'"`$]+)\1/g)) need(m[2], f, m.line);
    for (const m of all(code, /\b(?:register|getJSON|importScripts)\(\s*['"`]([^'"`]+)|\s(?:src|href)=["']([^"']+)/g)) slash(m[1] || m[2], f, m.line);
  }
  for (const f of checkManifest()) needed.add(f);
  needed.delete('sw.js');   // the browser looks after this one itself, see below

  // The service worker keeps a list of files for offline use: the one with index.html in it.
  const m = /\[([^[\]]*(['"`])(?:\.\/)?index\.html\2[^[\]]*)\]/.exec(sw);
  if (!m) error('sw.js', 0, 'the list of files to keep for offline use is missing (the one with "index.html" in it).');
  else {
    const line = lineAt(sw, m.index), kept = [...m[1].matchAll(/(['"`])(.*?)\1/g)].map(x => x[2]);
    for (const url of kept) if (!slash(url, 'sw.js', line) && isLocal(url) && !exists(fileOf(url))) error('sw.js', line, `the file "${url}" is missing. One missing file stops the whole offline copy.`);
    // The app reads sw.js to see if there is a new version. A saved copy would always say there is none.
    if (kept.map(fileOf).includes('sw.js')) error('sw.js', line, 'take "sw.js" out of the list of files kept for offline use, or phones may not notice a new version.');
    for (const f of needed) if (!kept.map(fileOf).includes(f)) error('sw.js', line, `"${f}" is not in the list of files kept for offline use, so the page is incomplete without a connection. Add '${f}'.`);
  }
  // The deploy replaces this marker with the real version, which is how phones notice that the app has changed.
  for (const f of ['sw.js', 'index.html']) { const n = read(f).split('cc-dev').length - 1; if (n !== 1) error(f, 0, `the version marker cc-dev ${n ? `is in this file ${n} times` : 'is not in this file'}. It should be there exactly once, for the deploy to replace.`); }

  // Every outside address the app asks, without the ?part and with fixed values such as \${REPO} filled in.
  const fixed = Object.fromEntries(all(app, /\bconst (\w+) = (['"])([^'"]*)\2/g).map(x => [x[1], x[3]]));
  const outside = all(app, /\b(?:getJSON|fetch)\(\s*['"`](https:\/\/[^'"`?]+)/g).map(x => { const url = x[1].replace(/\$\{(\w+)\}/g, (whole, name) => fixed[name] ?? whole); return { url, host: url.split('/')[2], line: x.line }; });
  const csp = /http-equiv=["']Content-Security-Policy["'][^>]*?content="([^"]*)"/i.exec(html)?.[1];
  if (!csp) error('index.html', 0, 'the Content-Security-Policy line is missing. It keeps the page from running code from elsewhere.');
  else {
    const allowed = (/(?:connect|default)-src([^;]*)/.exec(csp.replace(/default-src[^;]*;(?=.*connect-src)/, ''))?.[1] || '').split(/\s+/);
    for (const { host, line } of outside) if (!allowed.includes('https://' + host)) error('index.html', 0, `app.js (line ${line}) asks https://${host}, but the page's security rule does not allow it. Add https://${host} to connect-src.`);
    // The companies whose AI can answer when you saved a key for it (see ai.js).
    for (const [f, code] of scripts) for (const m of all(code, /\bhost:\s*(['"])([\w.-]+)\1/g)) if (!allowed.includes('https://' + m[2])) error('index.html', 0, `${f} (line ${m.line}) asks https://${m[2]}, but the page's security rule does not allow it. Add https://${m[2]} to connect-src.`);
  }
  return outside;
}

function checkManifest() {
  const json = readJSON('manifest.json'); if (!json) return [];
  const { data: m, lineOf } = json, files = [], sizes = new Set(), bad = (field, text) => error('manifest.json', lineOf(field) || 1, text);
  for (const f of ['name', 'start_url', 'scope', 'display']) if (!m[f]) bad(f, `"${f}" is missing. Phones need it to install the app.`);
  for (const f of ['start_url', 'scope']) if (m[f] && !slash(m[f], 'manifest.json', lineOf(f)))
    for (const base of BASES) if (!new URL(m[f], base + 'manifest.json').href.startsWith(base)) bad(f, `"${f}" (${m[f]}) leads outside the app's folder at ${base}. Write "./".`);
  (Array.isArray(m.icons) ? m.icons : []).forEach((icon, n) => {
    const at = 'icons.' + n; if (!icon?.src) return bad(at, `icon ${n + 1} has no "src".`);
    if (slash(icon.src, 'manifest.json', lineOf(at)) || !isLocal(icon.src)) return;
    if (!exists(fileOf(icon.src))) return bad(at, `the icon "${icon.src}" is missing.`);
    files.push(fileOf(icon.src));
    const b = fs.readFileSync(path.join(ROOT, fileOf(icon.src)));
    if (b.toString('latin1', 1, 4) !== 'PNG' || b.toString('latin1', 12, 16) !== 'IHDR') return bad(at, `"${icon.src}" is not a PNG picture.`);
    const real = b.readUInt32BE(16) + 'x' + b.readUInt32BE(20);   // the width and height that are written in the picture itself
    if (icon.sizes !== real) bad(at, `"${icon.src}" is really ${real}, but "sizes" says ${icon.sizes}.`);
    sizes.add(real);
  });
  for (const s of ['192x192', '512x512']) if (!sizes.has(s)) bad('icons', `there is no ${s} icon. Phones need one to install the app.`);
  return files;
}

/* ---------- the desktop app ---------- */
function checkDesktop(outside) {
  const app = read('app.js'), web = read('web.js'), main = read('desktop/main.js'), preload = read('desktop/preload.js');
  const offers = (code, name) => new RegExp(`(^|[\\s,{])${name}\\s*[:(]`, 'm').test(code), named = (code, s) => ['"', "'", '`'].some(q => code.includes(q + s + q));
  // What app.js asks of the app around it. cc.x?.() copes with x not being there, and cc.web is the flag that tells the two apart.
  const uses = new Map(all(app, /\bcc\??\.(\w+)(\?\.)?/g).filter(m => !m[2] && m[1] !== 'web').map(m => [m[1], m.line]));
  for (const [name, line] of uses) {
    if (!offers(preload, name)) error('desktop/preload.js', 0, `app.js (line ${line}) uses cc.${name}, but the desktop app does not offer it.`);
    if (!offers(web, name) && name !== 'sendToPanel') error('web.js', 0, `app.js (line ${line}) uses cc.${name}, but the phone version does not offer it.`);   // a phone has no side panel to type into
  }
  for (const m of all(preload, /\binvoke\(\s*(['"`])(.+?)\1/g)) if (!new RegExp(`\\bhandle\\(\\s*['"\`]${m[2]}['"\`]`).test(main)) error('desktop/preload.js', m.line, `asks main.js for "${m[2]}", but main.js has no ipcMain.handle("${m[2]}").`);
  const page = /loadFile\(\s*path\.join\(\s*__dirname\s*,([^)]*)\)/.exec(main), file = page && path.join('desktop', ...[...page[1].matchAll(/(['"`])(.*?)\1/g)].map(x => x[2]));
  if (!file || !exists(file)) error('desktop/main.js', page ? lineAt(main, page.index) : 0, file ? `the window opens "${file}", which is missing.` : 'cannot find which page the window opens (loadFile with path.join).');
  // It allows some hosts completely, and of others only one exact address.
  for (const { host, url, line } of outside) if (!named(main, host) && !named(main, url)) error('desktop/main.js', 0, `app.js (line ${line}) asks ${url}, but the desktop app blocks that address. Add it to what the dashboard may fetch.`);
  const pkg = readJSON('desktop/package.json');
  if (pkg && !exists(path.join('desktop', pkg.data.main || 'index.js'))) error('desktop/package.json', pkg.lineOf('main') || 1, `"main" is ${quote(pkg.data.main)}, which is missing.`);
}

/* ---------- run ---------- */
const only = process.argv[2], good = [];
if (only) good.push(part(only, () => checkBoard(path.resolve(only), only)));
else {
  good.push(part('projects.json', () => checkBoard('projects.json')));
  part('index.html', () => {
    const files = filesIn().filter(f => /\.[cm]?js$/.test(f)); good.push(files.length + ' code files');
    checkSyntax(files, new Set(['sw.js', ...all(read('index.html'), /<script[^>]*\ssrc=(["'])(.*?)\1/g).map(m => fileOf(m[2]))]));
  });
  const outside = part('index.html', checkPage) || [];
  part('desktop', () => checkDesktop(outside));
}
const n = k => `${count[k]} ${k}${count[k] === 1 ? '' : 's'}`;
console.log(count.error ? `\nNot ready to publish: ${n('error')} to fix${count.warning ? ', and ' + n('warning') : ''}.` : `${count.warning ? '\n' : ''}Ready to publish (${good.filter(Boolean).join(', ')}). ${count.warning ? n('warning') + ' to look at' : 'Nothing to fix'}.`);
process.exitCode = count.error ? 1 : 0;
