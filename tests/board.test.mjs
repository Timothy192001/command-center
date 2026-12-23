// Tests for the shared board's rules (board.js). Run them as:  node --test tests/board.test.mjs
// They are written from what the board promises, not from how it works: nothing typed on a device is
// lost, nothing new from somebody else is hidden, and nothing private ends up in the shared file.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const Board = createRequire(import.meta.url)('../board.js');
const { ok, equal, notEqual, deepEqual, match, doesNotMatch, throws } = assert;

const copy = x => JSON.parse(JSON.stringify(x));
const text = file => JSON.stringify(file, null, 2) + '\n';   // the layout projects.json is kept in

// A small made-up board, laid out the way the app writes it. The real one changes all the time.
const steps = (...names) => names.map(n => ({ text: n.replace(/^x /, ''), done: n.startsWith('x ') }));
const project = (id, more = {}) => ({
  id, name: id[0].toUpperCase() + id.slice(1), status: 'In Progress', owners: ['ChatGPT'], next: '', blocker: '', notes: '',
  steps: [], progress: null, repo: '', updated: '2026-12-01', ...more,
});
const task = (id, more = {}) => ({ id, project: 'forge', title: 'Title of ' + id, prompt: 'Full prompt of ' + id, status: 'queued', ...more });
const file = () => ({
  schema: 1, name: 'Test board', updated: '2026-12-01', updatedBy: 'ChatGPT', howToUpdate: ['Edit this file.'],
  projects: [
    project('forge', { owners: ['Claude Max', 'ChatGPT'], next: 'Blender QA', notes: 'Fit 1.4', steps: steps('x Model', 'Rig', 'Animate') }),
    project('reels', { status: 'Automated', owners: ['Jarvis'], progress: 40, repo: 'tim/reels' }),
    project('tiny-war', { status: 'Blocked', owners: ['Timothy', 'ChatGPT'], blocker: 'Needs a playtest' }),
  ],
  queues: {
    jarvis: [task('j1', { project: 'reels' }), task('j2')],
    chatgpt: [task('g1'), task('g2'), task('g3')],
    claude: [task('c1', { status: 'working' }), task('c2')],
  },
});
const change = (f, id, fields) => { Object.assign(f.projects.find(p => p.id === id), fields); return f; };

// One phone or computer, using the board the way app.js does.
class Device {
  mine = Board.blank(); queues = {}; seen = {};
  constructor(f) { this.sync(f); }
  sync(f) {
    const next = Board.read(copy(f));
    if (this.shared && text(next) === text(this.shared)) return this;
    this.shared = next; this.mine = Board.settle(next, this.mine);
    return this.syncQueues();
  }
  syncQueues() {
    for (const k of Board.QUEUES) {
      this.queues[k] = Board.syncTasks(this.queues[k] || [], this.shared.queues[k], this.seen[k]);
      this.seen[k] = this.shared.queues[k].map(t => t.id);
    }
    return this;
  }
  restart() { for (const k of ['mine', 'queues', 'seen', 'shared']) this[k] = copy(this[k]); return this; }   // saved and loaded again

  get all() { return Board.view(this.shared, this.mine); }
  show(id) { return this.all.find(p => p.id === id); }
  edit(id, fields, at) { this.mine = Board.edit(this.shared, this.mine, id, fields, at); return this; }
  tick(id, step, done = true) { return this.edit(id, { steps: this.show(id).steps.map(s => s.text === step ? { ...s, done } : s) }); }
  add(fields) { this.mine = Board.add(this.shared, this.mine, fields, '2026-12-22'); return this.mine.added.at(-1).id; }
  remove(id) { this.mine = Board.remove(this.shared, this.mine, id); return this; }
  undo(id) { this.mine = Board.undo(this.mine, id); return this; }
  takeTheirs(id) { this.mine = Board.takeShared(this.shared, this.mine, id); return this; }
  keepMine(id) { this.mine = Board.keepMine(this.shared, this.mine, id); return this; }

  task(id) { return Object.values(this.queues).flat().find(t => t.sid === id); }
  order(k) { return this.queues[k].filter(t => t.sid).map(t => t.sid); }
  // Sends a task's prompt. That ends with an answer, or it turns out that it could not be sent.
  send(t) {
    const { s, away, reply, base } = t;
    Object.assign(t, { s: 'working', reply: '' }); delete t.away;
    return {
      answer: reply => { Object.assign(t, { s: 'done', reply }); },
      fail: () => { Object.assign(t, { s, away, reply, base }); this.syncQueues(); },
    };
  }

  get pending() { return Board.pending(this.shared, this.mine, this.queues); }
  export() { return Board.write(this.shared, this.mine, this.queues, { now: '2026-12-22T09:00:00.000Z', today: '2026-12-22', by: 'Timothy (phone)' }); }
}
const done = (p, step) => p.steps.find(s => s.text === step)?.done;
const own = (id, more = {}) => ({ id, t: 'Typed here: ' + id, s: 'queued', reply: '', ...more });   // a task typed on a device

