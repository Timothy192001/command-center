// Tests for the 3D office (office.js) without a page: who sits where, whether everybody and every name fits next to
// everything else on the screen, and how a robot moves.   node --test tests/office.test.mjs
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), Board = require('../board.js'), Crew = require('../crew.js'), Office = require('../office.js');
const { ok, equal, deepEqual } = assert, { sin, cos, abs, min, max, hypot, tan, PI } = Math;

// What is free on the office screen: the window without the header, the dock and the systems panel, as measured in the real page.
const SCREENS = [
  { name: 'phone', w: 390, h: 844, top: 61, bottom: 185, right: 0, bar: 84 },
  { name: 'small phone', w: 360, h: 640, top: 61, bottom: 185, right: 0, bar: 84 },
  { name: 'phone on its side', w: 844, h: 390, top: 27, bottom: 94, right: 0, bar: 50 },
  { name: 'desktop with the systems panel', w: 1440, h: 900, top: 92, bottom: 141, right: 292 },
  { name: 'desktop without it', w: 1440, h: 900, top: 92, bottom: 141, right: 0 },
  { name: 'laptop with the systems panel', w: 1280, h: 720, top: 92, bottom: 141, right: 292 },
];
const area = s => ({ left: 0, top: s.top, right: s.w - s.right, bottom: s.h - s.bottom });
const room = (s, more = 0) => [s.w - s.right, s.h - s.top - s.bottom + more];
const TEAMS = [[3, 3, 4], [1, 1, 1], [1], [4], [2, 5], [5, 5, 4], [0, 3, 4], [1, 6, 1], [2, 2, 2], [7, 1]];      // how many work in each office; the first is what the real board has
const everywhere = f => { for (const s of SCREENS) for (const n of TEAMS) f(s, n, Office.plan(n, ...room(s)), `${n.join('-')} on a ${s.name}`); };

// The camera of the page: it looks at c from c.far away. Gives the place of a point on the screen, in px.
const LENS = 16 * PI / 180, SWAY = .05;
const camera = (s, p) => {
  const [w, h] = room(s), pad = min(w, h) * .02 + 2, zoom = s.h / 2 / tan(LENS / 2), c = Office.frame(Office.outline(p), { tilt: p.tilt, zoom, w: w - pad * 2, h: h - pad * 2, sway: SWAY });
  return { zoom, far: c.far, see(x, y, z, yaw = 0, tilt = p.tilt) {
    const d = [x - c.x, y - c.y, z - c.z], dot = v => v[0] * d[0] + v[1] * d[1] + v[2] * d[2], size = zoom / (c.far - dot([sin(yaw) * cos(tilt), sin(tilt), cos(yaw) * cos(tilt)]));
    return [w / 2 + dot([cos(yaw), 0, -sin(yaw)]) * size, s.top + h / 2 - dot([-sin(yaw) * sin(tilt), cos(tilt), -cos(yaw) * sin(tilt)]) * size];
  } };
};
const inside = (a, [x, y], ex = 0, ey = 0) => x - ex >= a.left - .5 && x + ex <= a.right + .5 && y - ey >= a.top - .5 && y + ey <= a.bottom + .5;

