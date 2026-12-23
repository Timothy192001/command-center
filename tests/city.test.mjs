// Tests for the AI City (city.js) without a page: the map, the ways through it, the life in it, the camera and the names.
//   node --test tests/city.test.mjs
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), Board = require('../board.js'), Crew = require('../crew.js'), City = require('../city.js');
const { ok, equal, deepEqual } = assert, { abs, hypot, min, max, sin, cos, tan, PI } = Math;
const MAPS = [true, false], REAL = JSON.parse(fs.readFileSync(new URL('../projects.json', import.meta.url)));
const world = file => { const shared = Board.read(file); return { shared, projects: Crew.projects({ shared, mine: Board.blank() }) }; };
const town = file => { const w = world(file), crew = Crew.robots(w); return { crew, ...Crew.city(crew, w.projects) }; };
const task = (id, title, status, project = '') => ({ id, title, status, project });
const CAST = town({
  projects: [{ id: 'fort', name: 'Fort', status: 'In Progress', domain: 'game-forge', owners: ['Claude'] }, { id: 'reels', name: 'Reels', status: 'In Progress', domain: 'content-studio', owners: ['Jarvis'] }, { id: 'app', name: 'Study App', status: 'In Progress', domain: 'content-studio', owners: ['ChatGPT'] }, { id: 'house', name: 'Open house', status: 'Queued', domain: 'real-estate', owners: ['ChatGPT'] }],
  queues: { claude: [task('a', 'Build the walls', 'working', 'fort'), task('b', 'Paint the gate', 'working', 'fort')], chatgpt: [task('c', 'Fix the search', 'working', 'app'), task('d', 'Write the listing', 'queued', 'house')], grok: [task('e', 'Cut the video', 'working', 'reels')] },
  agents: [{ id: 'quant', status: 'review', review: 'Pick a model', updated: Board.today() }],
}).walkers;
// Everything that happens in `minutes`, looked at thirty times a second.
function watch(tall, cast, minutes, look, seed = 3) { const p = City.plan(tall), life = City.life(p, cast, seed); for (let i = 0; i < minutes * 1800; i++) { life.step(1 / 30); look(life, p, i / 30); } return life; }

describe('the map', () => {
  test('all seven buildings and the park are on it, none on top of another, and each has its door on its own block', () => {
    for (const tall of MAPS) {
      const p = City.plan(tall), all = Object.values(p.places); deepEqual(all.map(b => b.id).sort(), Crew.PLACES.map(q => q.id).sort()); equal(p.blocks.length, 24); for (const id of ['park', 'amphi', 'garden', 'grove']) ok(p.blocks.find(b => b.id === id)?.byPlaza, id);
      all.forEach((a, i) => { for (const b of all.slice(0, i)) ok(abs(a.x - b.x) > (a.w + b.w) / 2 || abs(a.z - b.z) > (a.d + b.d) / 2, a.id + ' and ' + b.id); const k = p.blocks[a.block]; equal(k.id, a.id); ok(abs(a.x - k.x) + a.w / 2 <= City.BLOCK / 2 && abs(a.z - k.z) + a.d / 2 <= City.BLOCK / 2, a.id + ' stands on the pavement'); equal(p.nodes[a.step].kind, 'door'); });
      for (const b of all) ok(hypot(max(0, abs(b.x) - b.w / 2), max(0, abs(b.z) - b.d / 2)) > City.PLAZA - .35, b.id + ' stands on the plaza');
    }
  });
  test('there is a way from everywhere to everywhere, and none of it leads over a street without a crossing, or through a wall', () => {
    for (const tall of MAPS) {
      const p = City.plan(tall); for (let to = 1; to < p.nodes.length; to++) { const way = City.route(p, 0, to); equal(way.at(-1), to); let at = 0; for (const n of way) { ok(p.nodes[at].ways.some(w => w.to === n)); at = n; } }
      for (const l of p.links) { const a = p.nodes[l.a], b = p.nodes[l.b]; for (let t = 0; t <= 1; t += .05) { const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t; ok(City.walkable(p, x, z), `${l.kind} at ${x.toFixed(2)} ${z.toFixed(2)}`); } }
      ok(p.links.filter(l => l.kind === 'cross').length === p.crossings.length && p.crossings.length >= 40);
      ok(!City.walkable(p, p.crossings[0].x + (p.crossings[0].way === 'x' ? 0 : 1.6), p.crossings[0].z + (p.crossings[0].way === 'x' ? 1.6 : 0)), 'next to a crossing is the street');
    }
  });
  test('three times the blocks it had, with the plaza in the middle, and every street that meets the canal has a bridge over it', () => {
    for (const tall of MAPS) {
      const p = City.plan(tall), n = p.streets.filter(s => s.way === 'z').length; ok(p.x * p.z * 4 > 2.5 * 410, 'as large as three of the old ones'); equal(p.bridges.length, n); equal(p.crossings.filter(c => c.bridge).length, n * 2); ok(!p.canal.cars);
      for (const b of p.blocks) ok(abs(b.z - p.canal.at) >= (City.BLOCK + p.canal.gap) / 2 - 1e-6, b.id + ' stands in the canal'); ok(!City.walkable(p, p.x - 3, p.canal.at), 'nobody walks on water'); for (const b of p.bridges) for (const s of [-1, 1]) ok(City.walkable(p, b.x + s * (City.ROAD / 2 + .4), b.z)); for (const k of ['x', 'z']) ok(abs(p.blocks.filter(b => b.byPlaza).reduce((t, b) => t + b[k], 0)) < 1e-6);
    }
  });
});

