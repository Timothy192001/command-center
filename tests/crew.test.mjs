// Tests for the AI City and the front screen (crew.js): what each robot is doing, what needs Timothy
// first, and what the six domains and the SYSTEMS panel say.   node --test tests/crew.test.mjs
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), Board = require('../board.js'), Crew = require('../crew.js');
const { ok, equal, deepEqual, match, doesNotMatch } = assert;

const steps = (...names) => names.map(n => ({ text: n.replace(/^x /, ''), done: n.startsWith('x ') }));
const project = (id, more = {}) => ({ id, name: id[0].toUpperCase() + id.slice(1), status: 'Queued', owners: [], ...more });
const task = (id, status = 'queued', more = {}) => ({ id, title: 'Title of ' + id, prompt: 'Prompt of ' + id, status, ...more });
// The day it is in here. A project counts as current for four days after it was worked on, so nothing in this file may ask what day it really is.
const NOW = new Date(2026, 11, 22, 12), ago = days => Board.today(new Date(2026, 11, 22 - days));
// The world as app.js hands it over: the board as read, as shown, and this device's own copy of the queues.
const world = (file, change = () => {}) => {
  const shared = Board.read({ projects: [], ...file }), queues = Object.fromEntries(Board.QUEUES.map(k => [k, Board.syncTasks([], shared.queues[k])]));
  const w = { shared, projects: Crew.projects({ shared, mine: Board.blank(), queues }, NOW), queues }; change(w); return w;
};
const robot = (file, id, change) => Crew.robots(world(file, change)).find(r => r.id === id);
const REAL = JSON.parse(fs.readFileSync(new URL('../projects.json', import.meta.url), 'utf8'));