describe('the office: who sits where', () => {
  const sum = list => list.reduce((a, b) => a + b, 0);
  test('everybody gets a seat in their own office, on every screen, and always the same one', () => {
    everywhere((s, n, p, what) => {
      equal(p.seats.length, sum(n), what); deepEqual(p.rooms.map(o => o.team), n.flatMap((c, i) => c ? [i] : []), what);
      n.forEach((c, team) => equal(p.seats.filter(q => q.team === team).length, c, what));
      for (const q of p.seats) { for (const k of ['x', 'y', 'z', 'yaw']) ok(Number.isFinite(q[k]), what + ' ' + k); equal(p.rooms[q.room].team, q.team, what); equal(q.y, p.rooms[q.room].y, what); }
      deepEqual(p.seats.map(q => q.team), [...p.seats.map(q => q.team)].sort((a, b) => a - b), what + ': in the order of the offices'); deepEqual(Office.plan(n, ...room(s)), p, what);
    });
  });
  test('the offices do not overlap: next to each other, or each on top of the one in front', () => {
    everywhere((s, n, p, what) => p.rooms.forEach((o, i) => { const b = p.rooms[i - 1]; if (b) ok(p.stack ? o.back >= b.front - .031 && o.y <= b.y - b.wall + 1e-9 : o.x0 > b.x1, what); }));
  });
  test('no two desks touch, and every desk with its chair stands inside its office', () => {
    everywhere((s, n, p, what) => {
      const desk = p.seats.map(q => [q.x + sin(q.yaw) * .35, q.z + cos(q.yaw) * .35]);
      desk.forEach((a, i) => { for (let j = 0; j < i; j++) if (p.seats[i].y === p.seats[j].y) ok(hypot(a[0] - desk[j][0], a[1] - desk[j][1]) > 1.6, what); });
      for (const q of p.seats) { const o = p.rooms[q.room]; for (const [x, z] of [[-.7, 1.02], [.7, 1.02], [-.7, .32], [.7, .32], [0, -.42]]) { const X = q.x + x * cos(q.yaw) + z * sin(q.yaw), Z = q.z - x * sin(q.yaw) + z * cos(q.yaw); ok(X > o.x0 + .06 && X < o.x1 - .06 && Z < o.front && Z > o.back + .3, `${what}: ${X},${Z}`); } }
    });
  });
  test('the furniture stands inside the offices, and not in a desk', () => {
    everywhere((s, n, p, what) => { for (const t of p.spots) { ok(p.rooms.some(o => o.y === t.y && t.x - .3 >= o.x0 && t.x + .3 <= o.x1 && t.z <= o.front && t.z - .2 >= o.back), what); for (const q of p.seats) if (q.y === t.y) ok(abs(q.x - t.x) > .95 || abs(q.z - t.z) > .6, what); } });
  });
  test('whoever leads an office has the best place in its front row', () => {
    everywhere((s, n, p, what) => { for (const o of p.rooms) { const all = p.seats.filter(q => q.team === o.team), front = all.filter(q => q.row === 0), off = q => abs(q.x - o.x); equal(all[0].row, 0, what); ok(off(all[0]) <= min(...front.map(off)) + .13, what); } });
  });
  test('nobody sits right behind somebody else when both rows are half full', () => {
    const p = Office.plan([3, 3, 4], ...room(SCREENS[3])); for (const q of p.seats) for (const o of p.seats) if (o.room === q.room && o.row === q.row - 1) ok(abs(o.x - q.x) > .5 || p.rooms[q.room].rows[0] === p.rooms[q.room].rows[1]);
  });
  test('storeys on a phone, side by side on a desktop and on a phone on its side', () => {
    const [phone, small, side, desk] = SCREENS.map(s => Office.plan([3, 3, 4], ...room(s)));
    ok(phone.stack && small.stack && !side.stack && !desk.stack); deepEqual(phone.rooms.map(o => o.rows), [[3], [3], [4]]); for (const o of desk.rooms) ok(o.rows.length <= 2);
  });
  test('odd numbers do no harm: nobody at all, too many, no room', () => {
    for (const none of [0, [], [0, 0, 0], ['x']]) { const p = Office.plan(none, 390, 598); deepEqual([p.seats, Office.outline(p)], [[], []]); ok(Number.isFinite(p.half + p.scale + p.tall)); }
    equal(Office.plan(99, 390, 598).seats.length, Office.MOST); equal(Office.plan([9, 9, 9], 390, 598).seats.length, Office.MOST);
    for (const q of Office.plan([2, 3], 0, -20).seats) ok(Number.isFinite(q.x + q.y + q.z));
  });
});