describe('reading the file', () => {
  const one = fields => Board.read({ projects: [{ name: 'X', ...fields }] }).projects[0];
  const oneTask = fields => Board.read({ projects: [], queues: { claude: [fields] } }).queues.claude[0];

  test('the real projects.json is read completely, and what the app writes it reads back unchanged', () => {
    const real = JSON.parse(fs.readFileSync(new URL('../projects.json', import.meta.url), 'utf8')), d = new Device(real);
    deepEqual(d.all.map(p => p.name), real.projects.map(p => p.name));
    for (const k of Board.QUEUES) equal(d.queues[k].length, real.queues?.[k]?.length ?? 0, k);
    const once = d.export();
    equal(new Device(JSON.parse(once)).export(), once);
  });

  test('small slips of a hand edit are tidied up', () => {
    deepEqual(one({ owners: 'ChatGPT' }).owners, ['ChatGPT']);
    deepEqual(one({ owner: 'Claude Max + ChatGPT' }).owners, ['Claude Max', 'ChatGPT']);
    deepEqual(one({ owners: 'Timothy and Jarvis' }).owners, ['Timothy', 'Jarvis']);
    for (const s of ['in-progress', 'In progress', 'IN_PROGRESS', ' in  progress ']) equal(one({ status: s }).status, 'In Progress', s);
    equal(one({ status: 'blocked' }).status, 'Blocked');
    equal(one({ status: 'Paused' }).status, 'Paused', 'an unknown status is shown as it is');
    equal(one({ progress: '45%' }).progress, 45);
    equal(one({ progress: 140 }).progress, 100);
    equal(one({ progress: 'half' }).progress, null);
    deepEqual(one({ steps: ['Write it', { text: ' Ship it ', done: true }] }).steps, steps('Write it', 'x Ship it'));
    equal(one({ id: 'My Project' }).id, 'my-project');
  });

  test('what is left out is simply empty', () => {
    const p = one({});
    deepEqual([p.id, p.status, p.owners, p.steps, p.next, p.blocker, p.repo, p.progress], ['x', 'Queued', [], [], '', '', '', null]);
    deepEqual(Board.read({ projects: [{ name: 'X' }] }).queues, { jarvis: [], chatgpt: [], claude: [] });
    deepEqual(Board.read({ projects: [{ name: 'X' }], queues: { jarvis: null } }).queues.jarvis, []);
  });

  test('something without its name or text shows what there is instead', () => {
    const f = file();
    delete Object.assign(f.projects[0], { title: 'Titled' }).name;
    delete f.projects[1].name;
    deepEqual(Board.read(f).projects.map(p => p.name), ['Titled', 'reels', 'Tiny-war']);
    deepEqual(one({ steps: [{ title: 'Write it', done: true }, { name: 'Ship it' }] }).steps.map(s => [s.text, s.done]), [['Write it', true], ['Ship it', false]]);
    const words = t => [t.title, t.prompt];
    deepEqual(words(oneTask({ prompt: 'Only a prompt' })), ['Only a prompt', 'Only a prompt']);
    deepEqual(words(oneTask({ title: 'Only a title' })), ['Only a title', 'Only a title']);
    deepEqual(words(oneTask({ name: 'A name', prompt: 'And a prompt' })), ['A name', 'And a prompt']);
  });

  // Start sends whatever looks queued, so a task that somebody is working on must not look like that.
  test('a task is working or done, in whatever words somebody says so', () => {
    for (const s of ['working', 'In Progress', 'in-progress', 'in_progress', 'Active', 'running', 'started']) equal(oneTask(task('a', { status: s })).status, 'working', s);
    for (const s of ['done', 'DONE', 'Complete', 'completed', 'finished']) equal(oneTask(task('a', { status: s })).status, 'done', s);
    for (const s of ['queued', 'Queued', 'later', '', null, undefined, 'constructor']) equal(oneTask(task('a', { status: s })).status, 'queued', String(s));
  });

  test('two owners in one text are two owners, also inside a list', () => {
    const p = one({ owners: ['Claude Max + ChatGPT'] });
    ok(Board.matches(p, 'All', 'ChatGPT'));
    ok(Board.matches(p, 'All', 'Claude'));
  });

  test('one bad project does not take the others down', () => {
    const f = file();
    f.projects.splice(1, 0, null, 'text', 7, [], {}, { name: '  ' }, { name: { a: 1 } });
    f.projects.push(project('odd', { status: 5, owners: { a: 1 }, steps: 'no list', progress: [], repo: false, next: null, blocker: undefined, updated: {} }));
    f.queues.claude.unshift(null, 'text', {}, { id: 'no-text' });
    const d = new Device(f);
    deepEqual(d.all.map(p => p.id), ['forge', 'reels', 'tiny-war', 'odd']);
    deepEqual(d.order('claude'), ['c1', 'c2']);
    for (const p of d.all) { Board.progress(p); Board.repoLink(p.repo); Board.day(p.updated); Board.matches(p, 'In Progress', 'Claude'); }
  });

  test('a file without a readable list is refused, so the app keeps what it has', () => {
    for (const bad of [null, undefined, [], 'text', {}, { projects: null }, { projects: {} }, { projects: 'x' }, { projects: [null, {}] }]) throws(() => Board.read(bad), JSON.stringify(bad));
    deepEqual(Board.read({ projects: [] }).projects, []);
  });

  test('with the same id twice both are shown, and stay two', () => {
    const f = file();
    f.projects.push(project('forge', { name: 'Copied from forge', notes: 'New and important' }));
    f.queues.chatgpt.push(task('g1', { title: 'Copied from g1' }));
    const d = new Device(f);
    deepEqual(d.all.map(p => p.id), ['forge', 'reels', 'tiny-war', 'forge-2']);
    deepEqual(d.order('chatgpt'), ['g1', 'g2', 'g3', 'g1-2']);
    d.edit('forge-2', { next: 'Only this one' });
    equal(d.show('forge').next, 'Blender QA');
    const after = new Device(JSON.parse(d.export()));
    deepEqual(after.all.map(p => [p.id, p.name, p.next]).at(-1), ['forge-2', 'Copied from forge', 'Only this one']);
    equal(after.pending, 0);
  });
});

describe('writing the file', () => {
  test('an untouched export is the same file, byte for byte', () => {
    equal(new Device(file()).export(), text(file()));
    const d = new Device(file()), f = change(file(), 'reels', { next: 'Gen 13', progress: 55 });
    f.projects.push(project('new-one'));
    f.queues.chatgpt.splice(1, 1);
    f.queues.claude.push(task('c3')); f.queues.claude[1].status = 'done';
    equal(d.sync(f).export(), text(f), 'after somebody else changed it');
    equal(d.restart().export(), text(f), 'after a restart');
    equal(d.pending, 0);
  });

  // Slips are tidied up on the screen only. In the file they belong to whoever wrote them.
  const sloppy = () => {
    const f = file();
    Object.assign(f.projects[0], { owners: 'Claude Max + ChatGPT', status: 'in-progress', progress: '45%', steps: ['Model', { title: 'Rig', done: 'yes', by: 'Claude Max' }], budget: { max: 5 }, local: '~/forge', clash: 'Titans' });
    f.projects.splice(1, 0, null, { note: 'No name, no id' }, 'just text');
    f.queues.claude[1].due = 'Friday'; f.queues.claude[1].status = 'later';
    f.queues.claude.unshift('just text');
    return Object.assign(f, { colour: 'blue', queues: { ...f.queues, gemini: [task('x1')] } });
  };
  test('whatever the app does not know or cannot show stays as it is, in its place', () => {
    const d = new Device(sloppy());
    equal(d.export(), text(sloppy()));
    equal(d.pending, 0);
  });
  test('and it still does when something next to it is changed', () => {
    const d = new Device(sloppy()).edit('forge', { next: 'Mine' }), want = sloppy();
    d.task('c1').s = 'done';
    Object.assign(want, { updated: '2026-12-22T09:00:00.000Z', updatedBy: 'Timothy (phone)' });
    change({ projects: [want.projects[0]] }, 'forge', { next: 'Mine', updated: '2026-12-22' });
    want.queues.claude[1].status = 'done';
    equal(d.export(), text(want));
  });
  test('a tick leaves everything else about the steps alone', () => {
    const f = file(); f.projects[0].steps[0].by = 'Claude Max';
    const d = new Device(f).tick('forge', 'Rig'), out = JSON.parse(d.export());
    deepEqual(out.projects[0].steps, [{ text: 'Model', done: true, by: 'Claude Max' }, ...steps('x Rig', 'Animate')]);
  });

  test('a change is written with the date and who made it, and touches nothing else', () => {
    const d = new Device(file()).edit('reels', { next: 'Gen 13' });
    const want = { ...change(file(), 'reels', { next: 'Gen 13', updated: '2026-12-22' }), updated: '2026-12-22T09:00:00.000Z', updatedBy: 'Timothy (phone)' };
    equal(d.export(), text(want));
    equal(d.pending, 1);
  });

  test('tasks typed on a device and saved answers never leave it', () => {
    const d = new Device(file());
    d.queues.claude.unshift(own('q1', { t: 'PRIVATE task', p: 'PRIVATE prompt' }));
    Object.assign(d.task('g1'), { s: 'done', reply: 'PRIVATE answer', auto: true, started: 1, finished: 2 });
    const later = file(); later.queues.chatgpt.shift(); later.queues.jarvis.push(task('j3'));   // the answered task leaves the file
    for (const out of [d.export(), d.restart().export(), d.sync(later).export()]) doesNotMatch(out, /PRIVATE|reply|started/);
    ok(d.queues.chatgpt.some(t => t.reply === 'PRIVATE answer'), 'the answer is still here');
    ok(d.queues.claude.some(t => t.t === 'PRIVATE task'));
  });

  test('once the exported file is on GitHub, nothing is left to share', () => {
    const d = new Device(file()).edit('forge', { next: 'Mine', notes: 'More' }).tick('forge', 'Rig').remove('reels');
    d.add({ name: 'Podcast', steps: steps('Record'), next: 'Plan' });
    d.task('g1').s = 'done'; d.queues.claude.reverse(); d.queues.jarvis.splice(0, 1);
    ok(d.pending > 0);
    const out = d.export(); d.sync(JSON.parse(out));
    equal(d.pending, 0);
    deepEqual(d.mine, Board.blank());
    equal(d.export(), out);
    ok(!d.all.some(p => p.local));
  });
});

