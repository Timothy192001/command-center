// The AI City: a small town on an island in space, where Timothy's AIs walk from their headquarters to the places where
// the work is done. Who walks where and what they carry on their minds comes from crew.js, and that comes from the board.
// Nothing is made up: whoever has nothing to do strolls, sits on a bench or has a chat, and says so.
// First comes the town itself as plain sums (streets, ways, walkers, cars, labels), so tests/ can run it in Node. Then the
// picture: one 3D scene on one canvas. Everything that stands still is one mesh and throws its shadow once; everybody who
// moves is drawn in a handful of calls. The names are real buttons on top, for fingers, keyboards and screen readers.
(root => {
  const { PI, sin, cos, abs, min, max, floor, round, sqrt, exp, hypot, atan2, tan } = Math;
  const clamp = (v, a, b) => min(b, max(a, v)), mix = (a, b, t) => a + (b - a) * t;
  const ease = (now, goal, rate, dt) => goal + (now - goal) * exp(-rate * dt);
  const turned = a => a - 2 * PI * round(a / (2 * PI));
  const chance = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const seedOf = text => { let h = 7; for (const c of String(text)) h = (h * 31 + c.codePointAt(0)) % 99991; return h; };

  /* ---------- the map ----------
     Eight blocks around a plaza: two by four on a tall screen, four by two on a wide one. x goes to the right, z towards
     whoever is watching. One unit is a little less than an AI is tall. */
  const BLOCK = 5.6, ROAD = 1.8, WALK = .8, PLAZA = 3.0, EDGE = .55, PITCH = BLOCK + ROAD, RING = 2.05;
  const HOUSE = { w: 3.5, d: 2.5 };      // how much ground a building takes
  const TALL = { 'claude-hq': 3.3, 'chatgpt-hq': 3.5, 'grok-hq': 3.1, 'code-lab': 2.0, 'game-studio': 2.0, 'content-studio': 2.0, 'real-estate-hub': 1.9 };
  const MAPS = {
    tall: [['claude-hq', 'chatgpt-hq'], ['code-lab', 'grok-hq'], ['game-studio', 'content-studio'], ['real-estate-hub', 'park']],
    wide: [['chatgpt-hq', 'claude-hq', 'grok-hq', 'code-lab'], ['game-studio', 'content-studio', 'real-estate-hub', 'park']],
  };

  function plan(tall = true) {
    const map = MAPS[tall ? 'tall' : 'wide'], rows = map.length, cols = map[0].length, spot = (k, n) => (k - (n - 1) / 2) * PITCH;
    const nodes = [], links = [], known = new Map(), half = BLOCK / 2 - WALK / 2;
    const node = (x, z, kind = 'walk') => { const key = round(x * 100) + ' ' + round(z * 100); if (!known.has(key)) { known.set(key, nodes.length); nodes.push({ x, z, kind, ways: [] }); } return known.get(key); };
    const link = (a, b, kind = 'walk') => { if (a === b || nodes[a].ways.some(w => w.to === b)) return; const long = hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z); links.push({ a, b, kind }); nodes[a].ways.push({ to: b, long, kind }); nodes[b].ways.push({ to: a, long, kind }); };
    // The plaza: a round way past the fountain.
    const ring = Array.from({ length: 16 }, (_, i) => node(cos((i + .5) / 16 * 2 * PI) * RING, sin((i + .5) / 16 * 2 * PI) * RING, 'plaza')); ring.forEach((n, i) => link(n, ring[(i + 1) % 16], 'plaza'));
    const toRing = n => { let best = ring[0]; for (const r of ring) if (hypot(nodes[r].x - nodes[n].x, nodes[r].z - nodes[n].z) < hypot(nodes[best].x - nodes[n].x, nodes[best].z - nodes[n].z)) best = r; link(n, best, 'plaza'); };

    const blocks = [], places = {}, corners = {};
    map.forEach((line, j) => line.forEach((id, i) => {
      const x = spot(i, cols), z = spot(j, rows), byPlaza = abs(x) < PITCH && abs(z) < PITCH, up = byPlaza ? Math.sign(z) : 0, out = byPlaza ? Math.sign(x) : 0;
      const b = { id, x, z, i, j, byPlaza }; blocks.push(b);
      const cx = x + out * .12, cz = z + (up < 0 ? -.55 : up > 0 ? .42 : -.42), door = { x: cx, z: cz + HOUSE.d / 2 };
      // Its pavement, once around. A corner that lies in the plaza is cut off there.
      const at = (sx, sz) => [x + sx * half, z + sz * half], cut = (sx, sz) => byPlaza && sx === -out && sz === -up, enter = PLAZA - .18, names = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      const ends = names.map(([sx, sz]) => {
        const [px, pz] = at(sx, sz); if (!cut(sx, sz)) { const n = node(px, pz); corners[`${i} ${j} ${sx} ${sz}`] = n; return { along: n, across: n }; }
        const along = node(out * sqrt(enter * enter - pz * pz), pz, 'gate'), across = node(px, up * sqrt(enter * enter - px * px), 'gate'); toRing(along); toRing(across); return { along, across };      // along: on the side that runs from left to right
      });
      const front = node(door.x, z + half); link(ends[0].along, ends[1].along); link(ends[1].across, ends[2].across); link(ends[3].along, front); link(front, ends[2].along); link(ends[3].across, ends[0].across);
      if (id === 'park') {
        const path = node(x + .1, z + 1.35, 'park'), pond = node(x + .1, z + .55, 'park'); link(front, path, 'path'); link(path, pond, 'path');
        b.seats = [[-1.15, 1.0, .5], [1.35, 1.0, -.5], [-.75, .15, .9]].map(([sx, sz, yaw]) => { const n = node(x + sx, z + sz, 'seat'); link(path, n, 'path'); return { node: n, yaw }; });
        b.pond = { x: x + .55, z: z - .75 };
      } else {
        const step = node(door.x, door.z + .16, 'door'); link(front, step, 'path');
        places[id] = { id, x: cx, z: cz, w: HOUSE.w, d: HOUSE.d, h: TALL[id], door, step, block: blocks.length - 1 };
      }
    }));
    // The crossings: four at every junction, and the plaza where the middle one would be.
    const crossings = [], junctions = [];
    for (let i = 0; i < cols - 1; i++) for (let j = 0; j < rows - 1; j++) {
      const x = (spot(i, cols) + spot(i + 1, cols)) / 2, z = (spot(j, rows) + spot(j + 1, rows)) / 2; if (abs(x) < .01 && abs(z) < .01) continue; junctions.push({ x, z });
      const c = (di, dj) => corners[`${i + di} ${j + dj} ${di ? -1 : 1} ${dj ? -1 : 1}`];
      for (const [a, b, way] of [[c(0, 0), c(1, 0), 'x'], [c(0, 1), c(1, 1), 'x'], [c(0, 0), c(0, 1), 'z'], [c(1, 0), c(1, 1), 'z']]) { link(a, b, 'cross'); crossings.push({ x: (nodes[a].x + nodes[b].x) / 2, z: (nodes[a].z + nodes[b].z) / 2, way, a, b }); }
    }
    // Room for a chat, for whoever waits for Timothy, and the benches.
    const pairs = [], waits = [], seats = [];
    for (let q = 0; q < 4; q++) {
      const g = PI / 4 + q * PI / 2;
      pairs.push([-.35, .35].map(d => { const n = node(cos(g + d) * 1.42, sin(g + d) * 1.42, 'spot'); toRing(n); return n; }));
      for (const d of [-.09, .09]) { const n = node(cos(g + d) * 2.42, sin(g + d) * 2.42, 'seat'); toRing(n); seats.push({ node: n, yaw: atan2(-cos(g), -sin(g)) }); }
    }
    for (const d of [0, -.34, .34]) { const n = node(sin(d) * 1.5, cos(d) * 1.5, 'spot'); toRing(n); waits.push(n); }
    for (const b of blocks) if (b.seats) seats.push(...b.seats);

    // The streets, and those of them that cars use: all but the two that end at the plaza.
    const X = cols * BLOCK / 2 + (cols - 1) * ROAD / 2, Z = rows * BLOCK / 2 + (rows - 1) * ROAD / 2, streets = [];
    for (let j = 0; j < rows - 1; j++) { const z = (spot(j, rows) + spot(j + 1, rows)) / 2; streets.push({ way: 'x', at: z, from: -X - EDGE, to: X + EDGE, cars: abs(z) > .01 }); }
    for (let i = 0; i < cols - 1; i++) { const x = (spot(i, cols) + spot(i + 1, cols)) / 2; streets.push({ way: 'z', at: x, from: -Z - EDGE, to: Z + EDGE, cars: abs(x) > .01 }); }
    return { tall, cols, rows, blocks, places, nodes, links, crossings, junctions, pairs, waits, seats, streets, x: X + EDGE, z: Z + EDGE };
  }

  // Can somebody stand here without standing in the road, in a wall or in the fountain? room: how much of them may stick out.
  function walkable(p, x, z, room = .05) {
    if (hypot(x, z) < PLAZA + room) return hypot(x, z) > .8;
    for (const b of Object.values(p.places)) if (abs(x - b.x) < b.w / 2 - room && abs(z - b.z) < b.d / 2 - room) return false;
    for (const b of p.blocks) if (abs(x - b.x) < BLOCK / 2 + room && abs(z - b.z) < BLOCK / 2 + room) return true;
    return p.crossings.some(c => c.way === 'x' ? abs(z - c.z) < .4 + room && abs(x - c.x) < ROAD / 2 + room : abs(x - c.x) < .4 + room && abs(z - c.z) < ROAD / 2 + room);
  }

  // The shortest way from one node to another, as a list of nodes that starts after the first.
  function route(p, from, to) {
    const n = p.nodes.length, far = new Float64Array(n).fill(1e9), back = new Int32Array(n).fill(-1), done = new Uint8Array(n); far[from] = 0;
    for (;;) {
      let u = -1; for (let i = 0; i < n; i++) if (!done[i] && far[i] < 1e9 && (u < 0 || far[i] < far[u])) u = i;
      if (u < 0 || u === to) break; done[u] = 1;
      for (const w of p.nodes[u].ways) { const kind = p.nodes[w.to].kind; if (w.to !== to && (kind === 'door' || kind === 'seat' || kind === 'spot')) continue; const d = far[u] + w.long * (w.kind === 'cross' ? 1.15 : 1); if (d < far[w.to]) { far[w.to] = d; back[w.to] = u; } }      // nobody walks through a house or over a bench
    }
    const way = []; for (let u = to; u !== from && u >= 0; u = back[u]) way.unshift(u); return way;
  }

  /* ---------- life in the city ----------
     cast: the walkers of crew.js. Every actor says where it is (x, z, yaw), what it does and what it has on its mind:
     doing: 'walk', 'work' (inside), 'chat', 'sit', 'wait' (for Timothy) or 'stand'. inside: 0 in the street, 1 in the house. */
  const PACE = 1.05, CAR = 2.3;
  function life(p, cast, seed = 1) {
    const rnd = chance(seed), actors = [], cars = []; let now = 0;
    const N = p.nodes, between = (a, b) => a + (b - a) * rnd(), pickOf = list => list[floor(rnd() * list.length)];
    const free = n => !actors.some(a => a.to === n), pavement = N.map((n, i) => i).filter(i => N[i].kind === 'walk');
    // Whoever is there from the start is somewhere in town already. Who comes later steps out of their headquarters.
    function join(c, first) { const home = p.places[c.hq]?.step, start = first || home === undefined ? pickOf(pavement.filter(free)) : home, n = N[start]; return { ...c, node: start, way: [], to: start, x: n.x, z: n.z, ox: 0, oz: 0, yaw: 0, aim: 0, speed: 0, pace: PACE * between(.92, 1.1), stride: rnd() * 6, doing: 'stand', until: 0, inside: 0, place: '', next: null, turn: 0, errand: null, mate: null, rested: true, stuck: 0 }; }
    for (const c of cast) actors.push(join(c, true));

    function go(a, to, then) { a.way = a.node === to ? [] : route(p, a.node, to); a.to = to; a.next = then; a.doing = a.way.length ? 'walk' : a.doing; a.place = ''; a.mate = null; if (!a.way.length) arrive(a); }
    const stop = (a, doing, time, yaw) => { a.doing = doing; a.until = now + time; if (yaw !== undefined) a.aim = yaw; };
    function arrive(a) { const f = a.next; a.next = null; if (f) f(); else stop(a, 'stand', between(.5, 2)); }
    // Into a building, for as long as the job there takes this time.
    function visit(a, id, time) { const b = p.places[id]; if (!b) return stroll(a); go(a, b.step, () => { a.place = id; stop(a, 'work', time, PI); }); }
    function chatting(a) {
      const open = p.pairs.filter(q => q.some(free)); if (!open.length) return stroll(a);
      const half = open.filter(q => !q.every(free)), q = pickOf(half.length ? half : open), n = q.find(free), o = q.find(x => x !== n);
      go(a, n, () => { stop(a, 'stand', 9, atan2(N[o].x - N[n].x, N[o].z - N[n].z)); const m = actors.find(m => m !== a && m.to === o && !m.way.length && (m.doing === 'stand' || m.doing === 'chat')); if (m) { const t = between(8, 14); a.mate = m; m.mate = a; stop(a, 'chat', t, a.aim); stop(m, 'chat', t + between(.3, 1.2), m.aim); } });
    }
    function rest(a) { const s = p.seats.filter(s => free(s.node)); if (!s.length) return stroll(a); const at = pickOf(s); go(a, at.node, () => stop(a, 'sit', between(9, 18), at.yaw)); }
    function stroll(a) { go(a, pickOf(pavement.filter(free)), () => stop(a, 'stand', between(.4, 2.4))); }
    function decide(a) {
      a.errand = null; a.mate = null;
      if (a.state === 'review') { const n = p.waits.find(n => free(n) || a.to === n) ?? p.waits[0]; return go(a, n, () => stop(a, 'wait', 1e9, 0)); }
      const live = a.errands.filter(e => e.kind === 'live'), next = a.errands.filter(e => e.kind !== 'live'), all = live.length + next.length;
      if (all && (live.length || rnd() < .6) && (a.rested || rnd() < .62)) {      // the jobs that run come around twice as often as those that wait
        a.rested = false; const k = a.turn++, e = !live.length ? next[k % next.length] : !next.length || k % 3 < 2 ? live[(k - floor(k / 3)) % live.length] : next[floor(k / 3) % next.length];
        a.errand = e; return visit(a, e.place, e.kind === 'live' ? between(16, 28) : between(7, 11));
      }
      a.rested = true; const u = rnd();
      if (u < .38) chatting(a); else if (u < .62) rest(a); else if (u < .74) visit(a, a.hq, between(7, 13)); else stroll(a);
    }

    // Cars keep to their side, fade in at one end of the island and out at the other, and always stop for whoever crosses.
    p.streets.filter(s => s.cars).forEach((s, k) => { for (const dir of [-1, 1]) cars.push({ street: s, dir, at: mix(s.from, s.to, rnd()), v: CAR, fast: CAR * between(.85, 1.1), rest: 0, tone: cars.length, x: 0, z: 0, yaw: 0, size: 1 }); });
    const lane = c => c.street.way === 'x' ? c.street.at + c.dir * .42 : c.street.at - c.dir * .42;
    const ahead = (c, x, z) => { const along = c.street.way === 'x' ? x : z, off = (c.street.way === 'x' ? z : x) - c.street.at; return abs(off) < ROAD / 2 + .5 ? (along - c.at) * c.dir : 99; };
    function drive(c, dt) {
      if (c.rest > 0) { c.rest -= dt; c.size = 0; if (c.rest <= 0) { c.at = c.dir > 0 ? c.street.from : c.street.to; c.v = c.fast; } }
      else {
        let goal = c.fast; for (const a of actors) { if (a.kind !== 'cross') continue; const d = ahead(c, a.x + a.ox, a.z + a.oz); if (d > .2 && d < 2.6) goal = min(goal, max(0, (d - 1.15) * 1.7)); }
        c.v = goal < c.v ? max(goal, c.v - 9 * dt) : ease(c.v, goal, 2.2, dt); c.at += c.v * c.dir * dt;
        const left = c.dir > 0 ? c.street.to - c.at : c.at - c.street.from, been = c.dir > 0 ? c.at - c.street.from : c.street.to - c.at; c.size = clamp(min(left, been) / .9, 0, 1); if (left <= 0) c.rest = between(1.5, 6);
      }
      if (c.street.way === 'x') { c.x = c.at; c.z = lane(c); c.yaw = c.dir > 0 ? PI / 2 : -PI / 2; } else { c.z = c.at; c.x = lane(c); c.yaw = c.dir > 0 ? 0 : PI; }
    }
    // Look before you cross.
    const clearRoad = (a, b) => !cars.some(c => { if (c.rest > 0) return false; const d = ahead(c, (a.x + b.x) / 2, c.street.way === 'x' ? c.street.at : (a.z + b.z) / 2), right = c.street.way === 'x' ? abs(a.x - b.x) < .1 && abs((a.z + b.z) / 2 - c.street.at) < .1 : abs(a.z - b.z) < .1 && abs((a.x + b.x) / 2 - c.street.at) < .1; return right && d > -1 && d < 1.35 + c.v * .4; });

    function move(a, dt) {
      const home = a.doing === 'work'; a.inside = a.doing === 'work' ? min(1, a.inside + dt * 1.7) : max(0, a.inside - dt * 1.9); a.kind = '';
      let goal = 0, ox = 0, oz = 0;
      if (a.way.length && a.inside < .05) {
        const from = N[a.node], to = N[a.way[0]], long = hypot(to.x - from.x, to.z - from.z) || 1e-6, ux = (to.x - from.x) / long, uz = (to.z - from.z) / long, link = from.ways.find(w => w.to === a.way[0]), done = (a.x - from.x) * ux + (a.z - from.z) * uz;
        a.kind = link?.kind || 'walk'; goal = a.pace; a.aim = atan2(ux, uz);
        if (a.kind === 'cross' && done < .22 && !a.over && !clearRoad(from, to)) { goal = 0; a.kind = ''; }
        else if (a.kind === 'cross' && done > .1) a.over = true;
        // Whoever is behind somebody slows down instead of walking through them.
        if (goal && a.stuck < 2.5) for (const b of actors) if (b !== a && b.doing === 'walk' && b.inside < .5) { const dx = b.x - a.x, dz = b.z - a.z, d = dx * ux + dz * uz; if ((d > .1 || (d > -.1 && a.key > b.key)) && d < .62 && abs(dx * uz - dz * ux) < .3 && cos(b.aim - a.aim) > .3) { goal = min(goal, b.speed * (d < .42 ? .55 : .9)); } }
        a.stuck = goal < .15 && a.kind ? a.stuck + dt : max(0, a.stuck - dt);
        a.speed = ease(a.speed, goal, 9, dt); const go = min(a.speed * dt, long - done); a.x += ux * go; a.z += uz * go;
        const side = link?.kind === 'path' || N[a.way[0]].kind === 'seat' || N[a.way[0]].kind === 'spot' ? .06 : .23; ox = -uz * side; oz = ux * side;      // everybody keeps to the right, so two can pass
        if (long - done - go < 1e-4) { a.over = false; a.node = a.way.shift(); a.x = N[a.node].x; a.z = N[a.node].z; if (a.again) { a.again = false; a.way = []; decide(a); } else if (!a.way.length) arrive(a); }
      } else {
        a.speed = ease(a.speed, 0, 12, dt);
        if (!a.way.length && (now >= a.until || a.again)) { a.again = false; decide(a); }
      }
      a.ox = ease(a.ox, ox, 7, dt); a.oz = ease(a.oz, oz, 7, dt); a.yaw += turned(a.aim - a.yaw) * (1 - exp(-(home ? 14 : 8) * dt)); a.stride += a.speed * dt * 6.4;
    }
    function step(dt) { for (; dt > 1e-6; dt -= .05) { const d = min(dt, .05); now += d; for (const c of cars) drive(c, d); for (const a of actors) move(a, d); } }

    // Somebody new on the board, or something new to do: whoever is under way walks on to the next corner and then changes course.
    function set(next) {
      const old = new Map(actors.map(a => [a.key, a])); actors.length = 0;
      for (const c of next) { const a = old.get(c.key); if (!a) { const n = join(c); n.inside = n.x === N[p.places[c.hq]?.step]?.x ? 1 : 0; actors.push(n); continue; } const same = a.state === c.state && JSON.stringify(a.errands) === JSON.stringify(c.errands), place = a.hq === c.hq; Object.assign(a, c); if (!same || !place) a.again = true; actors.push(a); }
      for (const a of actors) if (a.mate && !actors.includes(a.mate)) a.mate = null;
    }
    // For somebody who does not want anything to move: everybody at once where they belong, those who work in front of the door.
    function settle() {
      for (const a of actors) { a.way = []; a.to = -1; a.doing = 'stand'; a.inside = a.ox = a.oz = a.speed = a.stride = 0; a.mate = a.errand = null; a.again = false; }
      const used = {}, seats = [...p.seats], put = (a, n, doing, yaw, ox = 0) => { a.node = a.to = n; a.x = N[n].x + ox; a.z = N[n].z; a.yaw = a.aim = yaw; a.doing = doing; a.until = 1e9; };
      for (const a of actors) {
        const e = a.errands.find(e => e.kind === 'live'), b = e && p.places[e.place];
        if (a.state === 'review') { const n = p.waits.find(free) ?? p.waits[0]; put(a, n, 'wait', 0); }
        else if (b) { const k = used[e.place] = (used[e.place] || 0) + 1; a.errand = e; a.place = e.place; put(a, b.step, 'work', 0, (k % 2 ? -1 : 1) * floor(k / 2) * .85); a.z += .5; }
        else if (seats.length > 3) { const s = seats.shift(); put(a, s.node, 'sit', s.yaw); } else put(a, pickOf(pavement.filter(free)), 'stand', 0);
      }
    }
    return { actors, cars, step, set, settle, get now() { return now; } };
  }
  // What somebody has on their mind, in a few words, and in a sentence. label: the name of a place.
  function thought(a, label = id => id) {
    const e = a.errand, text = e && (e.kind === 'live' ? e.text : 'Next: ' + e.text);
    if (a.doing === 'wait' || a.state === 'review') return a.asks || 'Needs you';
    if (text) return text;
    if (a.doing === 'chat' && a.mate) return 'Chatting with ' + a.mate.name.split(/\s+[/(]/)[0];
    return a.state === 'working' ? 'Taking a break' : 'On standby';
  }
  function where(a, name = id => id) {
    if (!a) return ''; const e = a.errand;
    if (a.doing === 'work') return e ? `Working in the ${name(a.place)}` : `Inside the ${name(a.place)}`;
    if (a.doing === 'walk') return e ? `Walking to the ${name(e.place)}` : 'Out for a walk';
    if (a.doing === 'chat') return a.mate ? `Chatting with ${a.mate.name} on the plaza` : 'On the plaza';
    return { sit: 'Sitting on a bench', wait: 'Waiting for you on the plaza', stand: 'Standing around for a moment' }[a.doing] || '';
  }

  /* ---------- the camera ----------
     It looks at (x, y, z) from `far` away, turned by yaw and raised by tilt. This finds the place from which all points are in
     a w x h px area and as big as they can be. zoom: px per unit from one unit away. */
  function frame(points, { yaw = 0, tilt = .8, zoom, w, h }) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of points) for (let k = 0; k < 3; k++) { lo[k] = min(lo[k], p[k]); hi[k] = max(hi[k], p[k]); }
    let [x, y, z] = lo.map((v, k) => (v + hi[k]) / 2), far = 60; const st = sin(tilt), ct = cos(tilt), c = cos(yaw), s = sin(yaw);
    for (let k = 0; k < 30; k++) {
      let l = 1e9, r = -1e9, b = 1e9, t = -1e9;
      for (const p of points) { const dx = p[0] - x, dy = p[1] - y, dz = p[2] - z, size = zoom / max(1, far - (dx * s * ct + dy * st + dz * c * ct)), px = (dx * c - dz * s) * size, py = (dy * ct - (dx * s + dz * c) * st) * size; l = min(l, px); r = max(r, px); b = min(b, py); t = max(t, py); }
      const mx = (l + r) / 2 * far / zoom, my = (b + t) / 2 * far / zoom, grow = max((r - l) / w, (t - b) / h);
      x += c * mx - s * st * my; y += ct * my; z += -s * mx - c * st * my; far = clamp(far * grow, 4, 600); if (abs(grow - 1) < 1e-4 && abs(mx) + abs(my) < 1e-4) break;
    }
    return { x, y, z, far };
  }
  const outline = p => [...[-1, 1].flatMap(a => [-1, 1].map(b => [a * p.x, 0, b * p.z])), ...Object.values(p.places).flatMap(b => [-1, 1].map(s => [b.x + s * b.w / 2, b.h + 1.25, b.z]))];
  // Tall or wide: whichever map shows the town bigger in w x h px.
  const VIEW = { tall: { yaw: .05, tilt: .92 }, wide: { yaw: .12, tilt: .80 } };
  const suits = (w, h) => { const far = tall => frame(outline(plan(tall)), { ...VIEW[tall ? 'tall' : 'wide'], zoom: 1000, w: max(w, 1), h: max(h, 1) }).far; return far(true) <= far(false); };

  /* ---------- labels ----------
     Moves labels apart until none covers another one. x, y: where a label wants its middle; dx, dy: how far it has been moved,
     kept from picture to picture so that nothing jumps. fixed: it stays, the others make room. Whatever finds no room at all is
     hidden (hide), the least important first (rank: higher is more important). */
  const REACH = 96;      // px: further away nobody would know whose name it is
  function untangle(list, { left, top, right, bottom }, gap = 3, dt = 1) {
    const back = exp(-3 * dt);
    for (const a of list) { a.hide = false; if (a.fixed) { a.dx = a.dy = 0; } else { a.dx *= back; a.dy *= back; } a.X = a.x + a.dx; a.Y = a.y + a.dy; }
    const keep = a => { if (!a.fixed) { a.X = clamp(a.X, left + a.w / 2, max(left + a.w / 2, right - a.w / 2)); a.Y = clamp(a.Y, top + a.h / 2, max(top + a.h / 2, bottom - a.h / 2)); } };
    const over = (a, b) => { const x = (a.w + b.w) / 2 + gap - abs(a.X - b.X), y = (a.h + b.h) / 2 + gap - abs(a.Y - b.Y); return x > .02 && y > .02 ? [x, y] : null; };
    for (const a of list) keep(a);
    for (let k = 0; k < 60; k++) {
      let clash = false;
      for (let i = 1; i < list.length; i++) for (let j = 0; j < i; j++) {
        const a = list[i], b = list[j]; if (a.fixed && b.fixed) continue; const o = over(a, b); if (!o) continue; clash = true;
        const ka = a.fixed ? 0 : b.fixed ? 1 : .5, kb = 1 - ka;
        if (o[0] < o[1] * .8) { const s = a.X < b.X || (a.X === b.X && i % 2) ? -1 : 1; a.X += s * o[0] * ka; b.X -= s * o[0] * kb; } else { const s = a.Y < b.Y || (a.Y === b.Y && i % 2) ? -1 : 1; a.Y += s * o[1] * ka; b.Y -= s * o[1] * kb; }
        keep(a); keep(b);
      }
      if (!clash) break;
    }
    // The most important ones take their place first. Whoever still lies on somebody looks for the nearest free spot around.
    const shown = [], taken = a => shown.some(b => over(a, b));
    for (const a of [...list].sort((a, b) => !!b.fixed - !!a.fixed || b.rank - a.rank)) {
      if (!a.fixed && taken(a)) { const X = a.X, Y = a.Y; search: for (let d = 12; d <= REACH; d += 12) for (let k = 0; k < 12; k++) { a.X = X + sin(k * PI / 6) * d * 1.5; a.Y = Y - cos(k * PI / 6) * d; keep(a); if (!taken(a)) break search; } if (taken(a)) { a.hide = true; a.dx = a.dy = 0; continue; } }
      shown.push(a);
    }
    for (const a of list) if (!a.fixed && !a.hide) { a.dx = a.X - a.x; a.dy = a.Y - a.y; }
    return list;
  }

  /* ---------- shapes ----------
     A heap collects triangles with a colour each. Everything that stands still ends up in one of them. */
  function shapes(T) {
    const tone = new T.Color(), shade = hex => { tone.set(hex).convertSRGBToLinear(); return [tone.r, tone.g, tone.b]; };
    const heap = () => { const h = { at: [], dir: [], tone: [], who: [], m: new T.Matrix4(), whose: -1 }; return h; };
    const V = new T.Vector3(), N = new T.Vector3(), Q = new T.Matrix4(), O = new T.Object3D();
    // Everything that `fill` adds is moved and turned.
    function put(h, [x, y, z, ry = 0, rx = 0, rz = 0, s = 1], fill) { const was = h.m.clone(); O.position.set(x, y, z); O.rotation.set(rx, ry, rz, 'YXZ'); O.scale.setScalar(s); O.updateMatrix(); h.m.multiply(O.matrix); fill(h); h.m.copy(was); }
    function face(h, points, c, dark) {      // a flat polygon, seen from the side its corners go around to the left
      const [a, b, d] = points, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; N.set(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx).transformDirection(h.m);
      for (let i = 1; i < points.length - 1; i++) for (const k of [0, i, i + 1]) { V.fromArray(points[k]).applyMatrix4(h.m); h.at.push(V.x, V.y, V.z); h.dir.push(N.x, N.y, N.z); const d = dark ? dark[k] : 1; h.tone.push(c[0] * d, c[1] * d, c[2] * d); h.who.push(h.whose); }
    }
    // A box that stands on y, a little darker at its foot. r takes its edges off, top: the colour of its lid.
    function box(h, x, y, z, w, t, d, hex, { r = 0, top, foot = .78 } = {}) {
      const c = shade(hex), lid = top ? shade(top) : c, X = w / 2, Z = d / 2, a = y, b = y + t, e = min(r, X * .9, Z * .9, t * .9), P = (sx, sz, k, h) => [x + sx * (X - k), h, z + sz * (Z - k)];
      for (const [p, q] of [[[-1, 1], [1, 1]], [[1, 1], [1, -1]], [[1, -1], [-1, -1]], [[-1, -1], [-1, 1]]]) {
        const cut = ([sx, sz], o) => e ? (sx === o[0] ? [x + sx * X, z + sz * (Z - e)] : [x + sx * (X - e), z + sz * Z]) : [x + sx * X, z + sz * Z], [ax, az] = cut(p, q), [bx, bz] = cut(q, p);
        face(h, [[ax, a, az], [bx, a, bz], [bx, b - e, bz], [ax, b - e, az]], c, [foot, foot, 1, 1]);
        if (e) { face(h, [[ax, b - e, az], [bx, b - e, bz], P(...q, e, b), P(...p, e, b)], c); const [, , ] = p, n = q[0] === p[0] ? [x + q[0] * (X - e), z + q[1] * Z] : [x + q[0] * X, z + q[1] * (Z - e)]; face(h, [[bx, a, bz], [n[0], a, n[1]], [n[0], b - e, n[1]], [bx, b - e, bz]], c, [foot, foot, 1, 1]); face(h, [[bx, b - e, bz], [n[0], b - e, n[1]], P(...q, e, b)], c); }
      }
      face(h, [P(-1, 1, e, b), P(1, 1, e, b), P(1, -1, e, b), P(-1, -1, e, b)], lid);
    }
    // Something round that stands on y: r0 at its foot, r1 at the top.
    function round_(h, x, y, z, r0, r1, t, hex, { n = 12, top, foot = .8, lid = true } = {}) {
      const c = shade(hex), l = top ? shade(top) : c, p = (i, r, y) => [x + sin(i / n * 2 * PI) * r, y, z + cos(i / n * 2 * PI) * r];
      for (let i = 0; i < n; i++) face(h, r1 > 0 ? [p(i, r0, y), p(i + 1, r0, y), p(i + 1, r1, y + t), p(i, r1, y + t)] : [p(i, r0, y), p(i + 1, r0, y), p(i, 0, y + t)], c, [foot, foot, 1, 1]);
      if (r1 > 0 && lid) face(h, Array.from({ length: n }, (_, i) => p(i, r1, y + t)), l);
    }
    // A ball with flat sides, squashed and dented so that no two are the same: treetops, bushes, stones.
    const icos = new T.IcosahedronGeometry(1, 1).attributes.position.array;
    function ball(h, x, y, z, r, hex, { up = 1, rough = 0, seed = 1 } = {}) {
      const c = shade(hex), at = i => { const a = icos[i * 3], b = icos[i * 3 + 1], d = icos[i * 3 + 2], k = r * (1 + rough * sin(a * 7.1 + seed * 3.7) * cos(b * 6.3 + d * 5.1 + seed)); return [x + a * k, y + b * k * up, z + d * k]; };
      for (let i = 0; i < icos.length / 3; i += 3) { const p = [at(i), at(i + 1), at(i + 2)]; face(h, p, c, p.map(q => mix(.66, 1.06, clamp((q[1] - y) / (r * up) * .5 + .5, 0, 1)))); }
    }
    // A flat shape on the ground, or a flat ring.
    const flat = (h, x, y, z, w, d, hex) => face(h, [[x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2], [x + w / 2, y, z - d / 2], [x - w / 2, y, z - d / 2]], shade(hex));
    function disc(h, x, y, z, r0, r1, hex, { n = 40, other } = {}) { const a = shade(hex), b = other ? shade(other) : a, p = (i, r) => [x + sin(i / n * 2 * PI) * r, y, z + cos(i / n * 2 * PI) * r]; for (let i = 0; i < n; i++) face(h, r0 > 0 ? [p(i, r0), p(i, r1), p(i + 1, r1), p(i + 1, r0)] : [[x, y, z], p(i, r1), p(i + 1, r1)], i % 2 ? b : a); }
    // An upright pane that looks towards +z.
    const pane = (h, x, y, z, w, t, hex) => face(h, [[x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + t, z], [x - w / 2, y + t, z]], shade(hex));
    function geometry(h) { const g = new T.BufferGeometry(), n = h.at.length / 3; for (const [name, list, k] of [['position', h.at, 3], ['normal', h.dir, 3], ['color', h.tone, 3], ['who', h.who, 1]]) g.setAttribute(name, new T.BufferAttribute(new Float32Array(list), k)); g.computeBoundingSphere(); return n ? g : g; }
    return { heap, put, face, box, round: round_, ball, flat, disc, pane, geometry, shade };
  }

  // The mark of each of the three, for the signs and the labels: lines in a box from 0 to 24. Shapes of our own, not anybody's logo.
  const MARKS = {
    claude: 'M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4', chatgpt: 'M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9zM12 8.2l3.3 1.9v3.8L12 15.8l-3.3-1.9v-3.8z', grok: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16zM4 20L20 4',
    'game-studio': 'M7 8h10a4 4 0 0 1 4 4.5l-.6 4a2 2 0 0 1-3.6.8L15.5 15h-7l-1.3 2.3a2 2 0 0 1-3.6-.8l-.6-4A4 4 0 0 1 7 8zM8 10v3M6.5 11.5h3M15.5 11.5h1.5', 'content-studio': 'M4 5h16v14H4zM10 9l5.5 3L10 15z', 'real-estate-hub': 'M3 12l9-8l9 8M6 10v10h12V10M10 20v-6h4v6', 'code-lab': 'M8 7l-5 5l5 5M16 7l5 5l-5 5M13.5 5l-3 14',
  };
  const COMPANY = { claude: '#ff9a3d', chatgpt: '#3fe39a', grok: '#38d8ff' };

  function build(T, S, p) {
    const { heap, put, box, round: tower, ball, flat, disc, pane } = S, h = heap(), g = heap(), signs = [], lamps = [], steam = {}, rnd = chance(11), ids = Object.keys(p.places);
    const GRASS = ['#5fb35a', '#57a854'], STONE = '#cfcabd', KERB = '#a9a596', TAR = '#39404f';
    // The island.
    box(h, 0, -.5, 0, p.x * 2, .5, p.z * 2, '#7a5638', { top: TAR, foot: .8 }); box(h, 0, -1.05, 0, p.x * 2 - .7, .55, p.z * 2 - .7, '#5e412d', { foot: .6 }); box(h, 0, -1.5, 0, p.x * 2 - 2, .45, p.z * 2 - 2, '#48322a', { foot: .5 });
    for (let i = 0; i < 22; i++) { const a = rnd() * 2 * PI; ball(h, clamp(cos(a) * 99, -p.x + .9, p.x - .9) * (.7 + .3 * rnd()), -1.5 - rnd() * .3, clamp(sin(a) * 99, -p.z + .9, p.z - .9) * (.7 + .3 * rnd()), .5 + rnd() * .6, '#4a352b', { rough: .3, seed: i }); }
    for (const s of p.streets) {      // the dashes in the middle
      for (let a = s.from + .5; a < s.to - .3; a += .95) { const x = s.way === 'x' ? a : s.at, z = s.way === 'x' ? s.at : a; if (hypot(x, z) < PLAZA + .4 || p.junctions.some(j => abs(x - j.x) < ROAD / 2 + WALK && abs(z - j.z) < ROAD / 2 + WALK) || (p.streets.some(o => o !== s && o.way !== s.way && abs((s.way === 'x' ? x : z) - o.at) < ROAD / 2 + .1))) continue; flat(h, x, .012, z, s.way === 'x' ? .46 : .07, s.way === 'x' ? .07 : .46, '#e8d9a0'); }
    }
    for (const c of p.crossings) for (let i = -2; i <= 2; i++) { const o = i * .34; if (c.way === 'x') flat(h, c.x + o, .014, c.z, .2, .74, '#f2efe6'); else flat(h, c.x, .014, c.z + o, .74, .2, '#f2efe6'); }
    const tree = (x, z, s = 1, kind = 0) => {
      if (kind === 2) { tower(h, x, .04, z, .07 * s, .05 * s, .4 * s, '#6d4a32', { n: 6 }); for (const [y, r] of [[.3, .46], [.68, .36], [1.02, .25]]) tower(h, x, y * s, z, r * s, 0, .58 * s, '#3f8f5b', { n: 8, foot: .7 }); return; }
      const hue = ['#69bf5c', '#4fa862', '#f0a3b8'][kind] || '#69bf5c'; tower(h, x, .04, z, .075 * s, .055 * s, .62 * s, '#7a5236', { n: 6 });
      ball(h, x, .98 * s, z, .44 * s, hue, { rough: .12, seed: x + z, up: .92 }); ball(h, x + .24 * s, .8 * s, z + .1 * s, .28 * s, hue, { rough: .12, seed: x * 2 }); ball(h, x - .22 * s, .84 * s, z - .08 * s, .27 * s, hue, { rough: .12, seed: z * 2 });
    };
    const lamp = (x, z) => { tower(h, x, .05, z, .07, .045, .14, '#3a4152', { n: 8 }); tower(h, x, .15, z, .025, .02, 1.28, '#3a4152', { n: 6 }); ball(g, x, 1.5, z, .105, '#ffe6ad'); tower(h, x, 1.58, z, .13, 0, .1, '#3a4152', { n: 8 }); lamps.push([x, z]); };
    const bench = (x, z, yaw) => put(h, [x, .06, z, yaw], h => { box(h, 0, .2, .03, .82, .05, .26, '#b9794a'); box(h, 0, .27, -.12, .82, .24, .045, '#b9794a'); for (const s of [-.32, .32]) box(h, s, 0, .02, .05, .2, .22, '#3a4152'); });
    const bush = (x, z, r = .24) => ball(h, x, .05 + r * .55, z, r, '#4d9e55', { up: .8, rough: .12, seed: x * 3 + z });
    const flowers = (x, z, w, d, n = 9) => { box(h, x, .05, z, w, .1, d, '#8a5f43', { top: '#4d7a3f' }); for (let i = 0; i < n; i++) ball(h, x + (rnd() - .5) * (w - .12), .2, z + (rnd() - .5) * (d - .08), .05 + rnd() * .025, ['#ff7a9c', '#ffd23d', '#ffffff', '#c58bff', '#ff8f4d'][i % 5]); };
    const inPlaza = (x, z, r = PLAZA) => hypot(x, z) < r;

    // The blocks: pavement around, grass inside.
    for (const b of p.blocks) {
      box(h, b.x, 0, b.z, BLOCK, .05, BLOCK, KERB, { top: STONE, foot: .8 }); const i = BLOCK - WALK * 2; box(h, b.x, .05, b.z, i, .015, i, GRASS[0], { top: GRASS[(b.i + b.j) % 2] });
      for (let k = -3; k <= 3; k++) for (const s of [-1, 1]) { flat(h, b.x + k * .8, .053, b.z + s * (BLOCK - WALK) / 2, .02, WALK * .96, KERB); flat(h, b.x + s * (BLOCK - WALK) / 2, .053, b.z + k * .8, WALK * .96, .02, KERB); }
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const x = b.x + sx * (i / 2 + .1), z = b.z + sz * (i / 2 + .1); if (!inPlaza(x, z, PLAZA + .7) && (sz > 0 || sx * b.x > 0)) lamp(x, z); }
    }
    // The plaza with its fountain.
    tower(h, 0, .05, 0, PLAZA, PLAZA, .02, KERB, { n: 48, top: '#d8c8a6' }); for (const [a, b, c, d] of [[2.62, 2.9, '#c2a97d', '#cfb88e'], [1.7, 2.36, '#e4d7ba', '#d9caaa'], [1.05, 1.3, '#c2a97d', '#cfb88e']]) disc(h, 0, .075, 0, a, b, c, { n: 48, other: d });
    tower(h, 0, .06, 0, .84, .8, .2, '#b9b4a7', { n: 24, top: '#8f8b80' }); disc(g, 0, .268, 0, 0, .7, '#3fb4e8', { n: 24, other: '#56c4f0' }); tower(h, 0, .2, 0, .13, .1, .42, '#b9b4a7', { n: 10 }); tower(h, 0, .58, 0, .12, .36, .1, '#c6c1b4', { n: 14 }); disc(g, 0, .69, 0, 0, .3, '#7ad4f7', { n: 14 });
    for (let q = 0; q < 4; q++) { const a = PI / 4 + q * PI / 2; bench(cos(a) * 2.46, sin(a) * 2.46, atan2(-cos(a), -sin(a))); const c = q * PI / 2, x = cos(c) * 2.72, z = sin(c) * 2.72; tower(h, x, .06, z, .3, .34, .2, '#a5654a', { n: 10, top: '#4d7a3f' }); if (q !== 1) tree(x, z, .8, 0); else { bush(x, z, .27); } for (const s of [-.72, .72]) tower(h, cos(c) * 2.86 - sin(c) * s, .06, sin(c) * 2.86 + cos(c) * s, .05, .05, .22, '#3a4152', { n: 6, top: '#ffd23d' }); }
    for (const a of [.30, PI - .30, PI + .30, -.30]) lamp(cos(a) * 2.62, sin(a) * 2.62);

    // Windows: rows of panes on a wall that looks towards +z. Most of them have light behind them.
    const rows = (x0, x1, y0, y1, z, nx, ny, lit, whose, dim = .22) => { const w = (x1 - x0) / nx, t = (y1 - y0) / ny; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const on = rnd() > dim, H = on ? g : h; H.whose = whose; pane(H, x0 + (i + .5) * w, y0 + j * t + t * .16, z + .012, w * .62, t * .66, on ? lit : '#2a3550'); H.whose = -1; } };
    const around = (w, d, f) => { f(w, d / 2); put(h, [0, 0, 0, PI / 2], () => put(g, [0, 0, 0, PI / 2], () => f(d, w / 2))); put(h, [0, 0, 0, -PI / 2], () => put(g, [0, 0, 0, -PI / 2], () => f(d, w / 2))); };      // the front and both sides; nobody sees the back
    const HOUSES = {
      'claude-hq'(w, d, t, me) {
        box(h, 0, 0, 0, w, 1.35, d, '#f4e4d1', { r: .08 }); box(h, 0, 1.35, -.1, w - .7, t - 1.35, d - .5, '#dd7f52', { r: .1, top: '#c56b42' }); box(h, 0, 1.35, 0, w + .06, .09, d + .06, '#c56b42');
        around(w, d, (w, z) => rows(-w / 2 + .15, w / 2 - .15, .72, 1.28, z, round(w * 1.7), 1, '#ffd08a', me)); put(h, [0, 0, -.1], () => put(g, [0, 0, -.1], () => around(w - .7, d - .5, (w, z) => rows(-w / 2 + .15, w / 2 - .15, 1.5, t - .15, z, round(w * 2), 3, '#ffdca0', me))));
        put(g, [0, t + .78, -.35, 0, -.35], g => { for (let i = 0; i < 4; i++) put(g, [0, 0, 0, 0, 0, i * PI / 4], g => box(g, 0, -.62, 0, .13, 1.24, .13, '#ffa552')); }); tower(h, 0, t, -.35, .3, .16, .24, '#8e4a2d', { n: 10 });
      },
      'chatgpt-hq'(w, d, t, me) {
        box(h, 0, 0, 0, w, 1.35, d, '#eef5f1', { r: .08 }); box(h, 0, 1.35, 0, w + .06, .09, d + .06, '#2fb98a');
        put(h, [0, 0, -.1], h => { tower(h, 0, 1.35, 0, 1.16, 1.16, t - 1.35, '#e3efe9', { n: 6, top: '#2fb98a' }); for (let k = 0; k < 4; k++) tower(h, 0, 1.5 + k * .5, 0, 1.2, 1.2, .07, '#2fb98a', { n: 6 }); });
        around(w, d, (w, z) => rows(-w / 2 + .15, w / 2 - .15, .72, 1.28, z, round(w * 1.7), 1, '#b8ffe0', me));
        for (let i = -1; i <= 1; i++) put(h, [0, 0, -.1, (i + .5) * PI / 3 * 1 + (i < 0 ? 0 : 0)], h => put(g, [0, 0, -.1, (i + .5) * PI / 3], () => { for (let k = 0; k < 4; k++) { const H = rnd() > .15 ? g : h; H.whose = me; pane(H, 0, 1.6 + k * .5, 1.012, .82, .3, H === g ? '#a9f7d6' : '#2a3550'); H.whose = -1; } }));
        put(g, [0, t + .68, -.3, 0, -.35], g => { for (let i = 0; i < 6; i++) put(g, [0, 0, 0, 0, 0, i * PI / 3], g => { box(g, 0, .48, 0, .66, .12, .12, '#5cf2b4'); box(g, 0, .18, 0, .26, .08, .1, '#5cf2b4'); }); }); tower(h, 0, t, -.3, .28, .16, .16, '#1f7d5d', { n: 6 });
      },
      'grok-hq'(w, d, t, me) {
        box(h, 0, 0, 0, w, 1.35, d, '#2b3142', { r: .08, top: '#20253a' }); box(h, -.42, 1.35, -.1, w - 1.5, t - 1.35, d - .5, '#232838', { r: .1, top: '#1a1e2c' }); box(h, 1.02, 1.35, -.15, .9, t - 2.0, d - .8, '#343b50', { r: .08 });
        around(w, d, (w, z) => rows(-w / 2 + .15, w / 2 - .15, .72, 1.28, z, round(w * 1.7), 1, '#9be9ff', me)); put(h, [-.42, 0, -.1], () => put(g, [-.42, 0, -.1], () => around(w - 1.5, d - .5, (w, z) => rows(-w / 2 + .12, w / 2 - .12, 1.5, t - .15, z, round(w * 2), 3, '#8fe4ff', me))));
        g.whose = me; for (const s of [-1, 1]) box(g, s * (w / 2 + .005), .05, d / 2 + .005, .05, 1.3, .05, '#38d8ff'); box(g, 0, 1.33, d / 2 + .01, w, .05, .04, '#38d8ff'); g.whose = -1;
        put(g, [-.42, t + .74, -.35, 0, -.35], g => { for (let i = 0; i < 14; i++) put(g, [0, 0, 0, 0, 0, i * PI / 7], g => box(g, 0, .46, 0, .24, .11, .11, '#5fe2ff')); put(g, [0, 0, 0, 0, 0, -PI / 4], g => box(g, 0, -.76, .02, .11, 1.52, .13, '#e9fbff')); }); tower(h, -.42, t, -.35, .26, .15, .16, '#151824', { n: 10 });
        tower(h, 1.02, t - .65, -.2, .03, .015, 1.1, '#8d96ad', { n: 5 }); ball(g, 1.02, t + .48, -.2, .06, '#ff5d73');
      },
      'game-studio'(w, d, t, me) {
        box(h, 0, 0, 0, w, t, d, '#7d5bd6', { r: .1, top: '#6446b5' }); box(h, 0, t - .28, 0, w + .08, .16, d + .08, '#ff8ac0');
        around(w, d, (w, z) => rows(-w / 2 + .2, w / 2 - .2, .75, 1.55, z, round(w * 1.5), 1, '#ffc1e2', me));
        put(h, [0, t + .42, -.25, 0, .42], h => {      // a game controller as big as a car
          box(h, 0, 0, 0, 1.5, .34, .8, '#f3f0fa', { r: .14 }); for (const s of [-1, 1]) put(h, [s * .68, 0, .28, s * .3], h => box(h, 0, 0, .1, .46, .34, .82, '#f3f0fa', { r: .16 }));
          box(h, -.48, .33, .02, .36, .06, .12, '#3b3f58'); box(h, -.48, .33, .02, .12, .06, .36, '#3b3f58'); for (const s of [-.2, .2]) tower(h, s, .33, .3, .12, .14, .12, '#3b3f58', { n: 10 });
        });
        put(g, [0, t + .42, -.25, 0, .42], g => { [['#ff5d73', .13, 0], ['#5fe28a', 0, .13], ['#4fb4ff', -.13, 0], ['#ffd23d', 0, -.13]].forEach(([c, x, z]) => tower(g, .48 + x, .33, .02 + z, .065, .06, .07, c, { n: 10 })); }); for (const s of [-.5, .5]) box(h, s, t - .02, -.3, .14, .42, .14, '#4d3691');
      },
      'content-studio'(w, d, t, me) {
        box(h, 0, 0, 0, w, t, d, '#ffd66e', { r: .1, top: '#e0b04a' }); box(h, 0, 0, 0, w + .07, .34, d + .07, '#3a3550');
        around(w, d, (w, z) => rows(-w / 2 + .2, w / 2 - .2, .75, 1.55, z, round(w * 1.4), 1, '#fff0b8', me));
        put(h, [-.55, t, -.3, .12, -.1], h => { box(h, 0, .05, 0, 1.7, 1.0, .16, '#2b2b3a', { r: .04 }); put(h, [-.83, 1.1, 0, 0, 0, .28], h => { box(h, .85, 0, 0, 1.7, .2, .16, '#f4f1ea'); for (let i = 0; i < 4; i++) box(h, .25 + i * .42, .001, .005, .18, .2, .165, '#2b2b3a'); }); });      // a clapperboard
        put(g, [-.55, t, -.3, .12, -.1], g => S.face(g, [[-.2, .3, .09], [.3, .56, .09], [-.2, .84, .09]], S.shade('#ff5d73')));
        put(h, [1.15, t, -.25, .5], h => { tower(h, 0, 0, 0, .09, .06, .55, '#8d96ad', { n: 8 }); put(h, [0, .72, 0, 0, .75], h => { tower(h, 0, -.05, 0, .1, .48, .2, '#eef0f5', { n: 16, top: '#c9cedb' }); tower(h, 0, .15, 0, .02, .02, .28, '#8d96ad', { n: 5 }); }); });
      },
      'real-estate-hub'(w, d, t, me) {
        box(h, 0, 0, 0, w, 1.25, d, '#fbf3e6', { r: .04 });
        const roof = S.shade('#d8505f'), edge = S.shade('#fbf3e6'), X = w / 2 + .2, Z = d / 2 + .22, y = 1.22, top = t + .55; for (const s of [-1, 1]) S.face(h, s < 0 ? [[X, y, -Z], [-X, y, -Z], [-X, top, 0], [X, top, 0]] : [[-X, y, Z], [X, y, Z], [X, top, 0], [-X, top, 0]], roof, [.85, .85, 1.05, 1.05]); for (const s of [-1, 1]) S.face(h, s > 0 ? [[w / 2, 1.22, d / 2], [w / 2, 1.22, -d / 2], [w / 2, top - .14, 0]] : [[-w / 2, 1.22, -d / 2], [-w / 2, 1.22, d / 2], [-w / 2, top - .14, 0]], edge);
        around(w, d, (w, z) => rows(-w / 2 + .25, w / 2 - .25, .45, 1.1, z, round(w * 1.1), 1, '#ffe3a6', me, .1)); box(h, 1.05, 1.5, -.5, .36, 1.25, .36, '#b7604f'); box(h, 1.05, 2.7, -.5, .44, .1, .44, '#8c4438');
        put(h, [w / 2 + .32, 0, d / 2 + .28], h => { box(h, 0, 0, 0, .06, .95, .06, '#8a5f43'); box(h, .02, .52, .03, .56, .34, .05, '#fdfaf3'); }); pane(g, w / 2 + .34, .57, d / 2 + .28 + .06, .46, .24, '#ff5d73');
      },
      'code-lab'(w, d, t, me) {
        box(h, 0, 0, 0, w, t, d, '#5a6390', { r: .1, top: '#474f78' }); box(h, 0, t, 0, w - .2, .1, d - .2, '#6d77a8');
        around(w, d, (w, z) => { for (let i = 0, n = round(w * 1.3); i < n; i++) for (let k = 0; k < 4; k++) { g.whose = me; const x = -w / 2 + .22 + (i + .5) * (w - .44) / n, l = (w - .44) / n * (.35 + .5 * rnd()); pane(g, x - ((w - .44) / n * .85 - l) / 2, .75 + k * .2, z + .012, l, .09, ['#b9a4ff', '#7df0c8', '#ffd98a', '#8fd6ff'][floor(rnd() * 4)]); g.whose = -1; } });      // lines of code
        put(g, [0, t + .75, -.2, 0, -.3], g => { for (const s of [-1, 1]) for (const u of [-1, 1]) put(g, [s * .72, u * .19, 0, 0, 0, s * u * .75], g => box(g, 0, -.3, 0, .13, .6, .13, '#c3b1ff')); put(g, [0, 0, 0, 0, 0, -.28], g => box(g, 0, -.5, 0, .12, 1.0, .12, '#7df0c8')); }); for (const s of [-.72, 0, .72]) box(h, s, t, -.3, .08, .4, .08, '#38405f');
        for (const s of [-1, 1]) { box(h, s * 1.4, t + .1, -.75, .42, .42, .42, '#d5d9e6', { r: .04 }); tower(h, s * 1.4, t + .52, -.75, .15, .15, .03, '#38405f', { n: 10 }); }
      },
    };
    for (const id of ids) {
      const b = p.places[id], me = ids.indexOf(id), color = { 'claude-hq': '#ff9a3d', 'chatgpt-hq': '#4dffa6', 'grok-hq': '#2ee6ff', 'game-studio': '#ff8ac8', 'content-studio': '#ffd23d', 'real-estate-hub': '#ff7385', 'code-lab': '#b9a4ff' }[id];
      put(h, [b.x, .05, b.z], () => put(g, [b.x, .05, b.z], () => {
        HOUSES[id](b.w, b.d, b.h, me); const z = b.d / 2;
        box(h, 0, 0, z, 1.0, 1.2, .1, '#2b2f3f'); g.whose = me; pane(g, 0, .04, z + .06, .78, 1.06, '#fff1c9'); g.whose = -1; box(h, 0, .04, z + .07, .03, 1.06, .02, '#2b2f3f'); box(h, 0, 0, z + .28, 1.2, .025, .5, '#8e8a7d');
        put(h, [0, 1.72, z + .2, 0, -.5], h => { box(h, 0, -.52, -.05, 2.96, 1.04, .08, '#141826', { r: .03 }); }); for (const s of [-1.2, 1.2]) box(h, s, 1.2, z + .06, .06, .4, .06, '#3a4152');
      }));
      signs.push({ id, color, x: b.x, y: 1.77, z: b.z + b.d / 2 + .2, w: 2.9, h: .98, lean: -.5 }); steam[id] = [b.x, b.h + .4, b.z];
      // The garden in front of it.
      const y = b.z + b.d / 2, block = p.blocks[b.block], left = block.x - BLOCK / 2 + WALK, right = block.x + BLOCK / 2 - WALK, low = block.z + BLOCK / 2 - WALK, room = low - y; box(h, b.x, .05, (y + low) / 2 + .1, .8, .02, room, '#d9d3c3', { top: '#d9d3c3' });
      for (const s of [-1, 1]) { const x = b.x + s * 1.25; if (room > .55 && !inPlaza(x + .5 * s, low, PLAZA + .2)) flowers(x, low - .25, 1.0, .26); }
      const spots = [[left + .3, block.z - 1.5], [right - .3, block.z - 1.5], [left + .28, block.z + .3], [right - .28, block.z + .3], [left + .35, low - .3], [right - .35, low - .3]];
      spots.forEach(([x, z], i) => { if (inPlaza(x, z, PLAZA + .45) || (abs(x - b.x) < b.w / 2 + .22 && abs(z - b.z) < b.d / 2 + .22)) return; if (i % 2 === me % 2 || i > 3) tree(x, z, .62 + rnd() * .2, (me + i) % 4 === 3 ? 2 : (me + i) % 3); else bush(x, z); });
    }
    const park = p.blocks.find(b => b.id === 'park');
    if (park) {
      const { x, z } = park; disc(h, park.pond.x, .068, park.pond.z, 0, 1.12, '#d9cfa9', { n: 22 }); disc(g, park.pond.x, .074, park.pond.z, 0, .96, '#3aa5d8', { n: 22, other: '#45b2e2' }); for (const [a, r] of [[.4, .9], [2.2, .98], [3.9, .92], [5.2, 1.0]]) ball(h, park.pond.x + cos(a) * r, .1, park.pond.z + sin(a) * r, .13, '#a9a596', { rough: .3, seed: a });
      for (const [a, b, w, d] of [[.1, 1.75, .46, 1.0], [.1, .95, .46, .9]]) box(h, x + a, .055, z + b, w, .02, d, '#d9d3c3');
      for (const s of park.seats) { const n = p.nodes[s.node]; bench(n.x - sin(s.yaw) * .02, n.z - cos(s.yaw) * .02, s.yaw); }
      [[-1.6, -1.55, 1, 0], [-.75, -1.6, .85, 1], [1.6, .15, .8, 3], [1.65, -1.65, .9, 2], [-1.65, .3, .8, 2], [-1.6, 1.75, .8, 3], [1.65, 1.8, .75, 1], [-1.05, -.7, .7, 2]].forEach(([a, b, s, k]) => { if (!inPlaza(x + a, z + b, PLAZA + .3)) tree(x + a, z + b, s, k === 3 ? 2 : k); }); if (!inPlaza(x + .85, z + 1.75, PLAZA + .4)) flowers(x + .9, z + 1.78, .9, .26);
      const duck = (a, b, yaw) => put(h, [park.pond.x + a, .1, park.pond.z + b, yaw], h => { ball(h, 0, .03, 0, .1, '#ffe066', { up: .7 }); ball(h, 0, .14, .07, .06, '#ffe066'); box(h, 0, .12, .14, .04, .02, .05, '#ff9a3d'); }); duck(.25, .2, .8); duck(-.3, -.25, 2.4);
    }
    return { solid: h, glow: g, signs, lamps, steam, ids };
  }

  /* ---------- the picture ---------- */
  const LENS = 24 * PI / 180, WORD = { working: 'working', review: 'needs you', standby: 'standby' };
  function start(canvas, { labels, onPick = () => {}, onOffice = () => {}, onPlace = () => {}, onFlick = () => {}, onView = () => {}, reduce = false, dpr = 0 }) {
    const T = root.THREE, want = { alpha: true, antialias: true, powerPreference: 'high-performance', premultipliedAlpha: true }; if (!T) return null;
    const gl = canvas.getContext('webgl2', want) || canvas.getContext('webgl', want); if (!gl) return null;
    const R = new T.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true }), S = shapes(T), scene = new T.Scene(), cam = new T.PerspectiveCamera(LENS * 180 / PI, 1, 1, 400), clock = () => performance.now(), still = reduce;
    R.outputEncoding = T.sRGBEncoding; R.setClearColor(0, 0); R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.shadowMap.autoUpdate = false; R.info.autoReset = false;
    // A warm sun low on the left, and the blue of space from everywhere else.
    const sun = new T.DirectionalLight('#ffe0b0', 1.12); sun.position.set(-11, 17, 9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .03; scene.add(sun, sun.target, new T.HemisphereLight('#cfe0ff', '#7a6688', .74));
    const U = { uTime: { value: 0 }, uBusy: { value: new Float32Array(8) }, uDot: { value: 1 } }, MOST = 32;
    const COLOR = 'vec3 shown(vec3 c){return pow(max(c,0.),vec3(1./2.2));}';
    const mats = {
      solid: new T.MeshLambertMaterial({ vertexColors: true }),
      glow: new T.ShaderMaterial({ uniforms: U, vertexShader: `attribute vec3 color; attribute float who; varying vec3 vC; uniform float uTime; uniform float uBusy[8];
        void main(){ float b = 1.; if (who > -.5) { int k = int(who + .5); b = .78 + uBusy[k] * (.38 + .22 * sin(uTime * 2.6 + position.x * 5. + position.y * 7.)); } vC = color * b; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, fragmentShader: `varying vec3 vC; ${COLOR} void main(){ gl_FragColor = vec4(shown(vC), 1.); }` }),
      // Round and soft: the light under a lamp, and the shadow under somebody's feet.
      pool: new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: {}, vertexShader: 'varying vec2 vU; void main(){ vU = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 vU; void main(){ float d = max(0., 1. - length(vU)); gl_FragColor = vec4(vec3(1., .78, .45) * d * d * .34, 1.); }' }),
      under: new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: {}, vertexShader: 'varying vec2 vU; void main(){ vU = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 vU; void main(){ float d = max(0., 1. - length(vU)); gl_FragColor = vec4(.03, .04, .10, min(.5, d * 1.1)); }' }),
      ring: new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: U.uTime, uC: { value: new T.Color() }, uA: { value: 0 } }, vertexShader: 'varying vec2 vU; void main(){ vU = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 vU; uniform float uTime, uA; uniform vec3 uC; void main(){ float r = length(vU), w = .74 + .06 * sin(uTime * 4.); gl_FragColor = vec4(uC, uA * (smoothstep(.12, .0, abs(r - w)) + .22 * step(r, w))); }' }),
      // Drops in the fountain, and sparks over every house where somebody works.
      dots: new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: U, vertexShader: `attribute vec4 seed; attribute vec3 tone; varying vec4 vC; uniform float uTime, uDot; uniform float uBusy[8];
        void main(){ vec3 p = position; float s; if (seed.w < 0.) { float t = fract(uTime * .62 + seed.x), a = seed.y * 6.2832; p.xz += vec2(cos(a), sin(a)) * t * .52; p.y += 1.15 * t - 1.72 * t * t + .1; vC = vec4(tone, .9 * (1. - t * .6)); s = .085; }
        else { int k = int(seed.w + .5); float t = fract(uTime * (.16 + .1 * seed.z) + seed.x); p += vec3(seed.y * 2.6 - 1.3 + sin(uTime + seed.x * 40.) * .12, t * 1.5, seed.z * .9 - .4); vC = vec4(tone, uBusy[k] * sin(t * 3.1416) * .95); s = .11 * (1. - t * .5); }
        vec4 m = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * m; gl_PointSize = max(1.5, s * uDot / -m.z); }`, fragmentShader: `varying vec4 vC; ${COLOR} void main(){ float d = length(gl_PointCoord * 2. - 1.); if (d > 1. || vC.a < .02) discard; gl_FragColor = vec4(shown(vC.rgb), vC.a * smoothstep(1., .55, d)); }` }),
      sign: new T.MeshBasicMaterial(), tint: new T.MeshLambertMaterial({ vertexColors: true }), eyes: new T.MeshBasicMaterial({ vertexColors: true }),
    };
    let town = null, folk = null, things = null, cast = [], places = [], tags = new Map(), boards = new Map(), focused = null, visited = null, ready = false, lost = false, dead = false, on = true, talker = null, steps = [], stale = true;
    const it = {}, extra = [];

    /* ---------- the AIs and the cars ---------- */
    function models() {
      const { heap, box, round: tower, ball, geometry, put, face } = S, white = '#ffffff', mesh = (name, h, mat, n) => { const m = new T.InstancedMesh(geometry(h), mat, n); m.frustumCulled = false; m.receiveShadow = mat !== mats.eyes; m.setColorAt(0, new T.Color(1, 1, 1)); m.count = 0; m.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.add(m); it[name] = m; extra.push(m); };
      const body = heap(); tower(body, 0, 0, 0, .17, .215, .16, white, { n: 12, lid: false, foot: .7 }); tower(body, 0, .16, 0, .215, .185, .2, white, { n: 12 }); mesh('body', body, mats.tint, MOST);
      const head = heap(); box(head, 0, 0, 0, .54, .4, .46, '#f3f5fa', { r: .12, foot: .8 }); box(head, 0, .07, .205, .42, .25, .05, '#10131f', { r: .02, foot: 1 }); mesh('head', head, mats.tint, MOST);
      const cap = heap(); box(cap, 0, .33, -.01, .5, .1, .43, white, { r: .07, foot: 1 }); for (const s of [-1, 1]) put(cap, [s * .27, .19, 0, 0, 0, -s * PI / 2], c => tower(c, 0, 0, 0, .1, .085, .06, white, { n: 10, foot: .9 })); mesh('cap', cap, mats.tint, MOST);
      const eyes = heap(); for (const s of [-1, 1]) box(eyes, s * .095, .135, .258, .075, .12, .012, white, { foot: 1 }); tower(eyes, 0, .43, -.02, .012, .012, .15, '#8d96ad', { n: 5 }); ball(eyes, 0, .61, -.02, .062, white); mesh('eyes', eyes, mats.eyes, MOST);
      const limb = heap(); box(limb, 0, -.25, 0, .11, .27, .12, white, { r: .035, foot: .7 }); box(limb, 0, -.29, .025, .125, .08, .18, '#2c3246', { r: .03 }); mesh('limb', limb, mats.tint, MOST * 4);
      const car = heap(); box(car, 0, .1, 0, .56, .22, 1.06, white, { r: .07 }); box(car, 0, .31, -.05, .48, .2, .56, '#27304a', { r: .07 }); box(car, 0, .46, -.05, .42, .06, .46, white, { r: .03 }); for (const x of [-.25, .25]) for (const z of [-.32, .32]) put(car, [x, .11, z, 0, 0, PI / 2], c => tower(c, 0, -.05, 0, .11, .11, .1, '#161a26', { n: 10 })); for (const x of [-.18, .18]) { box(car, x, .17, .52, .12, .07, .03, '#fff6cf', { foot: 1 }); box(car, x, .17, -.52, .12, .07, .03, '#ff4d5e', { foot: 1 }); } mesh('car', car, mats.tint, 8);
      const spot = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-PI / 2), mats.under, MOST + 8); spot.frustumCulled = false; spot.count = 0; spot.renderOrder = 2; scene.add(spot); it.under = spot; extra.push(spot);
      it.ring = new T.Mesh(new T.PlaneGeometry(1.5, 1.5).rotateX(-PI / 2), mats.ring); it.ring.renderOrder = 3; it.ring.visible = false; scene.add(it.ring); extra.push(it.ring);
    }
    /* ---------- the town itself ---------- */
    function signboards(list) {
      const c = document.createElement('canvas'), W = 512, H = 174; c.width = W * 2; c.height = H * 4; const x = c.getContext('2d'); if (!x) return null; x.textBaseline = 'middle';
      list.forEach((s, i) => {
        const p = PLACE[s.id], words = p.label.split(' '), two = words.length > 2 ? [words.slice(0, -1).join(' '), words.at(-1)] : words, office = p.office || s.id; x.save(); x.translate(i % 2 * W, floor(i / 2) * H);
        x.fillStyle = '#0c1020'; x.fillRect(0, 0, W, H); x.strokeStyle = s.color; x.lineWidth = 9; x.strokeRect(9, 9, W - 18, H - 18);
        x.save(); x.translate(26, H / 2 - 56); x.scale(4.6, 4.6); x.lineWidth = 2.3; x.lineCap = x.lineJoin = 'round'; try { x.stroke(new Path2D(MARKS[office])); } catch (e) {} x.restore();
        const room = W - 178; two.forEach((w, k) => { let size = two.length > 1 ? (k ? 58 : 76) : 80; const font = n => { x.font = `800 ${n}px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace`; }; font(size); const wide = x.measureText(w).width; if (wide > room) font(size * room / wide); x.fillStyle = k ? s.color : '#ffffff'; x.fillText(w, 154, two.length > 1 ? (k ? H * .72 : H * .34) : H / 2); });
        x.restore();
      });
      const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = min(8, R.capabilities.getMaxAnisotropy()); return t;
    }
    let PLACE = {};
    function raise(p) {
      for (const k of ['solid', 'glow', 'pools', 'signs', 'dots']) if (it[k]) { scene.remove(it[k]); it[k].geometry.dispose(); }
      const b = build(T, S, p); things = b; PLACE = Object.fromEntries(places.map(q => [q.id, q]));
      it.solid = new T.Mesh(S.geometry(b.solid), mats.solid); it.solid.castShadow = it.solid.receiveShadow = true; it.glow = new T.Mesh(S.geometry(b.glow), mats.glow); scene.add(it.solid, it.glow);
      const quad = (at, uv, tri, corners, uvs) => { const n = at.length / 3; corners.forEach(c => at.push(...c)); uv.push(...uvs); tri.push(n, n + 1, n + 2, n, n + 2, n + 3); }, made = (at, uv, tri) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(at), 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(tri); return g; };
      let at = [], uv = [], tri = []; for (const [x, z] of b.lamps) quad(at, uv, tri, [[x - 1.1, .085, z + 1.1], [x + 1.1, .085, z + 1.1], [x + 1.1, .085, z - 1.1], [x - 1.1, .085, z - 1.1]], [0, 0, 1, 0, 1, 1, 0, 1]); it.pools = new T.Mesh(made(at, uv, tri), mats.pool); it.pools.renderOrder = 1; scene.add(it.pools);
      at = []; uv = []; tri = []; b.signs.forEach((s, i) => { const c = cos(s.lean), n = sin(s.lean), X = s.w / 2, Y = s.h / 2, u = i % 2 / 2, v = 1 - (floor(i / 2) + 1) / 4, off = .02; quad(at, uv, tri, [[s.x - X, s.y - Y * c, s.z - Y * n + off], [s.x + X, s.y - Y * c, s.z - Y * n + off], [s.x + X, s.y + Y * c, s.z + Y * n + off], [s.x - X, s.y + Y * c, s.z + Y * n + off]], [u, v, u + .5, v, u + .5, v + .25, u, v + .25]); });
      mats.sign.map?.dispose(); mats.sign.map = signboards(b.signs); mats.sign.needsUpdate = true; it.signs = new T.Mesh(made(at, uv, tri), mats.sign); scene.add(it.signs);
      const pos = [], seed = [], tone = [], rnd = chance(5); for (let i = 0; i < 46; i++) { pos.push(0, .66, 0); seed.push(rnd(), rnd(), rnd(), -1); tone.push(.62, .88, 1); } b.signs.forEach(s => { const c = S.shade(s.color), [x, y, z] = b.steam[s.id]; for (let i = 0; i < 9; i++) { pos.push(x, y, z); seed.push(rnd(), rnd(), rnd(), b.ids.indexOf(s.id)); tone.push(...c); } });
      const g = new T.BufferGeometry(); for (const [n, l, k] of [['position', pos, 3], ['seed', seed, 4], ['tone', tone, 3]]) g.setAttribute(n, new T.BufferAttribute(new Float32Array(l), k)); it.dots = new T.Points(g, mats.dots); it.dots.frustumCulled = false; it.dots.renderOrder = 4; scene.add(it.dots);
      // The sun only looks at the town, as closely as it can.
      const c = sun.shadow.camera, eye = new T.Object3D(), v = new T.Vector3(), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; eye.position.copy(sun.position); eye.lookAt(0, 0, 0); eye.rotateY(PI); eye.updateMatrixWorld(); const back = eye.matrixWorld.clone().invert();
      for (const x of [-p.x, p.x]) for (const z of [-p.z, p.z]) for (const y of [0, 4.6]) { v.set(x, y, z).applyMatrix4(back); [v.x, v.y, v.z].forEach((n, i) => { lo[i] = min(lo[i], n); hi[i] = max(hi[i], n); }); } c.left = lo[0]; c.right = hi[0]; c.bottom = lo[1]; c.top = hi[1]; c.near = -hi[2] - 1; c.far = -lo[2] + 1; c.updateProjectionMatrix(); R.shadowMap.needsUpdate = true;
    }

    /* ---------- names ---------- */
    const SVG = 'http://www.w3.org/2000/svg', mark = d => { const s = document.createElementNS(SVG, 'svg'), q = document.createElementNS(SVG, 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); q.setAttribute('d', d); s.append(q); return s; };
    const label = kind => { const b = document.createElement('button'), t = document.createElement('span'); b.type = 'button'; b.className = kind; t.append(document.createElement('b'), document.createElement('small')); b.append(t); b.style.visibility = 'hidden'; return { el: b, name: t.firstChild, more: t.lastChild, shown: null, px: 1e9, py: 1e9, x: 0, y: 0, dx: 0, dy: 0, w: 0, h: 0, X: 0, Y: 0, rank: 0, tail: 1e9 }; };
    const say = (e, text) => { if (e.textContent !== text) { e.textContent = text; stale = true; } }, note = (e, k, v) => { if (e.dataset[k] !== v) e.dataset[k] = v; };
    const nameOf = id => PLACE[id]?.name || places.find(p => p.id === id)?.name || id;
    function show(l, yes) { if (yes !== l.shown) { l.shown = yes; l.el.style.visibility = yes ? '' : 'hidden'; l.el.style.opacity = yes ? '' : '0'; } }
    function place(l) { const x = l.X - l.w / 2, y = l.Y - l.h / 2; if (abs(x - l.px) + abs(y - l.py) > .05) { l.px = x; l.py = y; l.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`; } }

    // walkers and places: see Crew.city.
    function set(next) {
      if (dead) return; const was = cast.map(c => c.key).join(); cast = next.walkers.slice(0, MOST); places = next.places; PLACE = Object.fromEntries(places.map(q => [q.id, q]));
      for (const q of places) {
        let l = boards.get(q.id); if (!l) { l = label('olabel'); l.el.dataset.place = q.id; if (q.office) l.el.dataset.office = q.office; l.el.style.setProperty('--c', q.color); l.fixed = true; l.id = q.id; labels.append(l.el); boards.set(q.id, l); }
        say(l.name, q.label); say(l.more, q.line); l.el.toggleAttribute('data-busy', q.busy > 0); l.el.toggleAttribute('data-beacon', q.asks > 0); l.el.setAttribute('aria-label', `${q.name}: ${q.line}`);
      }
      for (const [key, l] of tags) if (!cast.some(c => c.key === key)) { l.el.remove(); tags.delete(key); if (focused === key) focused = null; }
      for (const c of cast) {
        let l = tags.get(c.key); if (!l) { l = label('rlabel'); l.el.prepend(mark(MARKS[c.office] || MARKS.grok)); l.el.dataset[c.twin ? 'twin' : 'robot'] = c.id; l.key = c.key; tags.set(c.key, l); labels.append(l.el); }
        l.el.style.setProperty('--c', c.color); l.el.style.setProperty('--a', c.accent); say(l.name, c.short || c.name); note(l.el, 'state', WORD[c.state] ? c.state : 'standby'); l.el.toggleAttribute('data-beacon', !!c.beacon); note(l.el, 'office', c.office); delete l.el.dataset.office; l.el.dataset.of = c.office; l.rank = (c.beacon ? 6 : 0) + (c.state === 'working' ? 3 : 1) - c.twin * .5; l.said = '';
      }
      if (folk) { folk.set(cast); if (still || was !== cast.map(c => c.key).join() && still) folk.settle(); paint(); } stale = true; ask();
    }
    function paint() {      // everybody's colours
      const c = new T.Color(), as = (hex, k = 1) => c.set(/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#2ee6ff').convertSRGBToLinear().multiplyScalar(k); folk.actors.forEach((a, i) => { it.body.setColorAt(i, as(a.color)); it.cap.setColorAt(i, as(a.color)); it.head.setColorAt(i, c.setRGB(1, 1, 1)); it.eyes.setColorAt(i, as(a.accent, 1.15)); for (let k = 0; k < 4; k++) it.limb.setColorAt(i * 4 + k, as(a.color, .8)); });
      ['#ffd23d', '#ff5d73', '#4fb4ff', '#f3f5fa'].forEach((h, i) => { for (let k = i; k < 8; k += 4) it.car.setColorAt(k, as(h)); }); for (const k of ['body', 'cap', 'head', 'eyes', 'limb', 'car']) if (it[k].instanceColor) it[k].instanceColor.needsUpdate = true;
    }

    /* ---------- everybody in their place, sixty times a second ---------- */
    const O = new T.Object3D(), M = new T.Matrix4(), HEAD = new T.Matrix4(), hold = (x, y, z, rx, ry, rz, s = 1) => { O.position.set(x, y, z); O.rotation.set(rx, ry, rz, 'YXZ'); O.scale.set(s, s, s); O.updateMatrix(); return O.matrix; }, SIZE = 1.32;
    function pose(t) {
      let n = 0;
      folk.actors.forEach((a, i) => {
        const go = clamp(a.speed / .8, 0, 1), sit = a.doing === 'sit' && !a.way.length ? 1 : 0; a.sat = still ? sit : mix(a.sat || 0, sit, .16); const s = a.sat, swing = sin(a.stride) * .75 * go, bob = abs(cos(a.stride)) * .045 * go + (go < .1 && !still ? sin(t * 2.1 + i * 1.7) * .008 : 0), inn = a.inside, size = SIZE * (1 - inn * .999), chat = a.doing === 'chat' ? 1 : 0, talks = talker === a ? 1 : 0, wave = a.doing === 'wait' || talks ? 1 : 0;
        const x = a.x + a.ox + sin(a.yaw) * inn * .3, z = a.z + a.oz + cos(a.yaw) * inn * .3; a.sx = x; a.sz = z; const y = .08 + bob * size + s * .02;
        M.copy(hold(x, y, z, 0, a.yaw, sin(a.stride) * .035 * go, size));
        const add = (mesh, k, ...h) => mesh.setMatrixAt(k, hold(...h).premultiply(M));
        add(it.body, i, 0, .27 - s * .02, 0, go * .06, 0, 0); HEAD.copy(hold(0, .64 - s * .02, .01, chat && !still ? sin(t * 5 + i * 2.6) * .10 : talks * (level * -.25) + go * .04, !still && !go ? sin(t * .6 + i * 2.2) * .28 * (1 - chat) : 0, chat && !still ? sin(t * 2.3 + i) * .07 : 0)).premultiply(M); it.head.setMatrixAt(i, HEAD); it.cap.setMatrixAt(i, HEAD); it.eyes.setMatrixAt(i, HEAD);
        for (const k of [0, 1]) { const h = k ? 1 : -1; add(it.limb, i * 4 + k, h * .095, .3, s * .06, mix(-h * swing, -1.45, s), 0, 0); const up = wave && k ? 1 : 0; add(it.limb, i * 4 + 2 + k, h * .235, .6, 0, h * swing * .85 - s * .5 - (chat && !still ? (.5 + sin(t * 4 + i + k * 2) * .35) * (sin(t * .9 + i * 3 + k) > 0 ? 1 : .2) : 0), 0, h * (.16 + up * (2.5 + (still ? 0 : sin(t * 7) * .3))), .82); }
        it.under.setMatrixAt(n++, hold(x, .092, z, 0, 0, 0, .78 * (1 - inn)));
      });
      folk.cars.forEach((c, i) => { it.car.setMatrixAt(i, hold(c.x, .015, c.z, 0, c.yaw, 0, max(.001, c.size))); it.under.setMatrixAt(n++, hold(c.x, .03, c.z, 0, c.yaw, 0, 1.55 * c.size)); });
      it.body.count = it.head.count = it.cap.count = it.eyes.count = folk.actors.length; it.limb.count = folk.actors.length * 4; it.car.count = folk.cars.length; it.under.count = n; for (const k of ['body', 'head', 'cap', 'eyes', 'limb', 'car', 'under']) it[k].instanceMatrix.needsUpdate = true;
      const f = focused && folk.actors.find(a => a.key === focused), r = mats.ring.uniforms; it.ring.visible = !!f && f.inside < .5; if (f) { it.ring.position.set(f.sx, .1, f.sz); r.uC.value.set(f.color); r.uA.value = .85 * (1 - f.inside); }
    }

    /* ---------- the camera ----------
       goal: where the town, a house or somebody walking wants it. me: how far the person watching has moved, turned, raised or
       zoomed it; eye follows me a little later, which takes the edges off every finger. */
    let W = 0, H = 0, inset = { top: 0, right: 0, bottom: 0, left: 0 }, zoom = 1, goal = null, sharp = 1, level = 0, told = '', tour = 0;
    const view = {}, me = { x: 0, z: 0, yaw: 0, tilt: 0, zoom: 1 }, eye = { ...me }, push = { x: 0, z: 0, yaw: 0 }, FAR = { yaw: 1.05, zoom: 5 };
    const clear = {}, free = () => { clear.left = inset.left; clear.top = inset.top; clear.right = W - inset.right; clear.bottom = H - inset.bottom; return clear; }, room = () => { const a = free(); return [max(60, a.right - a.left), max(60, a.bottom - a.top)]; };
    function aim(jump) {
      if (!W || !town) return; const a = free(), [w, h] = room(), look = VIEW[town.tall ? 'tall' : 'wide'], pad = min(w, h) * .025 + 3, who = focused && folk.actors.find(x => x.key === focused), house = visited && town.places[visited];
      const near = (x, z, y0, y1, r) => [-1, 1].flatMap(s => [[x + s * r, y0, z + .8], [x + s * r, y1, z]]), to = { yaw: look.yaw, tilt: who || house ? .72 : look.tilt };
      const points = who ? near(who.inside > .5 && town.places[who.place] ? town.places[who.place].x : who.x, who.inside > .5 && town.places[who.place] ? town.places[who.place].z + 1.2 : who.z, -.6, 3.1, 2.7) : house ? near(house.x, house.z + .8, -.4, house.h + 1.5, 2.9) : outline(town);
      goal = { ...frame(points, { ...to, zoom, w: w - pad * 2, h: h - pad * 2 }), ...to, mx: a.left + w / 2, my: a.top + h / 2 }; if (jump || still || !('x' in view)) Object.assign(view, goal);
    }
    const LIMIT = () => { const k = max(.10, 1 - .9 / me.zoom); return [town.x * k, town.z * k]; };
    function look(dt) {
      if (focused) aim(); const r = still ? 1 : 1 - exp(-(focused ? 3.4 : 4.2) * dt); for (const k in goal) view[k] = mix(view[k], goal[k], r);
      if (!fingers.size) {      // let go: it glides on for a moment, and what went too far comes back
        const k = exp(-4.2 * dt); me.x += push.x * dt; me.z += push.z * dt; me.yaw += push.yaw * dt; push.x *= k; push.z *= k; push.yaw *= k; const [lx, lz] = LIMIT(), back = (v, a, b) => still ? clamp(v, a, b) : ease(v, clamp(v, a, b), 9, dt);
        me.x = back(me.x, -lx, lx); me.z = back(me.z, -lz, lz); me.yaw = back(me.yaw, -FAR.yaw, FAR.yaw); me.zoom = back(me.zoom, 1, FAR.zoom); me.tilt = back(me.tilt, -.42, .34);
      }
      const q = still ? 1 : 1 - exp(-(fingers.size ? 26 : 13) * dt); for (const k in me) eye[k] = k === 'zoom' ? exp(mix(Math.log(eye.zoom), Math.log(me.zoom), q)) : mix(eye[k], me[k], q);
      const yaw = view.yaw + eye.yaw, tilt = clamp(view.tilt + eye.tilt, .36, 1.32), far = view.far / eye.zoom, x = view.x + eye.x, z = view.z + eye.z; view.now = { yaw, tilt, far, ppu: zoom / far };
      cam.position.set(x + sin(yaw) * cos(tilt) * far, view.y + sin(tilt) * far, z + cos(yaw) * cos(tilt) * far); cam.lookAt(x, view.y, z); cam.near = max(.5, far - 30); cam.far = far + 34; cam.setViewOffset(W, H, W / 2 - view.mx, H / 2 - view.my, W, H); cam.updateMatrixWorld();
      const s = moved() ? 'moved' : 'home'; if (s !== told) { told = s; onView(s === 'moved'); }
    }
    const moved = () => abs(me.x) + abs(me.z) > .4 || abs(me.yaw) > .06 || abs(me.tilt) > .06 || me.zoom > 1.04;
    // px on the screen to the ground, as the camera stands now.
    function ground(dx, dy, ppu = view.now.ppu) { const { yaw, tilt } = view.now, u = dx / ppu, v = -dy / ppu / sin(tilt); return [u * cos(yaw) - v * sin(yaw), -u * sin(yaw) - v * cos(yaw)]; }
    function zoomTo(z, x, y) {      // what is under the finger stays there
      z = clamp(z, .82, FAR.zoom * 1.15); const b = canvas.getBoundingClientRect(), base = zoom / view.far, [ax, az] = ground(x - b.left - view.mx, y - b.top - view.my, base * me.zoom), [bx, bz] = ground(x - b.left - view.mx, y - b.top - view.my, base * z); me.x += ax - bx; me.z += az - bz; me.zoom = z;
      const [lx, lz] = LIMIT(); me.x = clamp(me.x, -lx - 1.5, lx + 1.5); me.z = clamp(me.z, -lz - 1.5, lz + 1.5);
    }
    const home = () => { me.x = me.z = me.yaw = me.tilt = push.x = push.z = push.yaw = 0; me.zoom = 1; ask(); };

    /* ---------- labels ---------- */
    const P = new T.Vector3(), list = [];
    function names(dt) {
      // First what they say, then how much room that takes, and only then where it goes.
      for (const a of folk.actors) {
        const l = tags.get(a.key), text = thought(a), brief = a.state === 'standby' && !a.errand; if (l.said !== text + a.doing) { l.said = text + a.doing; say(l.more, brief ? '' : text); stale = true; if (l.el.hasAttribute('data-brief') !== brief) { l.el.toggleAttribute('data-brief', brief); } note(l.el, 'doing', a.doing === 'work' && !a.errand ? 'rest' : a.doing); l.el.setAttribute('aria-label', `${a.name}, ${WORD[a.state] || WORD.standby}. ${where(a, nameOf)}${brief ? '' : '. ' + text}`); }
      }
      if (stale) { stale = false; for (const l of [...tags.values(), ...boards.values()]) { if (!l.fixed) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; } } }
      const area = free(), see = (x, y, z) => { P.set(x, y, z).project(cam); return [(P.x + 1) * W / 2, (1 - P.y) * H / 2]; }; list.length = 0;
      for (const s of things.signs) {      // the button over a sign is exactly as big as the sign, and at least as big as a finger
        const l = boards.get(s.id); if (!l) continue; const n = sin(s.lean) * s.h / 2, c = cos(s.lean) * s.h / 2, q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => see(s.x + a * s.w / 2, s.y + b * c, s.z + b * n)), xs = q.map(p => p[0]), ys = q.map(p => p[1]), w = max(...xs) - min(...xs), h = max(...ys) - min(...ys); l.x = (max(...xs) + min(...xs)) / 2; l.y = (max(...ys) + min(...ys)) / 2;
        const seen = l.x > area.left - w / 3 && l.x < area.right + w / 3 && l.y > area.top - h / 3 && l.y < area.bottom + h / 3; show(l, seen); if (!seen) continue; if (abs(w - l.w) > .6 || abs(h - l.h) > .6) { l.w = w; l.h = h; l.el.style.width = w.toFixed(1) + 'px'; l.el.style.height = h.toFixed(1) + 'px'; } list.push(l);
      }
      for (const a of folk.actors) {
        const l = tags.get(a.key), b = a.inside > .5 && town.places[a.place];
        const [x, y] = b ? see(b.x, .55, b.z + b.d / 2 + .5) : see(a.sx, 1.7 - (a.sat || 0) * .2, a.sz), may = focused ? focused === a.key : !visited || (a.errand?.place === visited || a.place === visited || a.hq === visited), seen = may && x > area.left - 6 && x < area.right + 6 && y > area.top - 4 && y < area.bottom + 26;
        l.x = x; l.y = b ? y : y - l.h / 2 - 3; l.top = l.rank + (focused === a.key ? 20 : 0); if (seen) list.push(l); else { show(l, false); l.dx = l.dy = 0; }
      }
      untangle(list, area, 3, dt); for (const l of list) { if (!l.fixed) { show(l, !l.hide); const tail = round(clamp(l.x - l.X, -l.w / 2 + 9, l.w / 2 - 9)); if (tail !== l.tail) { l.tail = tail; l.el.style.setProperty('--tail', tail + 'px'); } } if (l.shown) place(l); }
    }

    /* ---------- fingers, mouse and wheel ----------
       One finger moves the town, two zoom, turn and tilt it. A quick flick to the side turns the page, as long as the whole
       town is in view. A mouse moves it too, and turns it with the right button or Shift. */
    const fingers = new Map(); let pinch = null, tapped = { t: -1e9, x: 0, y: 0 }, ignore = false;
    function pickAt(x, y) {
      const b = canvas.getBoundingClientRect(), px = x - b.left, py = y - b.top; let best = null, near = max(20, view.now.ppu * .8); const at = (x, y, z) => { P.set(x, y, z).project(cam); return [(P.x + 1) * W / 2, (1 - P.y) * H / 2]; };
      for (const a of folk.actors) if (a.inside < .5) { const [ax, ay] = at(a.sx, .75, a.sz), d = hypot(ax - px, ay - py); if (d < near) { near = d; best = { who: a }; } } if (best) return best;
      const from = cam.position, ray = P.set(px / W * 2 - 1, 1 - py / H * 2, .5).unproject(cam).sub(from).normalize(); let first = 1e9;
      for (const q of Object.values(town.places)) { let lo = -1e9, hi = 1e9; for (const [k, a, c] of [['x', q.x - q.w / 2, q.x + q.w / 2], ['y', 0, q.h + .9], ['z', q.z - q.d / 2, q.z + q.d / 2 + .3]]) { const d = ray[k] || 1e-9, m = (a - from[k]) / d, n = (c - from[k]) / d; lo = max(lo, min(m, n)); hi = min(hi, max(m, n)); } if (lo < hi && lo < first) { first = lo; best = { place: q.id }; } }
      return best;
    }
    const pick = q => { ask(); if (q.who) onPick(q.who.id, q.who.key); else { const p = PLACE[q.place]; if (p?.office) onOffice(p.office); else if (p) onPlace(p.id); } };
    const middle = () => { let x = 0, y = 0; for (const f of fingers.values()) { x += f.x; y += f.y; } return [x / fingers.size, y / fingers.size]; };
    function down(e) {
      if (!ready || !view.now || (e.button && e.button !== 2)) return; const mouse = e.pointerType === 'mouse'; fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, t: e.timeStamp, moved: false, mouse, turn: mouse && (e.button === 2 || e.shiftKey) }); push.x = push.z = push.yaw = 0; ignore = false; if (e.target === canvas) try { canvas.setPointerCapture?.(e.pointerId); } catch (e) {}
      if (fingers.size === 2) { const [a, b] = fingers.values(); a.moved = b.moved = a.pair = b.pair = true; pinch = { d: hypot(a.x - b.x, a.y - b.y) || 1, g: atan2(b.y - a.y, b.x - a.x), zoom: me.zoom, at: middle() }; } ask();
    }
    function move(e) {
      const f = fingers.get(e.pointerId); if (!f) { if (e.pointerType === 'mouse' && e.target === canvas && ready && view.now) canvas.style.cursor = pickAt(e.clientX, e.clientY) ? 'pointer' : 'grab'; return; }
      const dx = e.clientX - f.x, dy = e.clientY - f.y, ms = max(4, e.timeStamp - f.t); if (!f.moved && hypot(e.clientX - f.x0, e.clientY - f.y0) < 7) return; f.moved = ignore = true; f.x = e.clientX; f.y = e.clientY; f.t = e.timeStamp;
      if (fingers.size >= 2 && pinch) {
        const [a, b] = fingers.values(), m = middle(), g = atan2(b.y - a.y, b.x - a.x), d = hypot(a.x - b.x, a.y - b.y) || 1; zoomTo(me.zoom * d / pinch.d, ...m); me.yaw = clamp(me.yaw + turned(g - pinch.g) * 1.0 - (m[0] - pinch.at[0]) * .0035, -FAR.yaw - .15, FAR.yaw + .15); me.tilt = clamp(me.tilt + (m[1] - pinch.at[1]) * .0045, -.5, .42); pinch.d = d; pinch.g = g; pinch.at = m;
      } else if (f.turn) { me.yaw = clamp(me.yaw - dx * .006, -FAR.yaw - .15, FAR.yaw + .15); me.tilt = clamp(me.tilt + dy * .0045, -.5, .42); push.yaw = mix(push.yaw, -dx * .006 / ms * 1000, .5); }
      else {
        const [x, z] = ground(dx, dy), [lx, lz] = LIMIT(), soft = (v, d, l) => abs(v) > l && v * d > 0 ? d * max(.12, 1 - (abs(v) - l) / 3) * .6 : d; me.x -= soft(-me.x, x, lx); me.z -= soft(-me.z, z, lz); const k = min(1, ms / 40); push.x = mix(push.x, -x / ms * 1000, k); push.z = mix(push.z, -z / ms * 1000, k);
      }
      ask();
    }
    function up(e) {
      const f = fingers.get(e.pointerId); if (!f) return; fingers.delete(e.pointerId); if (fingers.size < 2) pinch = null; ask(); if (e.type === 'pointercancel') { push.x = push.z = push.yaw = 0; return; }
      if (e.timeStamp - f.t > 90) push.x = push.z = push.yaw = 0; const top = hypot(push.x, push.z); if (top > 26) { push.x *= 26 / top; push.z *= 26 / top; }
      const dx = e.clientX - f.x0, dy = e.clientY - f.y0; if (f.moved) { if (!f.mouse && !f.pair && me.zoom < 1.15 && !focused && !visited && abs(dx) > 48 && abs(dx) > 1.7 * abs(dy) && e.timeStamp - f.t0 < 420) { me.x = me.z = push.x = push.z = 0; onFlick(dx < 0 ? 1 : -1); } return; }
      if (e.target !== canvas || e.button === 2 || fingers.size || e.timeStamp - f.t0 > 700) return;      // a tap on a name arrives as a click
      const q = pickAt(e.clientX, e.clientY); if (q) { tapped.t = -1e9; setTimeout(() => { if (!dead) pick(q); }, 60); return; }      // the click that follows must not land on what opens now
      if (e.timeStamp - tapped.t < 340 && hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 40) { tapped.t = -1e9; if (me.zoom > 1.3) home(); else zoomTo(2.4, e.clientX, e.clientY); } else tapped = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    }
    function wheel(e) { if (!ready || !view.now || (abs(e.deltaX) > abs(e.deltaY) && !e.ctrlKey)) return; e.preventDefault(); zoomTo(clamp(me.zoom * exp(-clamp(e.deltaY * (e.deltaMode === 1 ? 16 : 1), -160, 160) * (e.ctrlKey ? .010 : .0018)), 1, FAR.zoom), e.clientX, e.clientY); ask(); }
    const click = e => { const b = e.target.closest?.('.rlabel,.olabel'); if (!b || (ignore && e.detail)) { ignore = false; return; } for (const l of tags.values()) if (l.el === b) return pick({ who: folk.actors.find(a => a.key === l.key) }); for (const l of boards.values()) if (l.el === b) return pick({ place: l.id }); };
    const off = [], hear = (el, what, f, more) => { el.addEventListener(what, f, more); off.push(() => el.removeEventListener(what, f, more)); };
    for (const el of [canvas, labels]) { hear(el, 'pointerdown', down); hear(el, 'pointermove', move); hear(el, 'pointerup', up); hear(el, 'pointercancel', up); hear(el, 'wheel', wheel, { passive: false }); hear(el, 'contextmenu', e => e.preventDefault()); }
    hear(labels, 'click', click); canvas.style.touchAction = 'none';
    // Phones take the graphics away from a page now and then. Three.js puts its own things back; the shadow has to be drawn again.
    hear(canvas, 'webglcontextlost', e => { e.preventDefault(); lost = true; }); hear(canvas, 'webglcontextrestored', () => { lost = false; last = 0; sun.shadow.map?.dispose(); sun.shadow.map = null; R.shadowMap.needsUpdate = true; ask(); });
    document.fonts?.ready.then(() => { if (dead) return; stale = true; if (ready) { mats.sign.map?.dispose(); mats.sign.map = signboards(things.signs); mats.sign.needsUpdate = true; } ask(); });      // the signs are painted with the page's own letters

    /* ---------- every picture ---------- */
    let raf = 0, last = 0, now = 0, frames = 0, busy = 0, slow = 0, count = { fps: 0, at: 0, n: 0 }, drawn = {}, made = { ms: 0, longest: 0 };
    // While it is not shown it still gets built and draws one picture nobody sees, so that the first swipe to it finds everything ready.
    const ask = () => { if (!raf && (on || !frames) && !dead && !lost) raf = requestAnimationFrame(tick); };
    function size() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return false; if (w === W && h === H) return true; W = w; H = h; zoom = H / 2 / tan(LENS / 2); cam.aspect = W / H; stale = true; sharpen(dpr || min(root.devicePixelRatio || 1, 2)); return true; }
    function sharpen(d) { sharp = d; R.setPixelRatio(d); R.setSize(W, H, false); U.uDot.value = zoom * d; slow = 0; }
    function settle(jump) {      // the map that suits the shape of the page
      if (!size()) return; const [w, h] = room(), tall = town && (focused || visited) ? town.tall : suits(w, h);
      if (!town || town.tall !== tall) { town = plan(tall); folk = life(town, cast, 7); raise(town); if (still) folk.settle(); else folk.step(26); paint(); jump = true; } aim(jump);
    }
    steps = [models, () => settle(true), () => { look(0); pose(0); R.compile(scene, cam); }];
    function tick(ms) {
      raf = 0; if ((!on && frames) || dead || lost || !cast.length) return;
      if (!ready) { const t = clock(); if (!town && !size()) return; steps.shift()(); const d = clock() - t; made.ms += d; made.longest = max(made.longest, d); ready = !steps.length; return ask(); }
      if (!size()) return; const gap = last ? (ms - last) / 1000 : 1 / 60, dt = min(gap, .1), t0 = clock(); last = ms;
      try { draw(dt); } catch (e) { dead = true; return console.warn('The AI City stopped.', e); }      // once is enough
      busy = busy ? mix(busy, clock() - t0, .08) : clock() - t0; count.n++; if (ms - count.at > 1000) { count.fps = round(count.n * 1000 / (ms - count.at)); count.at = ms; count.n = 0; }
      if (still || !on) return;
      // Too slow for a while: draw a little less sharp. Nobody notices that; everybody notices stutter.
      if (!dpr && gap < .3) { slow = ease(slow, gap > .0215 ? 1 : 0, 1.2, gap); if (slow > .8 && sharp > 1 && frames > 40) sharpen(max(1, sharp * .84)); } ask();
    }
    const BUSY = new Float32Array(8);
    function draw(dt) {
      if (!still) { now += dt; folk.step(dt); } U.uTime.value = still ? 2 : now; BUSY.fill(0); for (const a of folk.actors) if (a.doing === 'work' && a.errand) { const k = things.ids.indexOf(a.place); if (k >= 0) BUSY[k] = 1; } for (let k = 0; k < 8; k++) U.uBusy.value[k] = still ? BUSY[k] : ease(U.uBusy.value[k], BUSY[k], 2.5, dt);
      pose(now); look(dt); R.info.reset(); R.render(scene, cam); drawn = { calls: R.info.render.calls, triangles: R.info.render.triangles }; frames++; names(dt);
    }

    return {
      set,
      // Somebody ('claude', or 'claude+1' for the second of them), a house ('office:claude', 'place:code-lab'), or null for the whole town.
      focus(id) {
        const h = /^(office|place):(.+)$/.exec(id || ''), who = !h && id ? folk ? (folk.actors.find(a => a.key === id) || folk.actors.find(a => a.id === id))?.key || null : id : null, at = h ? (h[1] === 'office' ? h[2] + '-hq' : h[2]) : null; if (who === focused && at === visited) return;
        focused = who; visited = at; home(); if (ready) { if (!who && !at) settle(); else aim(); } ask();
      },
      // Which one of them is it? The one in focus, or the first.
      where(id) { const a = folk && (folk.actors.find(a => a.key === focused && a.id === id) || folk.actors.find(a => a.id === id)); return a ? where(a, nameOf) : ''; },
      talk(id, l = 0) { talker = folk && id ? folk.actors.find(a => a.key === focused && a.id === id) || folk.actors.find(a => a.id === id) || null : null; level = clamp(+l || 0, 0, 1); for (const [key, t] of tags) t.el.toggleAttribute('data-talks', talker?.key === key); ask(); },
      inset(i) { const next = { ...inset, ...i }; if (['top', 'right', 'bottom', 'left'].every(k => next[k] === inset[k])) return; inset = next; if (ready) settle(!frames); ask(); },
      zoom(by) { if (!ready) return; const a = free(), b = canvas.getBoundingClientRect(); zoomTo(clamp(me.zoom * by, 1, FAR.zoom), b.left + (a.left + a.right) / 2, b.top + (a.top + a.bottom) / 2); ask(); },
      turn(by = PI / 6) { me.yaw = me.yaw + by > FAR.yaw + .01 ? -FAR.yaw : me.yaw + by; push.yaw = 0; ask(); },
      home, run(yes) { on = !!yes; last = 0; fingers.clear(); pinch = null; if (on || !frames) ask(); else { cancelAnimationFrame(raf); raf = 0; } }, resize() { if (size() && ready) settle(); ask(); },
      stats: () => ({ fps: still ? 0 : count.fps, dpr: sharp, ...drawn, frames, ms: +busy.toFixed(2), build: round(made.ms), longest: round(made.longest), robots: new Set(cast.map(c => c.id)).size, walkers: cast.length, offices: places.filter(p => p.office).length, places: places.length, plan: town ? town.tall ? 'tall' : 'wide' : '' }),
      view: () => ({ ...me, moved: moved() }), actors: () => (folk?.actors || []).map(a => ({ key: a.key, id: a.id, x: a.x + a.ox, z: a.z + a.oz, doing: a.doing, place: a.place, inside: a.inside, where: where(a, nameOf), thought: thought(a), at: a.sx === undefined ? null : (P.set(a.sx, .75, a.sz).project(cam), [(P.x + 1) * W / 2, (1 - P.y) * H / 2]) })),
      dispose() { if (dead) return; dead = true; cancelAnimationFrame(raf); off.forEach(f => f()); for (const l of [...tags.values(), ...boards.values()]) l.el.remove(); for (const m of Object.values(it)) m.geometry.dispose(); for (const m of Object.values(mats)) { m.map?.dispose(); m.dispose(); } sun.shadow.map?.dispose(); R.dispose(); canvas.style.cursor = ''; },
    };
  }
  function mount(canvas, opts) { try { return start(canvas, opts); } catch (e) { console.warn('The AI City can\u2019t be shown on this device:', e.message); return null; } }

  const City = { mount, plan, walkable, route, life, thought, where, frame, outline, suits, untangle, MARKS, COMPANY, VIEW, PLAZA, ROAD, BLOCK };
  if (typeof module === 'object' && module.exports) module.exports = City; else root.City = City;
})(globalThis);