describe('the office: everything is in the picture', () => {
  test('every robot with its desk and its screen stays in the free area, also while the camera sways', () => {
    everywhere((s, n, p, what) => {
      const cam = camera(s, p), a = area(s);
      for (const yaw of [-SWAY, 0, SWAY]) for (const tilt of [p.tilt - .018, p.tilt + .018]) for (const q of p.seats) {
        for (const [x, y, z] of [[0, 1.5, 0], [-.84, .6, .25], [.84, .6, .25], [0, 0, .8], [q.side * .8, 1.2, .5]]) ok(inside(a, cam.see(q.x + x, q.y + y, q.z + z, yaw, tilt)), `${what}: ${cam.see(q.x + x, q.y + y, q.z + z, yaw, tilt)}`);
      }
    });
  });
  test('the corners of every office stay out from under the dock, and its sign is in the picture', () => {
    everywhere((s, n, p, what) => { const cam = camera(s, p), a = area(s); for (const o of p.rooms) { for (const x of [o.x0, o.x1]) ok(inside(a, cam.see(x, o.y, o.front)), what); ok(inside(a, cam.see(o.x, o.y + o.wall - Office.SIGN.down, o.back + Office.SIGN.z)), what); } });
  });
  test('ten robots are big enough to enjoy', () => {
    const size = SCREENS.map(s => { const c = camera(s, Office.plan([3, 3, 4], ...room(s))); return c.zoom / c.far; });      // px per unit; a head is .75 wide
    size.forEach((px, i) => ok(px > [45, 34, 34, 70, 75, 60][i], SCREENS[i].name + ' ' + px));
  });
  test('the picture is as big as it can be: it touches the free area on two sides', () => {
    const zoom = 3000, points = Office.outline(Office.plan([3, 4], 390, 598)), c = Office.frame(points, { tilt: .6, zoom, w: 300, h: 500 });
    const at = points.map(([x, y, z, px = 0, py = 0]) => { const dx = x - c.x, dy = y - c.y, dz = z - c.z, size = zoom / (c.far - dy * sin(.6) - dz * cos(.6)); return [dx * size, (dy * cos(.6) - dz * sin(.6)) * size, px, py]; });
    const wide = max(...at.map(q => q[0] + q[2])) - min(...at.map(q => q[0] - q[2])), tall = max(...at.map(q => q[1] + q[3])) - min(...at.map(q => q[1] - q[3]));
    ok(wide <= 300.5 && tall <= 500.5, `${wide} x ${tall}`); ok(wide > 299 || tall > 499, `${wide} x ${tall}`);
  });
});

describe('the office: the names', () => {
  // How big the page makes them: a name with the job below it is cut off at a fixed width, see app.css.
  const small = s => s.w < 700;
  test('no name covers another one or leaves the free area, no name lies on a sign, and every name stays at its own desk', () => {
    for (const s of SCREENS) {
      const n = [3, 3, 4], p = Office.plan(n, ...room(s)), what = s.name, cam = camera(s, p), a = area(s), low = s.h < 500;
      for (const yaw of [-SWAY, 0, SWAY]) {
        const busy = small(s) ? 88 : low ? 84 : 108, calm = small(s) ? 64 : low ? 64 : 80, h = small(s) || low ? 34 : 46;
        const list = p.seats.map((q, i) => { const [x, y] = cam.see(q.x + sin(q.yaw) * Office.NAME.z, q.y + Office.NAME.y, q.z + cos(q.yaw) * Office.NAME.z, yaw); return { x, y, x0: x, y0: y, w: [0, 3, 6].includes(i) ? busy : calm, h }; });
        ok(Office.arrange(list, a, 3), what);
        list.forEach((l, i) => {
          ok(inside(a, [l.x, l.y], l.w / 2, l.h / 2), `${what}: name ${i} at ${l.x},${l.y}`);
          for (const o of list.slice(0, i)) ok(abs(l.x - o.x) >= (l.w + o.w) / 2 - .5 || abs(l.y - o.y) >= (l.h + o.h) / 2 - .5, `${what}: ${i} covers another`);
          const own = hypot(l.x - l.x0, l.y - l.y0); for (const o of list) if (o !== l) ok(own < hypot(l.x - o.x0, l.y - o.y0), `${what}: ${i} moved to somebody else`);
        });
      }
    }
  });
  test('names that are fine where they are do not move', () => {
    const list = [{ x: 100, y: 100, w: 60, h: 40 }, { x: 200, y: 100, w: 60, h: 40 }]; ok(Office.arrange(list, { left: 0, top: 0, right: 300, bottom: 200 })); deepEqual(list.map(l => [l.x, l.y]), [[100, 100], [200, 100]]);
  });
  test('two names in one place move apart by themselves', () => {
    const list = [{ x: 150, y: 100, w: 60, h: 40 }, { x: 150, y: 100, w: 60, h: 40 }]; ok(Office.arrange(list, { left: 0, top: 0, right: 300, bottom: 200 })); ok(abs(list[0].y - list[1].y) >= 40);
  });
});