describe('changes from two sides', () => {
  test('changes to different fields are both there', () => {
    const d = new Device(file()).edit('forge', { next: 'Mine' }).sync(change(file(), 'forge', { notes: 'Theirs', status: 'Blocked' })), p = d.show('forge');
    deepEqual([p.next, p.notes, p.status, p.local, p.clash], ['Mine', 'Theirs', 'Blocked', 'edited', []]);
  });

  test('a change to the same field is shown as a clash, however often they change it', () => {
    const d = new Device(file()).edit('forge', { next: 'Mine' });
    for (const theirs of ['Theirs 1', 'Theirs 2']) {
      d.sync(change(file(), 'forge', { next: theirs })).restart();
      equal(d.show('forge').next, 'Mine');
      deepEqual(d.show('forge').clash, ['next']);
    }
    d.sync(change(file(), 'forge', { next: 'Mine' }));
    equal(d.pending, 0, 'they came to the same text');
    equal(d.show('forge').local, undefined);
  });

  test('keeping mine settles the clash, until they change it again', () => {
    const d = new Device(file()).edit('forge', { next: 'Mine' }).sync(change(file(), 'forge', { next: 'Theirs 1' })).keepMine('forge');
    equal(d.show('forge').next, 'Mine');
    deepEqual(d.show('forge').clash, []);
    equal(d.pending, 1);
    deepEqual(d.sync(change(file(), 'forge', { next: 'Theirs 2' })).show('forge').clash, ['next']);
  });

  test('taking theirs settles the clash and leaves my other changes alone', () => {
    const d = new Device(file()).edit('forge', { next: 'Mine', notes: 'Typed here' }).tick('forge', 'Rig').sync(change(file(), 'forge', { next: 'Theirs' }));
    deepEqual(d.show('forge').clash, ['next']);
    const p = d.takeTheirs('forge').show('forge');
    deepEqual([p.next, p.notes, done(p, 'Rig'), p.clash], ['Theirs', 'Typed here', true, []]);
    d.undo('forge').edit('forge', { next: 'Mine' }).sync(change(file(), 'forge', { next: 'Theirs again' })).takeTheirs('forge');
    equal(d.pending, 0, 'when that was the only change, nothing is left');
    equal(d.show('forge').local, undefined);
  });

  test('undo forgets everything that was done to a project here, and nothing else', () => {
    const d = new Device(file()).edit('forge', { next: 'Mine', notes: 'More' }).tick('forge', 'Rig').edit('reels', { next: 'Also mine' });
    deepEqual(d.undo('forge').show('forge'), new Device(file()).show('forge'));
    equal(d.show('reels').next, 'Also mine');
    equal(d.pending, 1);
  });

  test('typing the shared text again is no change any more', () => {
    const d = new Device(file()).edit('forge', { next: 'Mine' }).edit('forge', { next: 'Blender QA' });
    equal(d.pending, 0);
    equal(d.show('forge').local, undefined);
  });

  test('a project added here stays until the file has it', () => {
    const mine = { name: 'Podcast', status: 'Active', owners: ['Jarvis'], next: 'Plan', steps: steps('Record') }, d = new Device(file()), id = d.add(mine);
    d.sync(change(file(), 'forge', { next: 'Theirs' })).restart();
    deepEqual([d.show(id).next, d.show(id).local], ['Plan', 'added']);
    const out = JSON.parse(d.export());
    deepEqual(out.projects.slice(3), [project(id, { ...mine, updated: '2026-12-22' })]);
  });

  test('what is typed into a new project after the export is not lost when the export arrives', () => {
    const d = new Device(file()), id = d.add({ name: 'Podcast', next: 'Plan', steps: steps('Record', 'Edit') }), sent = JSON.parse(d.export());
    const p = d.edit(id, { notes: 'Typed later' }).tick(id, 'Record').sync(sent).show(id);
    equal(p.notes, 'Typed later');
    equal(done(p, 'Record'), true);
    equal(d.all.filter(p => p.name === 'Podcast').length, 1);
  });

  test('the same new project on two sides: what was typed here is still there', () => {
    const d = new Device(file()), id = d.add({ name: 'Podcast', next: 'Mine', notes: 'Mine too' }), f = file();
    f.projects.push(project(id, { name: 'Podcast', next: 'Theirs', repo: 'tim/podcast' }));
    const p = d.sync(f).show(id);
    deepEqual([d.all.length, p.next, p.notes, p.repo], [4, 'Mine', 'Mine too', 'tim/podcast']);
    ok(p.clash.includes('next'), 'their text is not simply covered up');
  });

  test('a project removed here stays away until I want it back', () => {
    const d = new Device(file()).remove('forge');
    equal(d.show('forge'), undefined);
    equal(d.pending, 1);
    d.sync(change(file(), 'forge', { next: 'Theirs' })).restart();
    equal(d.show('forge'), undefined);
    ok(!JSON.parse(d.export()).projects.some(p => p.id === 'forge'));
    equal(d.undo('forge').show('forge').next, 'Theirs');
    equal(d.pending, 0);
  });

  test('a new project removed again is as if it was never there', () => {
    const d = new Device(file()), id = d.add({ name: 'Podcast' });
    equal(d.remove(id).show(id), undefined);
    equal(d.pending, 0);
  });

  test('a change is kept while its project is missing from the file', () => {
    const d = new Device(file()).edit('forge', { next: 'Mine' }), without = file(); without.projects.shift();
    d.sync(without).restart();
    equal(d.show('forge'), undefined);
    equal(d.pending, 0);
    equal(d.export(), text(without));
    equal(d.sync(file()).show('forge').next, 'Mine');
  });

  test('odd ids', () => {
    const f = file(); f.projects.push(...['constructor', '__proto__', 'hasOwnProperty', 'toString', '2048', 'a"b\'c<d>'].map(id => ({ name: 'Name of ' + id, id, next: '' })));
    const d = new Device(f), ids = d.all.map(p => p.id);
    equal(new Set(ids).size, 9);
    for (const id of ids) { match(id, /^[a-z0-9-]+$/); d.edit(id, { next: 'Mine ' + id }); }
    d.restart();
    for (const id of ids) equal(d.show(id).next, 'Mine ' + id);
    equal(d.sync(JSON.parse(d.export())).pending, 0);
  });

  test('odd names', () => {
    const d = new Device(file()), names = ['Fogline', 'Fogline', '\u65e5\u672c\u8a9e', '\u041f\u0440\u043e\u0435\u043a\u0442', '\ud83d\ude80', 'constructor', 'Caf\u00e9'];
    for (const name of names) d.add({ name, notes: 'About ' + name });
    equal(new Set(d.all.map(p => p.id)).size, 10);
    equal(d.sync(JSON.parse(d.export())).pending, 0);
    for (const name of names) ok(d.all.some(p => p.name === name && p.notes === 'About ' + name), name);
  });

  test('two long names that start the same are two projects', () => {
    const d = new Device(file()), long = 'Every Chapter Bible Reels for Instagram, Facebook and YouTube Shorts, ', a = d.add({ name: long + 'Genesis' }), b = d.add({ name: long + 'Exodus' });
    notEqual(a, b);
    d.edit(b, { next: 'Only this one' });
    equal(d.show(a).next, '');
    equal(d.sync(JSON.parse(d.export())).all.length, 5);
  });
});