describe('life in the city', () => {
  test('in five minutes everybody walks, works, chats and sits, nobody steps off the pavement, and no car touches anybody', () => {
    for (const tall of MAPS) {
      const seen = new Set(), walked = new Map(); let near = 0, n = 0;
      watch(tall, CAST, 5, (life, p) => {
        const A = life.actors; for (const a of A) {
          const x = a.x + a.ox, z = a.z + a.oz; seen.add(a.doing); for (const v of [x, z, a.yaw, a.inside, a.speed]) ok(Number.isFinite(v)); if (a.inside < .1) ok(City.walkable(p, x, z, .16), `${a.key} ${a.doing} at ${x.toFixed(2)} ${z.toFixed(2)}`);
          const w = walked.get(a.key); if (w) { const d = hypot(a.x - w.x, a.z - w.z); ok(d < .12, a.key + ' jumps'); w.far += d; w.x = a.x; w.z = a.z; } else walked.set(a.key, { x: a.x, z: a.z, far: 0 });
          if (a.kind === 'cross') for (const c of life.cars) if (c.rest <= 0) { const side = c.street.way === 'x'; ok(!(abs(c.x - x) < (side ? .7 : .45) && abs(c.z - z) < (side ? .45 : .7)), `a car hits ${a.key}`); }
        }
        for (let i = 0; i < A.length; i++) for (let j = 0; j < i; j++) if (A[i].inside < .2 && A[j].inside < .2) { n++; if (hypot(A[i].x + A[i].ox - A[j].x - A[j].ox, A[i].z + A[i].oz - A[j].z - A[j].oz) < .22) near++; }
      });
      for (const d of ['walk', 'work', 'chat', 'sit', 'wait']) ok(seen.has(d), d); for (const a of CAST) ok(walked.get(a.key).far > (a.state === 'review' ? 1 : 25), a.key + ' hardly moves'); ok(near / n < .004, `they walk through each other: ${near} of ${n}`);
    }
  });
  test('cars stop at red lights, keep their distance, never get stuck for good, and the two streets of a junction never both go', () => {
    for (const tall of MAPS) {
      const moved = new Map(), was = new Map(); let waited = 0;
      watch(tall, CAST, 4, (life, p) => {
        for (const j of p.junctions) if (j.lights) ok(life.signal(j, 'x') === 'stop' || life.signal(j, 'z') === 'stop');
        for (const c of life.cars) {
          if (c.rest > 0) { was.delete(c); continue; } const at = was.get(c); if (at !== undefined) { moved.set(c, (moved.get(c) || 0) + abs(c.at - at)); if (c.v < .05) waited++; for (const j of p.junctions) if (j.lights && abs((c.street.way === 'x' ? j.z : j.x) - c.street.at) < .01) { const line = (c.street.way === 'x' ? j.x : j.z) - c.dir * (City.ROAD / 2 + .95); if ((line - at) * c.dir > 0 && (line - c.at) * c.dir <= 0) ok(life.signal(j, c.street.way) !== 'stop', 'through a red light'); } } was.set(c, c.at);
          for (const o of life.cars) if (o !== c && o.rest <= 0 && o.street === c.street && o.dir === c.dir && o.side === c.side) ok(abs(o.at - c.at) > .9, 'two cars in one place');
        }
      }); ok(waited > 200); for (const c of moved.keys()) ok(moved.get(c) > 90, 'a car that hardly moves: ' + moved.get(c));
    }
  });
  test('whoever has a job goes to the place where it is done, and says so on the way and in there', () => {
    const been = new Map(); let walking = 0, inside = 0;
    watch(true, CAST, 6, life => { for (const a of life.actors) if (a.errand) { if (a.doing === 'walk') { walking++; equal(City.where(a), 'Walking to the ' + a.errand.place); } if (a.doing === 'work') { inside++; equal(a.place, a.errand.place); equal(City.where(a), 'Working in the ' + a.place); been.set(a.key, (been.get(a.key) || new Set()).add(a.errand.kind + ' ' + a.errand.text)); } ok(City.thought(a).includes(a.errand.text)); } });
    ok(walking && inside); for (const c of CAST) for (const e of c.errands) ok(been.get(c.key)?.has(e.kind + ' ' + e.text), `${c.key} never got to "${e.text}"`);
    equal(CAST.find(c => c.key === 'claude').errands[0].place, 'game-studio'); equal(CAST.find(c => c.key === 'chatgpt').errands[0].place, 'code-lab');
  });
  test('whoever needs Timothy waits for him on the plaza, and says what for', () => {
    const life = watch(true, CAST, 1.5, () => {}), q = life.actors.find(a => a.key === 'quant'); equal(q.doing, 'wait'); ok(hypot(q.x, q.z) < City.PLAZA); equal(City.thought(q), 'Pick a model'); equal(City.where(q), 'Waiting for you on the plaza');
  });
  test('a chat always has two sides', () => { watch(false, CAST, 3, life => { for (const a of life.actors) if (a.doing === 'chat') { ok(a.mate); ok(hypot(a.x - a.mate.x, a.z - a.mate.z) < 1.4); } }); });
  test('a change on the board changes their minds without anybody jumping, and who is new steps out of a headquarters', () => {
    const p = City.plan(true), life = City.life(p, CAST, 5); for (let i = 0; i < 900; i++) life.step(1 / 30); const was = new Map(life.actors.map(a => [a.key, [a.x, a.z]]));
    const next = CAST.filter(c => c.key !== 'claude+1').map(c => c.key === 'claude' ? { ...c, errands: [{ place: 'code-lab', kind: 'live', text: 'Something else', project: '' }] } : c); next.push({ ...CAST[0], key: 'newcomer', id: 'newcomer', hq: 'grok-hq', errands: [] }); life.set(next);
    deepEqual(life.actors.map(a => a.key), next.map(c => c.key)); for (const a of life.actors) if (was.has(a.key)) deepEqual([a.x, a.z], was.get(a.key)); const n = life.actors.at(-1); equal(n.node, p.places['grok-hq'].step);
    let there = false; for (let i = 0; i < 5400 && !there; i++) { life.step(1 / 30); const a = life.actors.find(a => a.key === 'claude'); there = a.doing === 'work' && a.errand?.text === 'Something else'; } ok(there, 'claude does the new job');
  });
  test('for somebody who wants no motion everybody stands where they belong, each in a place of their own', () => {
    for (const tall of MAPS) { const p = City.plan(tall), life = City.life(p, CAST, 1); life.settle(); const A = life.actors; A.forEach((a, i) => { for (const b of A.slice(0, i)) ok(hypot(a.x - b.x, a.z - b.z) > .3, a.key + ' and ' + b.key); }); equal(A.find(a => a.key === 'claude').place, 'game-studio'); equal(A.find(a => a.key === 'quant').doing, 'wait'); }
  });
  test('an empty city, a crowd, and somebody from nowhere are no problem', () => {
    const p = City.plan(true); City.life(p, []).step(5); const many = Array.from({ length: 30 }, (_, i) => ({ ...CAST[i % CAST.length], key: 'x' + i, hq: i % 7 ? 'claude-hq' : 'the moon', errands: i % 5 ? [] : [{ place: 'the moon', kind: 'live', text: 'Dig' }] })), life = City.life(p, many); for (let i = 0; i < 3000; i++) life.step(1 / 20); for (const a of life.actors) ok(Number.isFinite(a.x + a.z)); life.settle();
  });
});