describe('the office: people stay seated', () => {
  test('a browser bar that comes or goes does not move a single desk', () => {
    for (const s of SCREENS.filter(s => s.bar)) for (const n of TEAMS) for (const d of [-s.bar, -s.bar / 2, 0, s.bar / 2, s.bar]) { const now = Office.plan(n, ...room(s)), size = room(s, d); ok(Office.settled(now, Office.plan(n, ...size), ...size), `${n} on a ${s.name}, ${d} px`); }
  });
  test('and with the old seats everything still fits after that', () => {
    for (const s of SCREENS.filter(s => s.bar)) for (const n of TEAMS) { const p = Office.plan(n, ...room(s)), less = { ...s, bottom: s.bottom + s.bar }, cam = camera(less, p); for (const q of p.seats) for (const [x, y, z] of [[0, 1.5, 0], [-.84, .6, .25], [.84, .6, .25], [0, 0, .8]]) ok(inside(area(less), cam.see(q.x + x, q.y + y, q.z + z)), `${n} on a ${s.name}`); }
  });
  test('turning the phone and one robot more are worth new seats', () => {
    const up = room(SCREENS[0]), side = room(SCREENS[2]);
    for (const n of [[3, 3, 4], [2, 2, 2], [5, 5, 4]]) { ok(!Office.settled(Office.plan(n, ...up), Office.plan(n, ...side), ...side), n + ' to its side'); ok(!Office.settled(Office.plan(n, ...side), Office.plan(n, ...up), ...up), n + ' and back'); }
    ok(!Office.settled(Office.plan([3, 3, 4], ...up), Office.plan([3, 4, 4], ...up), ...up));
  });
});