describe('steps from two sides', () => {
  test('ticks on both sides count', () => {
    const d = new Device(file()).tick('forge', 'Rig'), f = file();
    f.projects[0].steps[2].done = true; d.sync(f);
    deepEqual(d.show('forge').steps, steps('x Model', 'x Rig', 'x Animate'));
    f.projects[0].steps.push(...steps('Render', 'x Light'));
    d.sync(f).tick('forge', 'Render').tick('forge', 'Model', false);
    f.projects[0].steps[1].done = true; d.sync(f).restart();
    deepEqual(d.show('forge').steps, steps('Model', 'x Rig', 'x Animate', 'x Render', 'x Light'));
    equal(d.sync(JSON.parse(d.export())).pending, 0);
  });

  test('steps can be added and taken out on either side', () => {
    const d = new Device(file()), f = file();
    d.edit('forge', { steps: [...d.show('forge').steps.filter(s => s.text !== 'Rig'), ...steps('Mine')] });
    f.projects[0].steps = steps('x Model', 'x Rig', 'Theirs');   // they took Animate out, ticked Rig and added one
    deepEqual(d.sync(f).show('forge').steps.map(s => s.text).sort(), ['Mine', 'Model', 'Theirs']);
  });

  test('a tick on a step that came from here is not hidden', () => {
    const d = new Device(file()); d.edit('forge', { steps: [...d.show('forge').steps, ...steps('Trailer')] });
    const f = JSON.parse(d.export()); f.projects[0].steps[3].done = true;
    equal(done(d.sync(f).show('forge'), 'Trailer'), true);
    equal(d.pending, 0);
  });

  test('a tick is kept when two steps have the same text', () => {
    const f = file(); f.projects[0].steps = steps('Playtest', 'Playtest');
    const d = new Device(f).edit('forge', { steps: steps('x Playtest', 'Playtest') });
    f.projects[0].steps.push(...steps('Ship'));
    deepEqual(d.sync(f).show('forge').steps, steps('x Playtest', 'Playtest', 'Ship'));
  });

  test('steps put in another order by somebody else show in that order', () => {
    const d = new Device(file()).tick('forge', 'Rig'), f = file(); f.projects[0].steps.reverse();
    deepEqual(d.sync(f).show('forge').steps, steps('Animate', 'x Rig', 'x Model'));
  });

  test('steps put in another order here stay in that order', () => {
    const d = new Device(file()).edit('forge', { steps: steps('Animate', 'x Model', 'Rig') }), f = file(); f.projects[0].steps[1].done = true;
    deepEqual(d.sync(f).show('forge').steps, steps('Animate', 'x Model', 'x Rig'));
  });
});

describe('assistants\u2019 tasks', () => {
  test('a prompt that is running keeps hold of its task through every refresh', () => {
    const d = new Device(file()), t = d.task('g2'), other = d.task('g3'), sent = d.send(t), f = file();
    Object.assign(f.queues.chatgpt[1], { title: 'New title', prompt: 'New prompt', status: 'done' }); f.queues.chatgpt[2].title = 'Also new'; f.queues.chatgpt.unshift(task('g0'));
    d.sync(f);
    ok(d.queues.chatgpt.includes(t) && d.queues.chatgpt.includes(other));
    deepEqual([t.s, t.p, other.t], ['working', 'Full prompt of g2', 'Also new'], 'the prompt that was sent is what shows');
    f.queues.chatgpt = f.queues.chatgpt.filter(x => x.id !== 'g2'); d.sync(f);
    ok(d.queues.chatgpt.includes(t), 'even when it is gone from the file');
    equal(t.s, 'working');
    sent.answer('Answer'); d.sync(file());
    ok(d.queues.chatgpt.includes(t));
    equal(t.reply, 'Answer');
  });

  test('what others say about a running task shows as soon as it is over', () => {
    const d = new Device(file()), t = d.task('g1'), sent = d.send(t), f = file();
    Object.assign(f.queues.chatgpt[0], { status: 'done', title: 'New title' });
    d.sync(f); equal(t.s, 'working');
    sent.fail();   // not signed in, say
    equal(t.s, 'done');
    const other = d.task('g2'); d.send(other).fail();
    deepEqual([other.s, other.away], ['queued', false], 'and without news it is back to how it was');
  });

  test('new tasks come in at their place, and tasks from here stay', () => {
    const d = new Device(file()), f = file(); d.queues.chatgpt.push(own('mine'));
    f.queues.chatgpt.splice(1, 0, task('g1b')); f.queues.chatgpt.unshift(task('g0')); f.queues.chatgpt.push(task('g4'));
    deepEqual(d.sync(f).order('chatgpt'), ['g0', 'g1', 'g1b', 'g2', 'g3', 'g4']);
    ok(d.queues.chatgpt.some(t => t.id === 'mine'));
  });

  test('a task deleted here does not come back', () => {
    const d = new Device(file()), f = file(); d.queues.chatgpt.splice(0, 1);
    equal(d.pending, 1);
    f.queues.chatgpt[0].title = 'Changed'; f.queues.chatgpt.push(task('g4'));
    d.sync(f).restart().sync(change(f, 'forge', { next: 'x' }));
    equal(d.task('g1'), undefined);
    ok(d.task('g4'));
    ok(!JSON.parse(d.export()).queues.chatgpt.some(t => t.id === 'g1'));
  });

  test('a task finished here stays finished, until somebody who saw that opens it again', () => {
    const d = new Device(file()), set = s => { const f = file(); f.queues.chatgpt[0].status = s; d.sync(f); return d.task('g1').s; };
    d.task('g1').s = 'done';
    equal(d.pending, 1);
    for (const s of ['working', 'queued', 'working']) equal(set(s), 'done', s);
    equal(JSON.parse(d.export()).queues.chatgpt[0].status, 'done');
    equal(set('done'), 'done');
    equal(d.pending, 0);
    equal(set('queued'), 'queued');
  });

  test('a task that is started here is being worked on for everybody, and done when it is over', () => {
    const d = new Device(file()), sent = d.send(d.task('g1')), shared = () => JSON.parse(d.export()).queues.chatgpt[0].status;
    deepEqual([shared(), d.pending], ['working', 1]);
    sent.answer('The answer');
    deepEqual([shared(), d.pending], ['done', 1]);
  });

  test('asking again about a finished task does not open it again for everybody', () => {
    const f = file(); f.queues.chatgpt[0].status = 'done';
    for (const late of [false, true]) {      // the export is on GitHub before the answer is here, or only afterwards
      const d = new Device(f).edit('forge', { next: 'Mine' }), t = d.task('g1'), sent = d.send(t), out = JSON.parse(d.export());
      equal(d.pending, 1, 'only the project');
      equal(out.queues.chatgpt[0].status, 'done');
      if (!late) { d.sync(out); equal(Board.runningHere(t), true); }
      sent.answer('Second answer');
      d.sync(out).sync(change(out, 'forge', { next: 'x' }));
      deepEqual([t.s, t.reply, !!t.away, d.pending], ['done', 'Second answer', false, 0]);
    }
  });

  test('a finished task that is asked again here is done again when that is over, whatever the file says meanwhile', () => {
    for (const status of ['working', 'queued']) {
      const f = file(); f.queues.chatgpt[0].status = 'done';
      const d = new Device(f), t = d.task('g1'), sent = d.send(t);
      f.queues.chatgpt[0].status = status; d.sync(f); sent.answer('Second answer');
      d.sync(change(f, 'forge', { next: 'x' }));
      deepEqual([t.s, t.reply, !!t.away], ['done', 'Second answer', false], status);
      equal(JSON.parse(d.export()).queues.chatgpt[0].status, 'done');
    }
  });

  test('a task that runs somewhere else is not running here', () => {
    const d = new Device(file()), t = d.task('c1'), f = file();
    deepEqual([t.s, t.away, Board.runningHere(t)], ['working', true, false]);
    f.queues.claude[0].status = 'done'; f.queues.claude[1].status = 'working'; d.sync(f);
    equal(t.s, 'done');
    equal(Board.runningHere(d.task('c2')), false);
    equal(d.pending, 0);
    d.send(d.task('g1'));
    equal(Board.runningHere(d.task('g1')), true);
  });

  test('a task moved to another assistant shows there once, and an answer stays', () => {
    const d = new Device(file()), f = file(); d.send(d.task('g1')).answer('Answer');
    f.queues.claude.push(...f.queues.chatgpt.splice(0, 2)); d.sync(f);
    deepEqual(d.order('claude'), ['c1', 'c2', 'g1', 'g2']);
    deepEqual(d.queues.chatgpt.map(t => t.reply || t.sid), ['Answer', 'g3']);
  });

  // The page finds a task by its id, so with two the buttons could work on the wrong one.
  test('a task that comes back to the file does not share an id with the old one', () => {
    const d = new Device(file()), f = file(); d.send(d.task('g1')).answer('Answer');
    f.queues.chatgpt.shift(); d.sync(f).sync(file());
    const ids = d.queues.chatgpt.map(t => t.id);
    equal(new Set(ids).size, ids.length, ids.join(', '));
    ok(d.queues.chatgpt.some(t => t.reply === 'Answer'));
    equal(d.task('g1').s, 'queued');
  });

  test('a new order from somebody else shows here and is not undone by an export', () => {
    const d = new Device(file()), f = file(); f.queues.chatgpt.reverse(); d.sync(f);
    deepEqual(d.order('chatgpt'), ['g3', 'g2', 'g1']);
    equal(d.export(), text(f));
    equal(d.pending, 0);
  });

  test('my own order is kept, counts as a change and is exported', () => {
    const d = new Device(file()), f = file(), old = id => id !== 'g4'; d.queues.chatgpt.reverse();
    equal(d.pending, 1);
    f.queues.chatgpt.push(task('g4')); d.sync(f);
    deepEqual(d.order('chatgpt').filter(old), ['g3', 'g2', 'g1']);
    const out = JSON.parse(d.export());
    deepEqual(out.queues.chatgpt.map(t => t.id).filter(old), ['g3', 'g2', 'g1']);
    equal(d.sync(out).pending, 0);
    out.queues.chatgpt.reverse();
    deepEqual(d.sync(out).order('chatgpt').filter(old), ['g1', 'g2', 'g3'], 'once it is shared, the file counts again');
  });

  test('where my own tasks stand between the others is my business', () => {
    const d = new Device(file()); d.queues.chatgpt.splice(1, 0, own('mine'));
    equal(d.pending, 0);
    equal(d.export(), text(file()));
  });

  test('empty queues', () => {
    const f = file(); f.queues = { jarvis: [], chatgpt: [], claude: [] };
    const d = new Device(f);
    equal(d.export(), text(f));
    d.sync(file());
    equal(d.pending, 0);
    equal(d.export(), text(file()));
    d.queues.claude = [];
    equal(d.pending, 2);
    deepEqual(JSON.parse(d.export()).queues.claude, []);
  });
});