describe('who goes where, by what the board says', () => {
  test('every AI of the real board is in the city, a project belongs to one place, and only what is on the board is shown', () => {
    const { crew, places, walkers } = town(REAL), w = world(REAL); deepEqual([...new Set(walkers.map(a => a.id))], crew.map(r => r.id)); equal(new Set(walkers.map(a => a.key)).size, walkers.length);
    const home = places.filter(p => !p.office).flatMap(p => p.projects.map(x => x.id)); deepEqual([...home].sort(), w.projects.map(p => p.id).sort()); for (const a of walkers) { ok(places.some(p => p.id === a.hq)); equal(a.color, Crew.OFFICES.find(o => o.id === a.office).color); }
    const known = JSON.stringify(REAL); for (const a of walkers) for (const e of a.errands) ok(known.includes(JSON.stringify(e.text).slice(1, -1)) || w.projects.some(p => p.name === e.text) || e.text === 'Working', e.text);
  });
  test('games go to the Game Studio, videos to the Content Studio, houses to the Real Estate Hub, apps to the Code Lab', () => {
    const at = (name, domain) => Crew.placeOf(world({ projects: [{ id: 'x', name, domain, status: 'Active' }] }).projects[0]);
    equal(at('Fort', 'game-forge'), 'game-studio'); equal(at('Every Chapter Reels', 'content-studio'), 'content-studio'); equal(at('Bible Study App', 'content-studio'), 'code-lab'); equal(at('Listings', 'real-estate'), 'real-estate-hub'); equal(at('Budget tool', 'memory-cortex'), 'code-lab');
  });
  test('an AI with several jobs running is there once for each, three times at most, and every job is somebody\u2019s', () => {
    const jobs = n => town({ projects: [], queues: { claude: Array.from({ length: n }, (_, i) => task('t' + i, 'Job ' + i, 'working')) } }).walkers.filter(a => a.id === 'claude');
    deepEqual([0, 1, 2, 3, 6].map(n => jobs(n).length), [1, 1, 2, 3, 3]); deepEqual(jobs(6).flatMap(a => a.errands.map(e => e.text)).sort(), Array.from({ length: 6 }, (_, i) => 'Job ' + i));
  });
});