describe('the office: what a robot does', () => {
  const task = (id, status) => ({ id, title: 'Title of ' + id, prompt: 'Prompt', status });
  const crew = file => { const shared = Board.read({ projects: [], ...file }); return Crew.robots({ shared, projects: Board.view(shared, Board.blank()), queues: Object.fromEntries(Board.QUEUES.map(k => [k, Board.syncTasks([], shared.queues[k])])) }); };
  const does = (tasks, id = 'chatgpt') => Office.acts(crew({ queues: { [id]: tasks } }).find(r => r.id === id));
  test('from the board to the desk: it types, it waves under a beacon, it does both, or it dozes', () => {
    deepEqual(does([task('a', 'working')]), { work: 1, rev: 0, bea: 0, word: 'working' });
    deepEqual(does([task('a', 'review')]), { work: 0, rev: 1, bea: 1, word: 'needs you' });
    deepEqual(does([task('a', 'review'), task('b', 'working')]), { work: 1, rev: 0, bea: 1, word: 'working' });
    deepEqual(does([task('a', 'queued')]), { work: 0, rev: 0, bea: 0, word: 'standby' });
    deepEqual(does([]), { work: 0, rev: 0, bea: 0, word: 'standby' });
  });
  test('on the real board everybody does exactly one of these, and whoever waits for Timothy has a beacon', () => {
    const real = crew(JSON.parse(fs.readFileSync(new URL('../projects.json', import.meta.url), 'utf8'))); ok(real.length >= 10);
    for (const r of real) { const a = Office.acts(r); equal(a.work, +(r.state === 'working'), r.id); equal(a.rev, +(r.state === 'review'), r.id); equal(a.bea, +r.beacon, r.id); }
  });
  test('a state nobody has heard of is a calm one', () => deepEqual(Office.acts({ state: 'dancing' }), { work: 0, rev: 0, bea: 0, word: 'standby' }));

  const during = (seconds, f, step = 1 / 60) => Array.from({ length: seconds / step }, (_, i) => f(i * step)), share = (list, f) => list.filter(f).length / list.length, SEEDS = [0, .13, .5, .77, .99];
  test('typing: the hands take turns and stay over the keys, and now and then it looks at its screen', () => {
    for (const seed of SEEDS) {
      const all = during(60, t => Office.typing(t, seed)); let looks = 0;
      all.forEach((h, i) => {
        for (const k of ['lx', 'rx']) ok(h[k] >= -1 && h[k] <= 1, k); for (const k of ['ly', 'ry', 'lk', 'rk', 'look', 'nod']) ok(h[k] >= 0 && h[k] <= 1.0001, k);
        ok(!(h.ly > .9 && h.ry > .9), 'both hands in the air');
        if (i && h.look > .5 && all[i - 1].look <= .5) looks++;
      });
      during(14, t => Office.typing(t, seed), 1 / 1200).forEach((h, i, fine) => { if (i) for (const k of ['lx', 'rx', 'ly', 'ry', 'look']) ok(abs(h[k] - fine[i - 1][k]) < .05, `${k} jumps from ${fine[i - 1][k]} to ${h[k]}`); });
      ok(looks >= 6 && looks <= 14, looks + ' looks a minute'); ok(share(all, h => h.look < .1) > .55, 'mostly it types');
      ok(share(all, h => h.lk > .5) > .1 && share(all, h => h.rk > .5) > .1, 'both hands hit keys');
      for (const h of all) if (h.look === 1) deepEqual([h.lx, h.ly, h.rx, h.ry].map(abs), [0, 0, 0, 0]);      // hands rest meanwhile
    }
    ok(during(10, t => Office.typing(t, .1).lx).some((x, i) => abs(x - Office.typing(i / 60, .6).lx) > .3), 'two robots never move in step');
  });
  test('typing fills the same object again and again, so nothing is left behind for every picture', () => { const o = {}; equal(Office.typing(1, .2, o), o); deepEqual(Office.typing(1, .2), o); });
  test('eyes: open most of the time, with a quick blink every few seconds; a drowsy robot blinks slowly', () => {
    for (const seed of SEEDS) {
      const awake = during(120, t => Office.blink(t, seed)), sleepy = during(120, t => Office.blink(t, seed, .8)), times = list => list.filter((v, i) => i && v < .3 && list[i - 1] >= .3).length;
      for (const v of [...awake, ...sleepy]) ok(v >= 0 && v <= 1);
      ok(share(awake, v => v > .95) > .85); ok(times(awake) >= 20 && times(awake) <= 60, times(awake) + ' blinks'); ok(times(sleepy) >= 10 && times(sleepy) < times(awake));
      ok(share(sleepy, v => v < .3) / times(sleepy) > 3 * share(awake, v => v < .3) / times(awake), 'a slow blink takes longer');
    }
  });
  test('waving: a few waves, then the hand is held still, without a jump', () => {
    for (const seed of SEEDS) { const all = during(39, t => Office.wave(t, seed)); for (const v of all) ok(abs(v) <= 1); ok(max(...all) > .9 && min(...all) < -.9); const still = share(all, v => v === 0); ok(still > .4 && still < .6, still); all.forEach((v, i) => { if (i) ok(abs(v - all[i - 1]) < .35, `${all[i - 1]} to ${v}`); }); }
  });
});

describe('the office: without 3D', () => {
  test('no three.js, no WebGL or a broken one: null, so that the page can show a list instead', t => {
    const warn = t.mock.method(console, 'warn', () => {}), page = { labels: {} }, mount = three => { globalThis.THREE = three; try { return three && Office.mount({ getContext: () => null }, page); } finally { delete globalThis.THREE; } };
    equal(Office.mount({ getContext: () => null }, page), null); equal(mount({}), null); equal(warn.mock.callCount(), 0);
    globalThis.THREE = {}; try { equal(Office.mount({ getContext: () => ({}) }, page), null); equal(Office.mount({ getContext() { throw new Error('no'); } }, page), null); } finally { delete globalThis.THREE; }
    equal(warn.mock.callCount(), 2);
  });
});