describe('showing it', () => {
  test('progress comes from the steps, then from the number, or nobody knows', () => {
    const pct = (names, progress = null) => Board.progress(project('x', { steps: steps(...names), progress })).pct;
    equal(pct(['x a', 'b', 'c']), 33);
    equal(pct(['x a'], 5), 100);
    equal(pct(['a'], 80), 0);
    equal(pct([], 80), 80);
    equal(pct([], 0), 0);
    equal(pct([]), null);
    deepEqual(Board.progress(project('x', { status: 'Completed', steps: steps('x a', 'b') })), { pct: 100, done: 1, of: 2 }, 'marked Completed is all of it, and the step left open is still told');
    equal(Board.progress(project('x', { status: 'Completed', progress: 40 })).pct, 100);
  });

  test('filters', () => {
    const shows = (status, owners, st, ow) => Board.matches({ status, owners }, st, ow);
    ok(shows('Active', ['Claude Max'], 'In Progress', 'Claude'), 'Active is in progress too');
    ok(shows('In Progress', ['ChatGPT', 'Timothy'], 'All', 'Timothy'));
    ok(shows('Paused', [], 'All', 'All'));
    ok(!shows('Blocked', ['ChatGPT'], 'In Progress', 'All'));
    ok(!shows('Queued', ['Jarvis'], 'Queued', 'Claude'));
    ok(!shows('Queued', [], 'All', 'Jarvis'));
    ok(!shows('Active', ['Jarvis'], 'Automated', 'Jarvis'));
  });

  test('only web addresses become links', () => {
    equal(Board.repoLink('tim/fog.line'), 'https://github.com/tim/fog.line');
    equal(Board.repoLink('https://example.com/x'), 'https://example.com/x');
    const bad = ['', null, 7, 'fogline', 'javascript:alert(1)', 'JAVASCRIPT:alert(1)//a/b', 'data:text/html,x', 'http://example.com/x', 'file:///etc/passwd', ' vbscript:x', '//example.com/x'];
    for (const repo of bad) equal(Board.repoLink(repo), '', String(repo));
    doesNotMatch(Board.repoLink('https://example.com/"onmouseover="alert(1)'), /"/);
  });

  test('a plain date is that day in every time zone', () => {
    const tz = process.env.TZ;
    try {
      for (const zone of ['America/Los_Angeles', 'UTC', 'Pacific/Kiritimati']) {
        process.env.TZ = zone;
        equal(Board.day('2026-12-21').getDate(), 21, zone);
        equal(Board.today(new Date(2026, 0, 5, 23, 59)), '2026-01-05', zone);
      }
    } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
    for (const bad of ['', null, 'soon', {}, undefined, 7, 'Dec 22', 'Phase 6']) equal(Board.day(bad), null, String(bad));
    equal(+Board.day('Dec 22, 2026'), +new Date(2026, 11, 22)); equal(+Board.day('2026-12-22T09:00:00.000Z'), Date.UTC(2026, 11, 22, 9));
  });

  test('which copy is newer', () => {
    ok(Board.newer({ updated: '2026-12-22' }, { updated: '2026-12-21' }));
    ok(!Board.newer({ updated: '2026-12-21' }, { updated: '2026-12-21' }));
    ok(!Board.newer({}, { updated: '2026-12-21' }));
    ok(Board.newer({ updated: '2026-12-21' }, null));
  });
});

// Every test in here says itself what day it is, so none of them can turn red with time.
describe('current: worked on within the last four days', () => {
  const NOW = new Date(2026, 11, 22, 9, 30), at = (day, h = 12, m = 0) => +new Date(2026, 11, day, h, m);
  const current = (more, now = NOW, tasks = []) => Board.current(Board.read({ projects: [{ id: 'x', name: 'X', ...more }] }).projects[0], now, tasks);

  test('by whole days: four days ago is in at any hour, five days ago is out', () => {
    equal(Board.CURRENT_DAYS, 4);
    for (const [h, m] of [[0, 0], [9, 30], [23, 59]]) {
      const now = new Date(2026, 11, 22, h, m), seen = day => current({ updated: `2026-12-${day}` }, now);
      deepEqual([22, 21, 20, 19, 18, 17, 16].map(seen), [true, true, true, true, true, false, false], `at ${h}:${m}`);
      ok(!seen('01'));
    }
    ok(current({ updated: new Date(at(18, 0, 5)).toISOString() }), 'a time counts for the day it is on here');
    ok(!current({ updated: new Date(at(17, 23, 55)).toISOString() }));
  });

  test('over New Year, and when the clocks change', () => {
    ok(current({ updated: '2026-12-29' }, new Date(2027, 0, 2, 8))); ok(!current({ updated: '2026-12-28' }, new Date(2027, 0, 2, 8)));
    const tz = process.env.TZ;
    try {
      for (const zone of ['America/Chicago', 'Pacific/Auckland', 'UTC']) {
        process.env.TZ = zone;
        // Every day of a year, so every change of the clocks in every zone is in it: just after midnight and just before it.
        for (let d = 0; d < 365; d++) for (const [h, m] of [[0, 1], [23, 59]]) {
          const now = new Date(2026, 5, 1 + d, h, m), days = n => Board.today(new Date(2026, 5, 1 + d - n));
          ok(current({ updated: days(4) }, now), `${zone} ${now}`); ok(!current({ updated: days(5) }, now), `${zone} ${now}`);
        }
      }
    } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
  });

  test('a project without a date, or with one that nobody can read, does not disappear', () => {
    for (const updated of ['', null, undefined, 'soon', 'Dec 2', 7, {}]) { ok(current({ updated }), String(updated)); equal(Board.lastWorked(Board.read({ projects: [{ id: 'x', updated }] }).projects[0]), null); }
    ok(current({ updated: '2027-03-01' }), 'neither does one that is dated ahead');
  });

  test('a change made here counts from the moment it is made', () => {
    const f = change(file(), 'reels', { updated: '2026-12-02' }), d = new Device(f), is = (now = NOW) => Board.current(d.show('reels'), now);
    ok(!is());
    d.edit('reels', { next: 'Gen 13' }, at(22, 8)); ok(is()); equal(+Board.lastWorked(d.show('reels')), at(22, 8));
    ok(is(new Date(2026, 11, 26, 23, 0))); ok(!is(new Date(2026, 11, 27, 1, 0)), 'and is over four days later');
    // Other changes to it on the board, a decision about a clash, or closing the app say nothing about when it was made.
    d.edit('reels', { notes: 'Mine' }, at(20)); equal(+Board.lastWorked(d.show('reels')), at(20));
    const theirs = change(copy(f), 'reels', { next: 'Gen 14', notes: 'Theirs' });
    for (const step of [() => d.sync(theirs), () => d.keepMine('reels'), () => d.restart(), () => d.sync(change(copy(theirs), 'reels', { next: 'Gen 15' })), () => d.sync(change(copy(theirs), 'reels', { notes: 'Mine', next: 'Gen 15' }))]) { step(); equal(+Board.lastWorked(d.show('reels')), at(20)); }
    d.undo('reels'); equal(+Board.lastWorked(d.show('reels')), +new Date(2026, 11, 2), 'without the change it is as old as before');
    ok(!is());
  });

  test('taking theirs for one field leaves the time of the others', () => {
    const f = file(), d = new Device(f).edit('forge', { next: 'Mine', notes: 'Mine too' }, at(21));
    d.sync(change(copy(f), 'forge', { next: 'Theirs' })).takeTheirs('forge');
    deepEqual([d.show('forge').next, d.show('forge').notes, d.show('forge').touched], ['Theirs', 'Mine too', at(21)]);
    d.edit('forge', { notes: 'Fit 1.4' }, at(22)); equal(d.show('forge').touched, undefined, 'typing the old text again is no change any more');
  });

  test('a change saved before there was a time for it has none, and does not count as new', () => {
    const d = new Device(change(file(), 'reels', { updated: '2026-12-02' })).edit('reels', { next: 'Gen 13' });
    equal(d.show('reels').touched, 0); ok(!Board.current(d.show('reels'), NOW));
  });

  test('a project added here is from the day it was added, and newer after every change', () => {
    const d = new Device(file()), id = d.add({ name: 'Podcast' }); equal(d.show(id).updated, '2026-12-22');
    ok(!Board.current(d.show(id), new Date(2026, 11, 28)));
    d.edit(id, { next: 'Record it' }, at(28)); deepEqual([d.show(id).updated, d.show(id).next], ['2026-12-28', 'Record it']);
    ok(Board.current(d.show(id), new Date(2026, 11, 28)));
  });

  test('a job that is running makes it current, and so does one started or finished here in these days', () => {
    const old = { updated: '2026-12-01' }, job = (status, more) => [{ project: 'x', status, ...more }];
    ok(!current(old, NOW, job('queued'))); ok(!current(old, NOW, job('done'))); ok(!current(old, NOW, job('review')));
    ok(current(old, NOW, job('working')), 'whoever is running it, and however long');
    ok(current(old, NOW, job('done', { at: at(18, 1) }))); ok(!current(old, NOW, job('done', { at: at(17, 23) })));
    ok(!current(old, NOW, [{ project: 'y', status: 'working' }, { project: 'y', status: 'done', at: at(22) }]), 'the jobs of another project say nothing');
    const p = Board.read({ projects: [{ id: 'x', updated: '2026-12-20' }] }).projects[0];
    equal(+Board.lastWorked(p, job('done', { at: at(21) })), at(21)); equal(+Board.lastWorked(p, job('done', { at: at(3) })), +new Date(2026, 11, 20), 'the latest of them counts');
  });

  test('when it was worked on here is for this device only', () => {
    const d = new Device(file()).edit('forge', { next: 'Mine' }, at(21)); d.add({ name: 'Podcast' });
    const out = d.export(); doesNotMatch(out, /touched|"at"|"current"|"worked"|"completed"/); ok(!out.includes(String(at(21))));
    equal(JSON.parse(out).projects[0].updated, '2026-12-22');
  });
});

describe('completed', () => {
  const p = more => Board.read({ projects: [{ id: 'x', name: 'X', status: 'In Progress', ...more }] }).projects[0], completed = more => Board.completed(p(more));

  test('it says so, in whatever word, or every step is ticked', () => {
    for (const status of ['Completed', 'completed', 'COMPLETE', 'Done', ' done ', 'finished', 'Shipped']) { equal(p({ status }).status, 'Completed', status); ok(completed({ status }), status); }
    ok(completed({ status: 'Completed', steps: steps('x a', 'b') }), 'also with a step left open');
    for (const status of ['In Progress', 'Active', 'Paused']) {
      ok(completed({ status, steps: steps('x a', 'x b') }), status); ok(completed({ status, progress: 100 }), status);
      ok(!completed({ status, steps: steps('x a', 'b') }), status); ok(!completed({ status, progress: 99 }), status); ok(!completed({ status }), status);
    }
    ok(!completed({ progress: 100, steps: steps('x a', 'b') }), 'the steps count, not the number next to them');
  });

  test('not while its status says that something is still to come', () => {
    for (const status of ['Needs Review', 'Ready to Ship', 'Blocked', 'Automated', 'Queued']) ok(!completed({ status, steps: steps('x a'), progress: 100 }), status);
  });

  test('ticking the last step here completes it, and taking the tick back opens it again', () => {
    const f = file(); f.projects[0].steps = steps('x Model', 'Rig'); const d = new Device(f), is = () => Board.completed(d.show('forge'));
    ok(!is()); d.tick('forge', 'Rig'); ok(is()); d.tick('forge', 'Rig', false); ok(!is());
    d.edit('forge', { status: 'done' }); ok(is()); equal(JSON.parse(d.export()).projects[0].status, 'Completed', 'the file gets the one word for it');
  });

  test('the three lists: a completed project stays in Current for its four days', () => {
    deepEqual(Object.keys(Board.VIEWS), ['current', 'all', 'completed']);
    const list = [{ ...p({ id: 'a' }), current: true }, { ...p({ id: 'b', status: 'Done' }), current: true }, { ...p({ id: 'c', status: 'Done' }), current: false }, { ...p({ id: 'd' }), current: false }, p({ id: 'e' })];
    const ids = Object.fromEntries(Object.entries(Board.VIEWS).map(([k, fits]) => [k, list.filter(fits).map(x => x.id).join('')]));
    deepEqual(ids, { current: 'abe', all: 'abcde', completed: 'bc' }, 'one that nobody has looked at yet is shown');
  });
});

describe('a lot of it', () => {
  test('thousands of projects and tasks', () => {
    const f = file(), many = 3000, names = Array.from({ length: 20 }, (_, n) => 'Step ' + n);
    f.projects = Array.from({ length: many }, (_, i) => project('p' + i, { steps: steps(...names), notes: 'Long text \ud83d\ude80 '.repeat(20) }));
    for (const k of Board.QUEUES) f.queues[k] = Array.from({ length: many }, (_, i) => task(k + i));
    const start = process.cpuUsage(), d = new Device(f);
    for (let i = 0; i < 50; i++) d.edit('p' + i, { next: 'Mine' });
    f.projects.reverse(); f.queues.claude.reverse(); d.sync(f);
    equal(d.pending, 50);
    equal(JSON.parse(d.export()).projects.length, many);
    const { user, system } = process.cpuUsage(start), ms = (user + system) / 1e3; ok(ms < 10e3, `took ${ms} ms`);      // its own work, so that a busy computer does not count
  });
});

/* Two devices, and somebody who edits the file by hand, doing random things. After every step
   everything typed on a device has to be there, and nothing of the others may be hidden.
   An export is pasted on GitHub right away or a little later, when more has happened on the device.
   A failure prints what happened. The same number does the same things again. */
describe('random rounds', () => {
  function rounds(play) {
    for (let seed = 1; seed <= 400; seed++) {
      let x = seed, n = 0; const log = [];
      const random = () => (x = x * 48271 % 2147483647) / 2147483647, below = max => Math.floor(random() * max);
      random(); random();   // the first numbers are still close to the seed
      const dice = { below, coin: () => random() < .5, pick: list => list[below(list.length)], word: who => who + '-' + ++n, say: line => log.push(line) };
      try { play(dice); } catch (e) { e.message = `round ${seed}: ${e.message}\n  ${log.join('\n  ')}`; throw e; }
    }
  }
  // The file has to differ exactly when the app says that there is something to share.
  const checkExport = (d, f) => equal(d.pending === 0, d.export() === text(f), `${d.name} says ${d.pending} to share`);

  test('projects', () => rounds(({ below, coin, pick, word, say }) => {
    let f = file(); const taken = [];   // projects somebody took out of the file, which may come back
    // typed: 'project field' -> what this device has to show there. off: the projects removed on it.
    const devices = ['phone', 'desktop'].map(name => Object.assign(new Device(f), { name, typed: new Map(), off: new Set() }));
    const at = (p, field) => ['next', 'notes'].includes(field) ? p[field] : done(p, field);
    const forget = (d, id, fields) => { for (const k of [...d.typed.keys()]) { const [of, field] = k.split(' '); if (of === id && (!fields || fields.includes(field))) d.typed.delete(k); } };
    const settle = d => {
      const inFile = id => d.shared.projects.find(p => p.id === id);
      for (const id of d.off) if (!inFile(id)) d.off.delete(id);
      for (const [k, v] of d.typed) {   // the file says the same, or no longer has that step: from here on it is the file that counts
        const [id, field] = k.split(' '), p = inFile(id);
        if (p && [v, undefined].includes(at(p, field))) d.typed.delete(k);
      }
      return d;
    };
    const refresh = d => settle(d.sync(f));
    const byHand = {
      text() { const p = pick(f.projects), field = pick(['next', 'notes']); if (!p) return; p[field] = word('theirs'); say(`file: ${p.id} ${field} = ${p[field]}`); },
      tick() { const p = pick(f.projects), s = p && pick(p.steps); if (s) { s.done = !s.done; say(`file: ${p.id} ${s.text} = ${s.done}`); } },
      step() { const p = pick(f.projects); if (!p) return; if (coin()) p.steps.splice(below(p.steps.length), 1); else p.steps.push({ text: word('Step'), done: coin() }); say(`file: ${p.id} has ${p.steps.map(s => s.text)}`); },
      add() { f.projects.splice(below(4), 0, project(word('new'), { steps: steps('One', 'x Two') })); say('file: a new project'); },
      take() { if (f.projects.length > 2) { taken.push(...f.projects.splice(below(f.projects.length), 1)); say('file: without ' + taken.at(-1).id); } },
      back() { const p = taken.shift(); if (p) { f.projects.push(p); say(`file: ${p.id} is back`); } },
    };
    const onDevice = {
      text(d) { const p = pick(d.all), field = pick(['next', 'notes']), v = word('mine'); if (!p) return; d.edit(p.id, { [field]: v }); d.typed.set(p.id + ' ' + field, v); say(`${d.name}: ${p.id} ${field} = ${v}`); },
      tick(d) { const p = pick(d.all), s = p && pick(p.steps); if (s) { d.tick(p.id, s.text, !s.done); d.typed.set(p.id + ' ' + s.text, !s.done); say(`${d.name}: ${p.id} ${s.text} = ${!s.done}`); } },
      add(d) { const v = word('mine'), id = d.add({ name: v, next: v }); d.typed.set(id + ' next', v); say(`${d.name}: new project ${id}`); },
      remove(d) { if (d.all.length < 3) return; const { id, local } = pick(d.all); d.remove(id); forget(d, id); if (local !== 'added') d.off.add(id); say(`${d.name}: removes ${id}`); },
      undo(d) { const p = pick(d.all.filter(p => p.local === 'edited')); if (p) { d.undo(p.id); forget(d, p.id); say(`${d.name}: undoes ${p.id}`); } },
      settle(d) {
        const p = pick(d.all.filter(p => p.clash?.length)); if (!p) return;
        if (coin()) { d.keepMine(p.id); say(`${d.name}: keeps its ${p.id}`); } else { d.takeTheirs(p.id); forget(d, p.id, p.clash); say(`${d.name}: takes their ${p.id}`); }
        deepEqual(d.show(p.id).clash || [], [], 'the clash is settled');
      },
      restart(d) { d.restart(); },
      share(d) {
        const out = d.export(), more = below(4); say(d.name + ': exports');
        for (let i = 0; i < more; i++) { onDevice[pick(['text', 'tick', 'add', 'remove', 'undo', 'settle'])](d); settle(d); }
        f = JSON.parse(out); say(d.name + ': that export is on GitHub'); refresh(d);
        if (!more) equal(d.pending, 0, 'its own export leaves nothing to share');
      },
    };
    for (let i = 0; i < 25; i++) {
      if (coin()) pick(Object.values(byHand))(); else { const d = refresh(pick(devices)); pick(Object.values(onDevice))(d); settle(d); }
      const d = refresh(pick(devices)), shown = new Map(d.all.map(p => [p.id, p]));
      equal(shown.size, d.all.length, 'an id twice');
      for (const p of f.projects) {
        const here = shown.get(p.id); equal(!here, d.off.has(p.id), `${d.name} ${here ? 'shows' : 'does not show'} ${p.id}`); if (!here) continue;
        deepEqual(here.steps.map(s => s.text), p.steps.map(s => s.text), `${d.name}: the steps of ${p.id}`);
        for (const field of ['next', 'notes', ...p.steps.map(s => s.text)]) equal(at(here, field), d.typed.get(p.id + ' ' + field) ?? at(p, field), `${d.name}: ${p.id} ${field}`);
      }
      for (const [k, v] of d.typed) { const [id, field] = k.split(' '); if (shown.has(id)) equal(at(shown.get(id), field), v, `${d.name} typed ${k}`); }
      checkExport(d, f);
    }
  }));

  test('queues', () => rounds(({ below, coin, pick, word, say }) => {
    let f = file(); const taken = [];
    // did: 'queue task' -> 'working' or 'done', for what this device did itself. gone: the tasks deleted on it. sent: prompts without an answer yet.
    const devices = ['phone', 'desktop'].map(name => Object.assign(new Device(f), { name, did: new Map(), gone: new Set(), sent: [] }));
    const queue = () => pick(Board.QUEUES), anyTask = d => pick(Board.QUEUES.flatMap(k => d.queues[k].map(t => ({ k, t, key: k + ' ' + t.sid })))) || {};
    const inFile = (d, key) => { const [k, id] = key.split(' '); return d.shared.queues[k].find(s => s.id === id); };
    const secrets = d => (JSON.stringify(d.queues).match(/SECRET-\d+/g) || []).sort();
    const settle = d => {
      for (const [key, s] of d.did) if (!inFile(d, key) || s === 'done' && inFile(d, key).status === 'done') d.did.delete(key);
      for (const key of d.gone) if (!inFile(d, key)) d.gone.delete(key);
    };
    const refresh = d => {
      const before = secrets(d), last = d.shared, orders = Board.QUEUES.map(k => d.order(k));
      if (d.sync(f).shared !== last) settle(d);
      deepEqual(secrets(d), before, `${d.name}: a refresh keeps its own tasks and answers`);
      Board.QUEUES.forEach((k, i) => {
        const now = d.order(k), order = (list, known) => list.map(t => t.id || t).filter(id => known.includes(id));
        const here = order(orders[i], now), there = order(last.queues[k], here);   // how the tasks that are still there stood on the device and in the file before
        if (here.join() === there.join()) deepEqual(now, order(f.queues[k], now), `${d.name}: the shared order in ${k}`);
        else deepEqual(order(now, here), here, `${d.name}: its own order in ${k}`);
      });
      return d;
    };
    const byHand = {
      status() { const q = f.queues[queue()], t = pick(q); if (t) { t.status = pick(Board.TASK_STATUSES); say(`file: ${t.id} is ${t.status}`); } },
      title() { const q = f.queues[queue()], t = pick(q); if (t) { t.title = word('Title'); say(`file: ${t.id} is called ${t.title}`); } },
      order() { const k = queue(), q = f.queues[k]; if (q.length) { q.splice(below(q.length), 0, q.pop()); say(`file: ${k} is ${q.map(t => t.id)}`); } },
      add() { const k = queue(), t = task(word('task')); f.queues[k].splice(below(4), 0, t); say(`file: ${t.id} is new in ${k}`); },
      take() { const k = queue(), [t] = f.queues[k].splice(below(3), 1); if (t) { taken.push({ k, t }); say(`file: ${t.id} is out of ${k}`); } },
      back() { const { k, t } = taken.shift() || {}; if (t) { const to = coin() ? k : queue(); f.queues[to].splice(below(4), 0, t); say(`file: ${t.id} is back, in ${to}`); } },
    };
    const onDevice = {
      own(d) { const k = queue(), t = word('SECRET'); d.queues[k].splice(below(4), 0, own(t.toLowerCase(), { t })); say(`${d.name}: ${t} is its own task in ${k}`); },
      order(d) { const k = queue(), q = d.queues[k], n = 1 + below(3); if (q[n]) { [q[n - 1], q[n]] = [q[n], q[n - 1]]; say(`${d.name}: ${k} is ${q.map(t => t.id)}`); } },
      remove(d) { const { k, t, key } = anyTask(d); if (!t) return; d.queues[k] = d.queues[k].filter(x => x !== t); d.sent = d.sent.filter(x => x.t !== t); d.did.delete(key); if (t.sid) d.gone.add(key); say(`${d.name}: deletes ${t.id}`); },
      send(d) { const { t, key } = anyTask(d); if (!t || Board.runningHere(t)) return; d.sent.push({ t, key, was: d.did.get(key), ...d.send(t) }); if (t.sid) d.did.set(key, 'working'); say(`${d.name}: sends ${t.id}`); },
      end(d) {
        const { t, key, was, answer, fail } = d.sent.shift() || {}; if (!t) return;
        if (coin()) { answer(word('SECRET')); if (t.sid) d.did.set(key, 'done'); say(`${d.name}: an answer for ${t.id}`); return; }
        if (t.sid) { if (was) d.did.set(key, was); else d.did.delete(key); }
        fail(); say(`${d.name}: ${t.id} could not be sent`);
      },
      done(d) { const { t, key } = anyTask(d); if (!t || t.s !== 'working' || d.sent.some(x => x.t === t)) return; t.s = 'done'; delete t.away; if (t.sid) d.did.set(key, 'done'); say(`${d.name}: ${t.id} is marked done`); },
      restart(d) { d.restart(); d.sent = []; },
      share(d) {
        const out = d.export(), more = below(4); say(d.name + ': exports');
        for (let i = 0; i < more; i++) { onDevice[pick(['own', 'order', 'remove', 'send', 'end', 'done'])](d); settle(d); }
        const finished = Object.values(d.queues).flat().filter(t => t.sid && t.s === 'done');
        f = JSON.parse(out); say(d.name + ': that export is on GitHub'); refresh(d);
        if (!more) equal(d.pending, 0, 'its own export leaves nothing to share');
        for (const t of finished) equal(t.s, 'done', `${d.name}: ${t.id} was finished here`);
      },
    };
    for (let i = 0; i < 40; i++) {
      if (coin()) pick(Object.values(byHand))(); else { const d = refresh(pick(devices)); pick(Object.values(onDevice))(d); settle(d); }
      const d = refresh(pick(devices));
      for (const k of Board.QUEUES) {
        const ids = d.queues[k].map(t => t.id), gone = f.queues[k].filter(s => d.gone.has(k + ' ' + s.id)).length;
        equal(new Set(ids).size, ids.length, `${d.name}: an id twice in ${k}: ${ids}`);
        equal(d.order(k).length, f.queues[k].length - gone, `${d.name}: the shared tasks in ${k}`);
        for (const s of f.queues[k]) {
          const t = d.queues[k].find(t => t.sid === s.id), did = d.did.get(k + ' ' + s.id); if (!t) continue;
          deepEqual([t.s, Board.runningHere(t)], [did || s.status, did === 'working'], `${d.name}: ${s.id}`);
          if (t.s === 'queued') deepEqual([t.t, t.p, t.pid], [s.title, s.prompt, s.project], `${d.name}: ${s.id}`);
        }
      }
      for (const { t } of d.sent) ok(Object.values(d.queues).flat().includes(t), `${d.name}: the prompt sent for ${t.id} lost its task`);
      doesNotMatch(d.export(), /SECRET/);
      checkExport(d, f);
    }
  }));
});