/* ---------- the picture ---------- */
const LENS = 24 * PI / 180, SCREENS = [['phone', 390, 844, 74, 100], ['small phone', 360, 640, 74, 100], ['phone on its side', 844, 390, 30, 56], ['tablet', 768, 1024, 80, 110], ['computer', 1440, 900, 100, 90], ['laptop with the systems panel', 988, 720, 100, 90]];
const see = (c, v, zoom, w, h, [x, y, z]) => { const st = sin(v.tilt), ct = cos(v.tilt), s = sin(v.yaw), k = cos(v.yaw), dx = x - c.x, dy = y - c.y, dz = z - c.z, size = zoom / (c.far - (dx * s * ct + dy * st + dz * k * ct)); return [w / 2 + (dx * k - dz * s) * size, h / 2 - (dy * ct - (dx * s + dz * k) * st) * size]; };
describe('the camera', () => {
  test('all that matters in the city fits next to the header and the dock on every screen, and touches two of the edges', () => {
    for (const [name, w, H, top, bottom] of SCREENS) {
      const h = H - top - bottom, tall = City.suits(w, h), p = City.plan(tall), v = City.VIEW[tall ? 'tall' : 'wide'], zoom = H / 2 / tan(LENS / 2), c = City.frame(City.outline(p), { ...v, zoom, w, h }), at = City.outline(p).map(q => see(c, v, zoom, w, h, q)), xs = at.map(q => q[0]), ys = at.map(q => q[1]);
      ok(min(...xs) > -1 && max(...xs) < w + 1 && min(...ys) > -1 && max(...ys) < h + 1, name); ok(max(...xs) - min(...xs) > w - 2 || max(...ys) - min(...ys) > h - 2, name + ': it could be bigger'); equal(tall, w < h, name);
    }
  });
});
describe('what is built', () => {
  const THREE = require('../three.min.js');
  test('nothing sticks out of the canal but its bridges, every building has a sign, and what there is many times is only listed, not built', () => {
    for (const tall of MAPS) {
      const p = City.plan(tall), b = City.build(THREE, p), at = b.solid.at, bad = []; for (let i = 0; i < at.length; i += 3) if (abs(at[i + 2] - p.canal.at) < p.canal.gap / 2 - .1 && abs(at[i]) < p.x && at[i + 1] > -.33 && !p.bridges.some(q => abs(at[i] - q.x) < q.w / 2 + .1)) bad.push(at.slice(i, i + 3)); deepEqual(bad.slice(0, 3), []);
      deepEqual(b.signs.map(s => s.id).sort(), Object.keys(p.places).sort()); equal(b.pads.length, 3); ok(b.holos.length >= 4); for (const kind of ['leaf', 'pine', 'lamp', 'tower', 'stack', 'home', 'pole', 'bench']) ok(b.many[kind].length > 3, kind); for (const v of [...at, ...b.glow.at, ...b.water.at]) if (!Number.isFinite(v)) throw new Error('a point is nowhere'); ok(at.length / 9 < 60000, 'too many triangles');
    }
  });
});
describe('the names', () => {
  const area = { left: 0, top: 60, right: 390, bottom: 740 }, rnd = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const boxes = (n, r, w = 104) => Array.from({ length: n }, (_, i) => ({ x: r() * 390, y: 60 + r() * 680, w: i < 5 ? 86 : w, h: i < 5 ? 34 : 27, fixed: i < 5, rank: i, dx: 0, dy: 0 }));
  const over = (a, b) => abs(a.X - b.X) < (a.w + b.w) / 2 - .05 && abs(a.Y - b.Y) < (a.h + b.h) / 2 - .05;
  test('whatever is shown covers nothing else and stays in view; signs never move; what matters most is kept', () => {
    for (let seed = 1; seed < 400; seed++) {
      const r = rnd(seed), list = boxes(17, r); list.slice(0, 5).forEach((b, i) => { b.x = 60 + i % 3 * 130; b.y = 150 + i * 120; }); City.untangle(list, area); const shown = list.filter(b => !b.hide);
      shown.forEach((a, i) => { for (const b of shown.slice(0, i)) ok(!over(a, b), 'seed ' + seed); if (!a.fixed) ok(a.X - a.w / 2 >= -.1 && a.X + a.w / 2 <= 390.1 && a.Y - a.h / 2 >= 59.9 && a.Y + a.h / 2 <= 740.1); else deepEqual([a.X, a.Y], [a.x, a.y]); }); ok(shown.length >= 13, 'seed ' + seed + ': ' + shown.length);
    }
  });
  test('with no room for all of them the least important one goes', () => { const list = [0, 1, 2].map(i => ({ x: 50, y: 15, w: 90, h: 20, rank: i, dx: 0, dy: 0 })); City.untangle(list, { left: 0, top: 0, right: 100, bottom: 30 }); deepEqual(list.map(b => !!b.hide), [true, true, false]); });
  test('standing still they do not tremble', () => { const list = boxes(17, rnd(5)); for (let i = 0; i < 240; i++) City.untangle(list, area, 3, 1 / 60); const was = list.map(b => [b.X, b.Y]); City.untangle(list, area, 3, 1 / 60); list.forEach((b, i) => { if (!b.fixed && !b.hide) ok(hypot(b.X - was[i][0], b.Y - was[i][1]) < 1.5); }); });
});