describe('the AI City: what each robot is doing', () => {
  test('all ten of Timothy\u2019s AIs have a desk, in the same order, with a name and a colour of their own', () => {
    const crew = Crew.robots(world(REAL));
    deepEqual(crew.slice(0, 10).map(r => r.id), ['jarvis', 'claude', 'chatgpt', 'real-estate-leads', 'marketplace-flipper', 'kalshi-forecaster', 'quant', 'trade-research', 'sermon-builder', 'ai-study-coach']);
    ok(crew.slice(0, 10).every(r => r.role)); for (const r of crew) { ok(r.name && r.short, r.id); match(r.color, /^#[0-9a-f]{6}$/); ok(['working', 'review', 'standby'].includes(r.state), r.id); ok(r.line, r.id); }
    equal(new Set(crew.slice(0, 10).map(r => r.color)).size, 10);      // one that an assistant adds later may share a colour
    // An old copy of the board, saved before there was an agents list, still fills the office.
    const w = world(REAL); delete w.shared.agents; delete w.shared.crewQueues;
    equal(Crew.robots(w).length, 10);
  });

  test('a task that is running makes its robot type, and it says which one', () => {
    const file = { projects: [project('forge', { steps: steps('x A', 'B') })], queues: { claude: [task('c1', 'working', { project: 'forge' }), task('c2', 'working'), task('c3')] } };
    const r = robot(file, 'claude');
    deepEqual([r.state, r.beacon, r.doing, r.line], ['working', false, 'Title of c1', 'Title of c1 (+1 more)']);
    deepEqual(r.project, { id: 'forge', name: 'Forge', pct: 50 });
    deepEqual([r.live.length, r.next.length, r.done], [2, 1, 0]);
  });

  test('only a queue: calm standby, with what comes next', () => {
    const r = robot({ queues: { jarvis: [task('j1'), task('j2')] } }, 'jarvis');
    deepEqual([r.state, r.beacon, r.silent, r.line], ['standby', false, false, 'Ready. Next up: Title of j1']);
  });

  test('something in review lights the beacon, also while the robot works on something else', () => {
    const waits = robot({ queues: { chatgpt: [task('g1', 'review'), task('g2')] } }, 'chatgpt');
    deepEqual([waits.state, waits.beacon, waits.line], ['review', true, 'Waiting on you: Title of g1']);
    const both = robot({ queues: { chatgpt: [task('g1', 'review'), task('g2', 'working')] } }, 'chatgpt');
    deepEqual([both.state, both.beacon, both.doing], ['working', true, 'Title of g2']);
  });

  test('a blocked project, or one that needs a review, waits on Timothy at the desks of its owners', () => {
    const file = { projects: [project('war', { status: 'Blocked', blocker: 'Needs a playtest', owners: ['Timothy', 'ChatGPT'] }), project('house', { status: 'needs review', next: 'Approve the photos', owners: ['Real Estate Leads'] })] };
    const crew = Object.fromEntries(Crew.robots(world(file)).map(r => [r.id, r]));
    deepEqual([crew.chatgpt.state, crew.chatgpt.review.map(x => x.text)], ['review', ['War: Needs a playtest']]);
    deepEqual([crew['real-estate-leads'].state, crew['real-estate-leads'].line], ['review', 'Waiting on you: House: Approve the photos']);
    deepEqual([crew.claude.state, crew.claude.beacon], ['standby', false]);
  });

  test('a project under way is the work of its only AI, and of nobody in particular when there are two', () => {
    const one = { projects: [project('study', { status: 'In Progress', owners: ['ChatGPT', 'Timothy'], next: 'Conflict UI' })] };
    deepEqual([robot(one, 'chatgpt').state, robot(one, 'chatgpt').doing, robot(one, 'chatgpt').project.name], ['working', 'Conflict UI', 'Study']);
    const two = { projects: [project('duel', { status: 'In Progress', owners: ['ChatGPT', 'Claude Max'] })] };
    deepEqual(['chatgpt', 'claude'].map(id => robot(two, id).state), ['standby', 'standby']);
  });

  test('what an AI says about itself counts, and nobody has to guess', () => {
    const says = (agent, more) => robot({ agents: [{ id: 'quant', ...agent }], ...more }, 'quant');
    deepEqual([says({ status: 'working', now: 'Backtesting' }).state, says({ status: 'working', now: 'Backtesting' }).line], ['working', 'Backtesting']);
    deepEqual([says({ status: 'review', review: 'Pick a model' }).beacon, says({ status: 'review', review: 'Pick a model' }).line], [true, 'Waiting on you: Pick a model']);
    equal(says({ status: 'review' }).line, 'Waiting on you: something to review');
    equal(says({ status: 'standby', updated: '2026-12-21' }).line, 'On standby.');
    // Written the way people write it.
    for (const s of ['Working', 'in progress', 'BUSY', 'running']) equal(says({ status: s }).state, 'working', s);
    for (const s of ['needs review', 'Waiting on review', 'blocked']) equal(says({ status: s }).state, 'review', s);
    for (const s of ['idle', 'stand-by', 'paused', '', null, 'dancing', 'constructor']) equal(says({ status: s }).state, 'standby', String(s));
    // It says standby, so a task it forgot to tick off does not make it type.
    equal(says({ status: 'standby' }, { queues: { quant: [task('q1', 'working')] } }).state, 'standby');
    equal(says({ status: '' }, { queues: { quant: [task('q1', 'working')] } }).state, 'working');
  });

  test('work started on this device counts, whatever the board says', () => {
    const file = { agents: [{ id: 'claude', status: 'standby' }], queues: { claude: [task('c1')] } };
    equal(robot(file, 'claude').state, 'standby');
    equal(robot(file, 'claude', w => { w.queues.claude[0].s = 'working'; }).state, 'working');
    equal(robot(file, 'claude', w => { w.queues.claude[0].s = 'working'; }).doing, 'Title of c1');
  });

  test('an AI that has posted nothing is on standby and says so, instead of pretending to work', () => {
    const r = robot({ agents: [{ id: 'sermon-builder', status: 'standby' }] }, 'sermon-builder');
    deepEqual([r.state, r.beacon, r.silent, r.line], ['standby', false, true, 'On standby. No status posted yet.']);
  });

  test('a new AI on the board gets a desk too', () => {
    const crew = Crew.robots(world({ agents: [{ id: 'chef', name: 'Dinner Chef', status: 'working', now: 'Chopping' }] }));
    equal(crew.length, 11);
    deepEqual([crew[10].name, crew[10].state, crew[10].line], ['Dinner Chef', 'working', 'Chopping']);
    ok(crew[10].color && crew[10].short);
  });

  test('odd ids: an AI, a queue, a project or a domain called like something every object in JavaScript already has', () => {
    for (const id of ['constructor', 'Constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', '2048']) {
      const w = world({ projects: [project('p1', { id, domain: id, owners: [id] })], agents: [{ id, status: 'working', now: 'Testing' }], queues: { [id]: [task('t1', 'working', { project: id })] } });
      const crew = Crew.robots(w); equal(crew.length, 11, id); equal(crew[10].line, 'Title of t1', 'it is found with its own queue: ' + id); ok(Crew.howToPost(crew[10]).includes(crew[10].id));
      equal(Crew.domains(w, crew).length, 6, id); equal(Object.values(Crew.triage(w)).flat().length >= 0, true, id);
    }
  });

  test('owners are recognised by any name they go by', () => {
    for (const [name, id] of [['Grok', 'jarvis'], ['Jarvis', 'jarvis'], ['Claude', 'claude'], ['Codex', 'chatgpt'], ['Astro', 'chatgpt'], ['Kalshi Forecaster', 'kalshi-forecaster'], ['Timothy', ''], ['Uncle Bob', '']]) equal(Crew.robotOf(name), id, name);
  });
});

describe('the three headquarters', () => {
  const offices = file => Crew.offices(Crew.robots(world(file))), who = list => Object.fromEntries(list.map(o => [o.id, o.robots.map(r => r.id)]));
  test('ChatGPT, Claude and Grok: everybody of the real board sits in exactly one of them, and the one who leads it comes first', () => {
    const list = offices(REAL), crew = Crew.robots(world(REAL)); deepEqual(list.map(o => [o.id, o.label, o.robots[0].id]), [['chatgpt', 'CHATGPT HQ', 'chatgpt'], ['claude', 'CLAUDE HQ', 'claude'], ['grok', 'GROK HQ', 'jarvis']]);
    deepEqual(list.flatMap(o => o.robots.map(r => r.id)).sort(), crew.map(r => r.id).sort()); for (const o of list) for (const r of o.robots) equal(r.office, o.id);
  });
  test('without a word on the board everybody has a desk of their own already', () => {
    deepEqual(who(offices({ projects: [] })), { chatgpt: ['chatgpt', 'sermon-builder', 'ai-study-coach'], claude: ['claude', 'quant', 'trade-research'], grok: ['jarvis', 'real-estate-leads', 'marketplace-flipper', 'kalshi-forecaster'] });
  });
  test('the board can move a desk: with the AI a robot runs on, or by naming the office, which counts more', () => {
    const at = more => robot({ projects: [], agents: [{ id: 'quant', ...more }] }, 'quant').office;
    equal(at({}), 'claude'); equal(at({ runsOn: 'Grok' }), 'grok'); equal(at({ runsOn: 'ChatGPT' }), 'chatgpt'); equal(at({ office: 'chatgpt', runsOn: 'Grok' }), 'chatgpt'); equal(at({ office: 'the roof' }), 'claude');
  });
  test('somebody new gets a desk too', () => {
    const at = more => robot({ projects: [], agents: [{ id: 'new-one', name: 'New One', ...more }] }, 'new-one').office;
    equal(at({ runsOn: 'Claude' }), 'claude'); ok(Crew.OFFICES.some(o => o.id === at({})));
  });
  test('the sign says who works and who needs Timothy, and an office where nothing happens says so', () => {
    const list = offices({ projects: [], queues: { claude: [task('a', 'working')], chatgpt: [task('b', 'review')] } }), line = id => list.find(o => o.id === id).line;
    match(line('claude'), /1 working/); match(line('chatgpt'), /1 needs you/); match(line('grok'), /standby/);
  });
  test('an office without anybody in it is not there', () => { const crew = Crew.robots(world({ projects: [] })).filter(r => r.office !== 'claude'); deepEqual(Crew.offices(crew).map(o => o.id), ['chatgpt', 'grok']); deepEqual(Crew.offices([]), []); });
});

describe('triage: what to look at first', () => {
  const names = list => list.map(x => x.title);
  test('every project is in one place at most, and none that is under way is left out', () => {
    const w = world(REAL), t = Crew.triage(w), all = [...t.review, ...t.running, ...t.ready].filter(x => x.kind === 'project').map(x => x.id);
    equal(new Set(all).size, all.length);
    // "Paused" is allowed too, and is not under way. Neither is what is completed, or what nobody has touched for days.
    for (const p of w.projects) if (Board.STATUSES.includes(p.status) && p.status !== 'Queued' && p.current && !p.completed) ok(all.includes(p.id), p.id);
  });

  test('needs my review: blocked, asked for, in review, or changed on two sides', () => {
    const file = {
      projects: [project('war', { status: 'Blocked', blocker: 'Playtest' }), project('site', { status: 'Needs Review', next: 'Look at the photos' }), project('calm', { status: 'In Progress' })],
      agents: [{ id: 'quant', status: 'review', review: 'Pick a model' }], queues: { claude: [task('c1', 'review')] },
    };
    const w = world(file, w => { w.projects = w.projects.map(p => p.id === 'calm' ? { ...p, clash: ['next'] } : p); }), { review, running } = Crew.triage(w);
    deepEqual(review.map(x => [x.kind, x.title, x.why]), [
      ['project', 'Calm', 'Changed here and on the shared board. Pick which one counts.'], ['project', 'War', 'Playtest'], ['project', 'Site', 'Look at the photos'],
      ['task', 'Title of c1', 'Claude Max wants you to look at this'], ['robot', 'Quant', 'Pick a model'],
    ]);
    deepEqual(running, []);
  });

  test('ready to ship: said so, or only putting it out is left', () => {
    const at = (status, list, more) => names(Crew.triage(world({ projects: [project('x', { status, steps: steps(...list), ...more })] })).ready);
    deepEqual(at('Ready to Ship', []), ['X']);
    deepEqual(at('Automated', ['x Video made', 'Video posted on YouTube']), ['X']);
    deepEqual(at('In Progress', ['x Built', 'Goes live', 'Released']), ['X']);
    deepEqual(at('In Progress', ['x Built', 'Tested', 'Released']), [], 'something else is left');
    deepEqual(at('In Progress', ['Released']), [], 'nothing is made yet');
    deepEqual(at('Active', ['x Built', 'x Released']), [], 'it is out already');
    deepEqual(at('In Progress', ['x Built', 'Released'], { blocker: 'No account' }), [], 'something is in the way');
    deepEqual(at('Queued', ['x Built', 'Released']), []);
  });

  test('running now: what somebody is working on comes first, and work without a project is there too', () => {
    const { running } = Crew.triage(world({
      projects: [project('a', { status: 'Active' }), project('b', { status: 'In Progress', next: 'Paint' }), project('c', { status: 'In Progress' }), project('d')],
      queues: { claude: [task('c1', 'working', { project: 'c' }), task('c2', 'working')] },
    }));
    deepEqual(running.map(x => [x.title, x.why, x.live]), [['C', 'Title of c1', 1], ['Title of c2', 'Claude Max', 1], ['A', 'No next step set', 0], ['B', 'Paint', 0]]);
  });
});

describe('current, older and completed projects', () => {
  const byId = (file, id, change) => world(file, change).projects.find(p => p.id === id);

  test('each project says when it was last worked on, whether that is current, and whether it is completed', () => {
    const p = project('x', { updated: ago(4), status: 'Done' });
    deepEqual(['worked', 'current', 'completed'].map(k => byId({ projects: [p] }, 'x')[k]), [+new Date(2026, 11, 18), true, true]);
    deepEqual(['worked', 'current', 'completed'].map(k => byId({ projects: [project('x', { updated: ago(5) })] }, 'x')[k]), [+new Date(2026, 11, 17), false, false]);
    deepEqual(['worked', 'current'].map(k => byId({ projects: [project('x')] }, 'x')[k]), [0, true], 'nobody has said when');
    ok(byId({ projects: [project('x', { updated: ago(30) })], queues: { 'sermon-builder': [task('s1', 'working', { project: 'x' })] } }, 'x').current, 'also when it is a robot of its own that works on it');
  });

  test('a task sent or finished on this device counts for its project, and only here', () => {
    const file = { projects: [project('x', { updated: ago(9) }), project('y', { updated: ago(9) })], queues: { claude: [task('c1', 'done', { project: 'x' })], jarvis: [task('j1', 'done', { project: 'y' })] } };
    const shared = Board.read(file), queues = Object.fromEntries(Board.QUEUES.map(k => [k, Board.syncTasks([], shared.queues[k])]));
    const seen = () => Crew.projects({ shared, mine: Board.blank(), queues }, NOW).map(p => p.current);
    deepEqual(seen(), [false, false]);
    Object.assign(queues.claude[0], { started: +NOW - 3 * 864e5, finished: +NOW - 2 * 864e5 }); deepEqual(seen(), [true, false]);
  });

  test('what nobody has touched for days is not running, and lights no badge', () => {
    const old = { projects: [project('forge', { status: 'In Progress', owners: ['Claude'], next: 'Paint', updated: ago(5), domain: 'game-forge' })] }, fresh = { projects: [{ ...old.projects[0], updated: ago(4) }] };
    const seen = file => { const w = world(file), crew = Crew.robots(w), t = Crew.triage(w, crew), d = Crew.domains(w, crew, t).find(d => d.id === 'game-forge'); return [crew.find(r => r.id === 'claude').state, t.running.length, d.live, d.badge]; };
    deepEqual(seen(fresh), ['working', 1, 1, 'LIVE']); deepEqual(seen(old), ['standby', 0, 0, 'STANDBY']);
    // A job on it changes that at once: it is under way again.
    deepEqual(seen({ ...old, queues: { claude: [task('c1', 'working', { project: 'forge' })] } }), ['working', 1, 1, 'LIVE']);
    const w = world(old), panel = Crew.systems({ crew: Crew.robots(w), domains: Crew.domains(w) }).find(s => s.name === 'game forge');
    deepEqual([panel.badge, panel.note], ['STANDBY', Crew.QUIET]); equal(Crew.QUIET, `Nothing in the last ${Board.CURRENT_DAYS} days`);
  });

  test('what waits for Timothy or is ready stays in view however old it is, below what is current', () => {
    const t = Crew.triage(world({ projects: [
      project('a', { status: 'Blocked', blocker: 'Playtest', updated: ago(40) }), project('b', { status: 'Needs Review', next: 'Look', updated: ago(1) }),
      project('c', { status: 'Ready to Ship', updated: ago(40) }), project('d', { status: 'Ready to Ship', updated: ago(1) }), project('e', { status: 'Active', updated: ago(40) }),
    ] }));
    deepEqual([t.review, t.ready, t.running].map(list => list.map(x => x.id).join('')), ['ba', 'dc', '']);
  });

  test('a completed project is nobody\u2019s work any more, unless a job is still running on it', () => {
    const done = { status: 'In Progress', owners: ['Claude'], updated: ago(0), steps: steps('x Built', 'x Released'), domain: 'game-forge' };
    for (const more of [done, { ...done, status: 'Done', steps: steps('x Built', 'Released') }]) {
      const w = world({ projects: [project('forge', more)] }), crew = Crew.robots(w), t = Crew.triage(w, crew);
      equal(crew.find(r => r.id === 'claude').state, 'standby'); deepEqual([t.review, t.running, t.ready], [[], [], []]); equal(Crew.domains(w, crew, t)[0].badge, 'STANDBY');
    }
    const busy = Crew.triage(world({ projects: [project('forge', done)], queues: { claude: [task('c1', 'working', { project: 'forge' })] } })); deepEqual(busy.running.map(x => [x.id, x.why]), [['forge', 'Title of c1']]);
  });

  test('robots and domains name the current ones first', () => {
    const w = world({ projects: ['a', 'b', 'c', 'd'].map((id, i) => project(id, { owners: ['Claude'], updated: ago(i % 2 ? 1 : 9), domain: 'comm' })) }), ids = list => list.map(p => p.id).join('');
    equal(ids(Crew.robots(w).find(r => r.id === 'claude').projects), 'bdac'); equal(ids(Crew.domains(w).find(d => d.id === 'comm').projects), 'bdac');
    equal(ids(w.projects), 'abcd', 'the board itself keeps its order');
  });
});

describe('the six domains on the front screen', () => {
  const by = (file, change) => Object.fromEntries(Crew.domains(world(file, change)).map(d => [d.id, d]));
  test('they are the ones Timothy asked for', () => {
    deepEqual(Crew.DOMAINS.map(d => [d.label, d.sub]), [
      ['GAME FORGE', 'elemental bastions \u00b7 v68'], ['REAL ESTATE', 'leads \u00b7 listings \u00b7 site'], ['TRADING DESK', 'kalshi \u00b7 quant \u00b7 research'],
      ['MEMORY CORTEX', 'notes \u00b7 skills \u00b7 briefs'], ['CONTENT STUDIO', 'bible \u00b7 math \u00b7 reels'], ['COMM', 'mail \u00b7 messages \u00b7 voice'],
    ]);
  });

  test('every project on the real board is in exactly one of them', () => {
    const d = Object.values(by(REAL)), all = d.flatMap(x => x.projects.map(p => p.id));
    deepEqual([...all].sort(), REAL.projects.map(p => p.id).sort());
  });

  test('a project says where it goes, and one that does not is placed by its words', () => {
    const at = p => Crew.domainOf(Board.read({ projects: [p] }).projects[0]);
    equal(at({ name: 'Bible Trivia Game', domain: 'content-studio' }), 'content-studio');
    equal(at({ name: 'Bible Trivia Game' }), 'game-forge');
    equal(at({ name: 'Beach house listing' }), 'real-estate');
    equal(at({ name: 'Swing trading journal' }), 'trading-desk');
    equal(at({ name: 'Podcast season 2' }), 'content-studio');
    equal(at({ name: 'Inbox clean-up' }), 'comm');
    equal(at({ name: 'Plan B', notes: 'A Roblox idea' }), 'game-forge');
    equal(at({ name: 'Something else', domain: 'nowhere' }), 'memory-cortex');
  });

  test('a domain has its projects, their tasks and the robots that work there', () => {
    const d = by({
      projects: [project('war', { name: 'Phone War', owners: ['Claude Max'], status: 'Active' })],
      agents: [{ id: 'quant', status: 'working', now: 'Backtesting' }],
      queues: { claude: [task('c1', 'done', { project: 'war' }), task('c2', 'queued', { project: 'war' }), task('c3', 'working', { project: 'war' })], quant: [task('q1')] },
    }, w => { w.waiting = { comm: 2 }; });
    deepEqual(d['game-forge'].tasks.map(t => [t.id, t.robot]), [['c3', 'claude'], ['c2', 'claude']]);
    deepEqual(d['game-forge'].robots.map(r => r.id), ['claude']);
    deepEqual(d['trading-desk'].robots.map(r => r.id), ['marketplace-flipper', 'kalshi-forecaster', 'quant', 'trade-research']);
    deepEqual(d['trading-desk'].tasks.map(t => t.id), ['q1']);
    deepEqual(Object.values(d).map(x => [x.id, x.live, x.badge]), [
      ['game-forge', 1, 'LIVE'], ['real-estate', 0, 'STANDBY'], ['trading-desk', 1, 'LIVE'], ['memory-cortex', 0, 'STANDBY'], ['content-studio', 0, 'STANDBY'], ['comm', 0, 'ON CALL'],
    ]);
  });
});

describe('the SYSTEMS panel', () => {
  const NAMES = ['wake word', 'speech in', 'jarvis voice', 'claude max', 'game forge', 'projects board', 'real estate', 'trading desk', 'ai city', 'offline cache'];
  const panel = (file, facts) => { const w = world(file), crew = Crew.robots(w); return Object.fromEntries(Crew.systems({ crew, domains: Crew.domains(w, crew), ...facts }).map(s => [s.name, s])); };

  test('ten systems, each with one of three badges and a word of explanation', () => {
    for (const facts of [{}, { board: { from: 'GitHub' }, wake: 'on', speech: 'yes', voice: 'british', offline: 'saved' }]) {
      const s = panel(REAL, facts);
      deepEqual(Object.keys(s), NAMES);
      for (const x of Object.values(s)) { ok(['LIVE', 'ON CALL', 'STANDBY'].includes(x.badge), x.name); ok(x.note, x.name); doesNotMatch(x.note, /undefined|NaN|null/); }
    }
  });

  test('a badge is only LIVE when it is true', () => {
    const quiet = panel({}, {});
    for (const n of NAMES.filter(n => n !== 'ai city')) equal(quiet[n].badge, 'STANDBY', n);
    equal(quiet['ai city'].badge, 'ON CALL');
    const busy = panel({ projects: [project('war', { name: 'Phone War', owners: ['Claude Max'] })], queues: { claude: [task('c1', 'working', { project: 'war' })] } }, { board: { from: 'GitHub' }, voice: 'british', speech: 'yes', wake: 'on', offline: 'saved' });
    deepEqual(Object.entries(busy).filter(([, s]) => s.badge === 'LIVE').map(([n]) => n), ['wake word', 'speech in', 'jarvis voice', 'claude max', 'game forge', 'projects board', 'ai city', 'offline cache']);
    equal(panel({}, { board: { from: 'GitHub', problem: 'offline' } })['projects board'].badge, 'ON CALL');
    equal(panel({}, { voice: 'muted' })['jarvis voice'].badge, 'STANDBY');
    equal(panel({}, { office: false })['ai city'].badge, 'STANDBY');
  });
});

test('the instructions for an AI are complete, and what it posts that way is read back', () => {
  for (const r of Crew.robots(world(REAL))) {
    const text = Crew.howToPost(r); ok(text.includes(r.name)); match(text, /public/i);
    const entry = JSON.parse(/\{\n[^]*?\n\}/.exec(text)[0]);
    const back = robot({ agents: [entry] }, r.id);
    deepEqual([back.state, back.doing, back.name], ['working', 'What you are doing, in one line', r.name]);
  }
});

describe('the front screen: the few things that matter most', () => {
  const BUSY = () => world({
    projects: [project('calm', { updated: ago(0) }), project('stuck', { status: 'Blocked', blocker: 'Waiting for a key', updated: ago(0) }), project('going', { status: 'In Progress', next: 'Write part two', updated: ago(1) }), project('old', { updated: ago(30) }), project('shipped', { status: 'Completed', updated: ago(0) })],
    agents: [{ id: 'quant', status: 'review', review: 'Pick a model', updated: ago(0) }],
  });
  const see = (w, list, max) => Crew.priorities(w, Crew.robots(w), list, max);
  test('what needs you comes first, then what is running, then the rest; never more than asked for, and it says how many are left', () => {
    const all = see(BUSY(), 'current', 99), tones = all.items.map(x => x.tone), rank = ['review', 'running', 'ready', 'calm', 'done'];
    deepEqual(tones, [...tones].sort((a, b) => rank.indexOf(a) - rank.indexOf(b))); equal(tones[0], 'review'); equal(all.more, 0);
    equal(all.items.find(x => x.id === 'stuck').word, 'Blocked'); ok(!all.items.some(x => x.id === 'old'), 'an old one is not current');
    const two = see(BUSY(), 'current', 2); deepEqual(two.items, all.items.slice(0, 2)); equal(two.more, all.items.length - 2);
    ok(see(world(REAL)).items.length <= 5);
  });
  test('the numbers on the three buttons are the ones of the projects page, and Completed has only what is completed', () => {
    for (const w of [BUSY(), world(REAL)]) { const { counts } = see(w); for (const [k, f] of Object.entries(Board.VIEWS)) equal(counts[k], w.projects.filter(f).length, k); }
    const done = see(BUSY(), 'completed').items; deepEqual(done.map(x => [x.id, x.tone, x.word]), [['shipped', 'done', 'Completed']]);
    ok(see(BUSY(), 'all', 99).items.some(x => x.id === 'old'));
  });
  test('everything has a title, a reason, a state and no id twice, and an empty board is no problem', () => {
    for (const x of see(world(REAL), 'all', 99).items) for (const k of ['kind', 'id', 'title', 'why', 'tone', 'word']) ok(x[k], x.id + ' ' + k);
    const ids = see(world(REAL), 'all', 99).items.map(x => x.kind + x.id); equal(new Set(ids).size, ids.length);
    deepEqual(see(world({})).items, []);
  });
});
