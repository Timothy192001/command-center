// The AI City: a city on an island in space, where Timothy's AIs walk from their headquarters to the places where
// the work is done. Who walks where and what they carry on their minds comes from crew.js, and that comes from the board.
// Nothing is made up: whoever has nothing to do strolls, sits on a bench or has a chat, and says so.
// First comes the town itself as plain sums (streets, ways, walkers, traffic, labels), so tests/ can run it in Node. Then the
// picture: one 3D scene on one canvas. What there is only once is one mesh, what there is many times (trees, lamps, houses,
// cars) is one shape drawn in many places, and nothing that stands still throws its shadow more than once. The names are real buttons on top, for fingers, keyboards and screen readers.
(root => {
  const { PI, sin, cos, abs, min, max, floor, round, sqrt, exp, hypot, atan2, tan } = Math;
  const clamp = (v, a, b) => min(b, max(a, v)), mix = (a, b, t) => a + (b - a) * t;
  const ease = (now, goal, rate, dt) => goal + (now - goal) * exp(-rate * dt);
  const turned = a => a - 2 * PI * round(a / (2 * PI));
  const chance = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const seedOf = text => { let h = 7; for (const c of String(text)) h = (h * 31 + c.codePointAt(0)) % 99991; return h; };

  /* ---------- the map ----------
     24 blocks, four by six on a tall screen and six by four on a wide one. In the middle a plaza, with a quarter of the
     park in each of the four blocks around it; then the headquarters and the places where the work is done; then the rest of
     the city, and a canal through it with a bridge for every street. x goes to the right, z towards whoever is watching. One
     unit is a little less than an AI is tall. */
  const BLOCK = 5.6, ROAD = 2.3, WALK = .8, WATER = 3.2, PLAZA = 4.0, EDGE = .55, RING = 2.75, LANES = [.31, .85];
  const HQ = { w: 3.7, d: 2.6 }, SHOP = { w: 3.7, d: 2.5 };      // how much ground a building takes
  const TALL = { 'claude-hq': 6.3, 'chatgpt-hq': 6.9, 'grok-hq': 6.6, 'code-lab': 3.0, 'game-studio': 2.7, 'content-studio': 2.7, 'real-estate-hub': 2.5 };
  // Besides the places of crew.js: amphi, park, garden and grove (the park), tower, shops, homes, green and harbor (the rest of the city).
  const MAPS = {
    tall: [['tower', 'code-lab', 'grok-hq', 'tower'], ['tower', 'claude-hq', 'chatgpt-hq', 'tower'], ['homes', 'amphi', 'park', 'shops'], ['green', 'garden', 'grove', 'tower'], ['shops', 'game-studio', 'content-studio', 'homes'], ['homes', 'real-estate-hub', 'shops', 'harbor']],
    wide: [['tower', 'tower', 'tower', 'shops', 'tower', 'tower'], ['grok-hq', 'claude-hq', 'amphi', 'park', 'chatgpt-hq', 'code-lab'], ['real-estate-hub', 'game-studio', 'garden', 'grove', 'content-studio', 'shops'], ['homes', 'shops', 'homes', 'green', 'homes', 'harbor']],
  };

  function plan(tall = true) {
    const map = MAPS[tall ? 'tall' : 'wide'], rows = map.length, cols = map[0].length, wet = rows - 2;      // wet: the row the canal follows
    // Where the blocks are. The plaza is in the very middle, so the canal makes one half a little longer than the other.
    const line = (n, gap) => { const at = [0]; for (let k = 1; k < n; k++) at.push(at[k - 1] + BLOCK + gap(k - 1)); const middle = (at[n / 2 - 1] + at[n / 2]) / 2; return at.map(v => v - middle); };
    const xs = line(cols, () => ROAD), zs = line(rows, k => k === wet ? WATER : ROAD), between = (list, k) => (list[k] + list[k + 1]) / 2;
    const nodes = [], links = [], known = new Map(), half = BLOCK / 2 - WALK / 2;
    const node = (x, z, kind = 'walk') => { const key = round(x * 100) + ' ' + round(z * 100); if (!known.has(key)) { known.set(key, nodes.length); nodes.push({ x, z, kind, ways: [] }); } return known.get(key); };
    const link = (a, b, kind = 'walk') => { if (a === b || nodes[a].ways.some(w => w.to === b)) return; const long = hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z); links.push({ a, b, kind }); nodes[a].ways.push({ to: b, long, kind }); nodes[b].ways.push({ to: a, long, kind }); };
    // The plaza: a round way past the fountain.
    const ring = Array.from({ length: 16 }, (_, i) => node(cos((i + .5) / 16 * 2 * PI) * RING, sin((i + .5) / 16 * 2 * PI) * RING, 'plaza')); ring.forEach((n, i) => link(n, ring[(i + 1) % 16], 'plaza'));
    const toRing = n => { let best = ring[0]; for (const r of ring) if (hypot(nodes[r].x - nodes[n].x, nodes[r].z - nodes[n].z) < hypot(nodes[best].x - nodes[n].x, nodes[best].z - nodes[n].z)) best = r; link(n, best, 'plaza'); };

    const blocks = [], places = {}, corners = {};
    map.forEach((line, j) => line.forEach((id, i) => {
      const x = xs[i], z = zs[j], byPlaza = abs(x) < BLOCK && abs(z) < BLOCK, up = Math.sign(z), out = Math.sign(x);
      const b = { id, x, z, i, j, byPlaza, up, out }; blocks.push(b);
      // Its pavement, once around. A corner that lies in the plaza is cut off there.
      const at = (sx, sz) => [x + sx * half, z + sz * half], cut = (sx, sz) => byPlaza && sx === -out && sz === -up, enter = PLAZA - .18, names = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      const ends = names.map(([sx, sz]) => {
        const [px, pz] = at(sx, sz); if (!cut(sx, sz)) { const n = node(px, pz); corners[`${i} ${j} ${sx} ${sz}`] = n; return { along: n, across: n }; }
        const along = node(out * sqrt(enter * enter - pz * pz), pz, 'gate'), across = node(px, up * sqrt(enter * enter - px * px), 'gate'); toRing(along); toRing(across); return { along, across };      // along: on the side that runs from left to right
      });
      const front = node(x, z + half); link(ends[0].along, ends[1].along); link(ends[1].across, ends[2].across); link(ends[3].along, front); link(front, ends[2].along); link(ends[3].across, ends[0].across);
      if (byPlaza) {      // a quarter of the park: a trail in from the plaza, and benches along it. Measured from the middle of the plaza.
        const spot = (u, v, kind = 'park') => node(out * u, up * v, kind), trail = [spot(3.05, 3.05), ...TRAILS[id].map(([u, v]) => spot(u, v))]; toRing(trail[0]); trail.forEach((n, k) => k && link(trail[k - 1], n, 'path'));
        if (id !== 'amphi') link(trail.at(-1), corners[`${i} ${j} ${out} ${up}`], 'path');
        b.trail = trail; b.seats = SEATS[id].map(([u, v, yaw, k]) => { const n = spot(u, v, 'seat'); link(trail[k], n, 'path'); return { node: n, yaw, bench: id !== 'amphi' }; });
      } else if (TALL[id]) {
        const { w, d } = /-hq$/.test(id) ? HQ : SHOP, cz = z - .5, door = { x, z: cz + d / 2 }, step = node(x, door.z + .16, 'door'); link(front, step, 'path');
        places[id] = { id, x, z: cz, w, d, h: TALL[id], door, step, block: blocks.length - 1 };
      }
    }));
    // The streets. The two that end at the plaza are for walking only, and one is the canal.
    const X = xs[cols - 1] + BLOCK / 2 + EDGE, top = zs[0] - BLOCK / 2 - EDGE, low = zs[rows - 1] + BLOCK / 2 + EDGE, streets = [];
    for (let j = 0; j < rows - 1; j++) { const z = between(zs, j); streets.push({ way: 'x', at: z, from: -X, to: X, cars: abs(z) > .01 && j !== wet, water: j === wet, gap: j === wet ? WATER : ROAD }); }
    for (let i = 0; i < cols - 1; i++) { const x = between(xs, i); streets.push({ way: 'z', at: x, from: top, to: low, cars: abs(x) > .01, water: false, gap: ROAD }); }
    const canal = streets.find(s => s.water), bridges = streets.filter(s => s.way === 'z').map(s => ({ x: s.at, z: canal.at, w: ROAD + WALK * 2, d: WATER, cars: s.cars }));
    // The crossings: four at every junction, and the plaza where the middle one would be. Over the canal they are bridges.
    const crossings = [], junctions = [];
    for (let i = 0; i < cols - 1; i++) for (let j = 0; j < rows - 1; j++) {
      const x = between(xs, i), z = between(zs, j); if (abs(x) < .01 && abs(z) < .01) continue; junctions.push({ x, z, lights: abs(x) > .01 && abs(z) > .01 && j !== wet, wet: j === wet, shift: ((i * 5 + j * 3) % 4) * 3.2 });
      const c = (di, dj) => corners[`${i + di} ${j + dj} ${di ? -1 : 1} ${dj ? -1 : 1}`];
      for (const [a, b, way] of [[c(0, 0), c(1, 0), 'x'], [c(0, 1), c(1, 1), 'x'], [c(0, 0), c(0, 1), 'z'], [c(1, 0), c(1, 1), 'z']]) { link(a, b, 'cross'); const wet_ = j === wet && way === 'z'; crossings.push({ x: (nodes[a].x + nodes[b].x) / 2, z: (nodes[a].z + nodes[b].z) / 2, way, a, b, gap: wet_ ? WATER : ROAD, bridge: wet_, cars: wet_ ? false : way === 'x' ? abs(x) > .01 : abs(z) > .01 }); }
    }
    // Room for a chat, for whoever waits for Timothy, and the benches.
    const pairs = [], waits = [], seats = [];
    for (let q = 0; q < 4; q++) {
      const g = PI / 4 + q * PI / 2;
      pairs.push([-.27, .27].map(d => { const n = node(cos(g + d) * 1.95, sin(g + d) * 1.95, 'spot'); toRing(n); return n; }));
      for (const d of [-.075, .075]) { const n = node(cos(g + PI / 8 + d) * 3.4, sin(g + PI / 8 + d) * 3.4, 'seat'); toRing(n); seats.push({ node: n, yaw: atan2(-cos(g + PI / 8), -sin(g + PI / 8)) }); }
    }
    for (const d of [0, -.27, .27]) { const n = node(sin(d) * 2.05, cos(d) * 2.05, 'spot'); toRing(n); waits.push(n); }
    for (const b of blocks) if (b.seats) seats.push(...b.seats);
    return { tall, cols, rows, blocks, places, nodes, links, crossings, junctions, pairs, waits, seats, streets, canal, bridges, x: X, z: (low - top) / 2, cz: (low + top) / 2, top, low };
  }
  // The park. u goes from the plaza to the side, v up or down from it, for each quarter in its own direction. A seat: u, v, which way it looks, and where on the trail it belongs.
  const TRAILS = { amphi: [[4.2, 3.15], [5.4, 3.3]], park: [[4.3, 3.25], [5.45, 3.7], [5.75, 5.3]], garden: [[3.7, 4.4], [4.75, 4.75], [5.6, 5.5]], grove: [[4.6, 3.5], [4.35, 4.7], [5.4, 5.5]] };
  const SEATS = {
    amphi: [[3.45, 4.15, PI - .5, 1], [4.0, 3.92, PI - .15, 1], [4.6, 3.92, PI + .15, 1], [5.15, 4.15, PI + .5, 2]], park: [[4.0, 3.75, PI, 1], [5.95, 4.4, -PI / 2, 2]],
    garden: [[4.75, 3.75, 0, 2], [3.75, 5.35, .5, 2]], grove: [[5.5, 4.2, -PI / 2, 1], [3.45, 4.75, PI / 2, 2]],
  };

  // Can somebody stand here without standing in the road, in the canal, in a wall or in the fountain? room: how much of them may stick out.
  function walkable(p, x, z, room = .05) {
    if (hypot(x, z) < PLAZA + room) return hypot(x, z) > 1.2;
    for (const b of Object.values(p.places)) if (abs(x - b.x) < b.w / 2 - room && abs(z - b.z) < b.d / 2 - room) return false;
    for (const b of p.blocks) if (abs(x - b.x) < BLOCK / 2 + room && abs(z - b.z) < BLOCK / 2 + room) return true;
    return p.crossings.some(c => c.way === 'x' ? abs(z - c.z) < .4 + room && abs(x - c.x) < c.gap / 2 + room : abs(x - c.x) < .4 + room && abs(z - c.z) < c.gap / 2 + room);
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
  const PACE = 1.3, CAR = 2.5, GREEN = 5.5, CLEAR = 2;
  // The traffic lights: first one street goes, then nobody, then the other one. 'go', 'slow' (about to change) or 'stop'.
  const signal = (j, way, now) => { const t = ((now + j.shift + (way === 'z' ? 0 : GREEN + CLEAR)) % (2 * (GREEN + CLEAR))); return t < GREEN - .8 ? 'go' : t < GREEN ? 'slow' : 'stop'; };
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
      go(a, n, () => { stop(a, 'stand', 9, atan2(N[o].x - N[n].x, N[o].z - N[n].z)); const m = actors.find(m => m !== a && m.to === o && !m.way.length && (m.doing === 'stand' || m.doing === 'chat')); if (m) { const t = between(8, 14); a.mate = m; m.mate = a; stop(a, 'chat', t, a.aim); stop(m, 'chat', t + between(.1, .35), m.aim); } });
    }
    function rest(a) { const s = p.seats.filter(s => free(s.node)); if (!s.length) return stroll(a); const at = pickOf(s); go(a, at.node, () => stop(a, 'sit', between(9, 18), at.yaw)); }
    function stroll(a) { const at = pavement.filter(free), n = pickOf(at), o = pickOf(at), near = hypot(N[n].x, N[n].z) < hypot(N[o].x, N[o].z) ? n : o; go(a, near, () => stop(a, 'stand', between(.4, 2.4))); }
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

    // Traffic keeps to its lane, fades in at one end of the island and out at the other, stops at red lights and behind each
    // other, and always for whoever crosses. Every sixth one is a shuttle.
    p.streets.filter(s => s.cars).forEach(s => { for (const dir of [-1, 1]) for (const side of LANES) { const n = s.to - s.from > 38 && side === LANES[0] ? 2 : 1, start = rnd(); for (let k = 0; k < n; k++) cars.push({ street: s, dir, side, kind: cars.length % 6 === 3 ? 'shuttle' : 'car', at: mix(s.from, s.to, (start + k / n) % 1), v: 0, fast: CAR * between(.85, 1.1), rest: 0, tone: cars.length, x: 0, z: 0, yaw: 0, size: 1 }); } });
    const lights = s => p.junctions.filter(j => j.lights && abs((s.way === 'x' ? j.z : j.x) - s.at) < .01), signals = new Map(p.streets.map(s => [s, lights(s)])), STOP = ROAD / 2 + WALK + 1;      // where a car waits, from the middle of the junction
    const lane = c => c.street.way === 'x' ? c.street.at + c.dir * c.side : c.street.at - c.dir * c.side;
    const ahead = (c, x, z) => { const along = c.street.way === 'x' ? x : z, off = (c.street.way === 'x' ? z : x) - c.street.at; return abs(off) < ROAD / 2 + .5 ? (along - c.at) * c.dir : 99; };
    const follow = c => { let d = 99; for (const o of cars) if (o !== c && o.street === c.street && o.dir === c.dir && o.side === c.side && o.rest <= 0) { const e = (o.at - c.at) * c.dir; if (e > 0 && e < d) d = e; } return d; };
    function drive(c, dt) {
      if (c.rest > 0) { c.rest -= dt; c.size = 0; if (c.rest <= 0) { c.at = c.dir > 0 ? c.street.from : c.street.to; c.v = c.fast; if (follow(c) < 1.9) c.rest = .6; } }
      else {
        let goal = c.fast; const halt = d => { goal = min(goal, max(0, d * 1.8)); };
        for (const a of actors) { if (a.kind !== 'cross' || a.across === c.street.way) continue; const d = ahead(c, a.x, a.z); if (d > .2 && d < 3) halt(d - 1.3); }      // from the middle of the crossing, so that there is room for both directions
        for (const j of signals.get(c.street)) { const d = ((c.street.way === 'x' ? j.x : j.z) - c.at) * c.dir - STOP; if (d > -.25 && d < 3 && signal(j, c.street.way, now) !== 'go') halt(d); }
        const d = follow(c); if (d < 4) halt(d - 1.5);
        c.v = goal < c.v ? max(goal, c.v - 9 * dt) : ease(c.v, goal, 1.8, dt); if (goal === 0 && c.v < .02) c.v = 0; c.at += c.v * c.dir * dt;
        const left = c.dir > 0 ? c.street.to - c.at : c.at - c.street.from, been = c.dir > 0 ? c.at - c.street.from : c.street.to - c.at; c.size = clamp(min(left, been) / .9, 0, 1); if (left <= 0) c.rest = between(1, 5);
      }
      if (c.street.way === 'x') { c.x = c.at; c.z = lane(c); c.yaw = c.dir > 0 ? PI / 2 : -PI / 2; } else { c.z = c.at; c.x = lane(c); c.yaw = c.dir > 0 ? 0 : PI; }
    }
    for (const c of cars) drive(c, 0);
    // Look before you cross. A car that stands there already sees whoever steps out in front of it, and stays.
    const clearRoad = (a, b) => { const way = abs(a.x - b.x) > abs(a.z - b.z) ? 'z' : 'x', x = (a.x + b.x) / 2, z = (a.z + b.z) / 2; return !cars.some(c => { if (c.rest > 0 || c.v < .05 || c.street.way !== way || abs((way === 'x' ? z : x) - c.street.at) > .1) return false; const d = ahead(c, x, z); return d > -1.2 && d < 1.5 + c.v * .5; }); };

    function move(a, dt) {
      const home = a.doing === 'work'; a.inside = a.doing === 'work' ? min(1, a.inside + dt * 1.7) : max(0, a.inside - dt * 1.9); a.kind = '';
      let goal = 0, ox = 0, oz = 0;
      if (a.way.length && a.inside < .05) {
        const from = N[a.node], to = N[a.way[0]], long = hypot(to.x - from.x, to.z - from.z) || 1e-6, ux = (to.x - from.x) / long, uz = (to.z - from.z) / long, link = from.ways.find(w => w.to === a.way[0]), done = (a.x - from.x) * ux + (a.z - from.z) * uz;
        a.kind = link?.kind || 'walk'; a.across = abs(ux) > abs(uz) ? 'x' : 'z'; goal = a.pace; a.aim = atan2(ux, uz);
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
    return { actors, cars, step, set, settle, signal: (j, way) => signal(j, way, now), get now() { return now; } };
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
  // What is in view to begin with: the plaza, the headquarters and the places where the work is done. The rest of the city goes on
  // beyond the edges. whole: everything there is.
  const outline = p => Object.values(p.places).flatMap(b => [...[-1, 1].flatMap(s => [-1, 1].map(t => [b.x + s * BLOCK / 2, 0, p.blocks[b.block].z + t * BLOCK / 2])), ...[-1, 1].map(s => [b.x + s * b.w / 3, b.h + 1.1, b.z])]);
  const whole = p => [-1, 1].flatMap(s => [[s * p.x, 0, p.top], [s * p.x, 0, p.low], [s * p.x, 5, p.top]]);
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
    const GRASS = ['#5fb35a', '#57a854'], STONE = '#b7b5b0', KERB = '#96948c', TAR = '#343b4a', half = p.canal.gap / 2, cut = p.canal.at;
    // What there is many times: where each of them stands, how it is turned, how large it is and its colour. raise() draws every kind in one go.
    const many = Object.fromEntries(['trunk', 'leaf', 'pine', 'bush', 'lamp', 'bulb', 'bench', 'tower', 'stack', 'home', 'roof', 'rail', 'pole'].map(k => [k, []])), add = (kind, x, y, z, ry = 0, s = 1, color = '#ffffff') => many[kind].push({ x, y, z, ry, s: Array.isArray(s) ? s : [s, s, s], color });
    const both = (at, f) => put(h, at, () => put(g, at, () => f())), pick = list => list[floor(rnd() * list.length)], holos = [], pools = [], pads = [], w = heap();
    // The island: two halves with the canal between them, on one bed of earth.
    for (const [a, b] of [[p.top, cut - half], [cut + half, p.low]]) box(h, 0, -.5, (a + b) / 2, p.x * 2, .5, b - a, '#8d8677', { top: TAR, foot: .7 });
    box(h, 0, -1.05, p.cz, p.x * 2 - .5, .55, p.z * 2 - .5, '#5e412d', { foot: .6 }); box(h, 0, -1.7, p.cz, p.x * 2 - 2.4, .65, p.z * 2 - 2.4, '#48322a', { foot: .5 });
    for (let i = 0; i < 44; i++) { const a = rnd() * 2 * PI; ball(h, clamp(cos(a) * 99, -p.x + 1.4, p.x - 1.4) * (.7 + .3 * rnd()), -2.5 - rnd() * .5, p.cz + clamp(sin(a) * 99, -p.z + 1.4, p.z - 1.4) * (.7 + .3 * rnd()), .7 + rnd() * .75, '#4a352b', { rough: .3, seed: i }); }
    // The water, and where it runs over the edge of the island.
    flat(w, 0, -.32, cut, p.x * 2, half * 2, '#ffffff'); for (const s of [-1, 1]) both([s * (p.x + .02), 0, cut, s * PI / 2], () => pane(w, 0, -3.6, 0, half * 2, 3.28, '#c8f0ff'));
    const LEAF = ['#69bf5c', '#4fa862', '#f0a3b8', '#8ccf62', '#3f9a6b'];
    // The streets: a line in the middle, dashes between the lanes. The two that lead to the plaza are paved, with trees.
    for (const s of p.streets) {
      if (s.water) continue; const X = s.way === 'x', put_ = (a, o, long, wide, y, hex) => flat(h, X ? a : s.at + o, y, X ? s.at + o : a, X ? long : wide, X ? wide : long, hex), free = a => { const x = X ? a : s.at, z = X ? s.at : a; return hypot(x, z) > PLAZA + (s.cars ? .3 : -.6) && abs(X ? 99 : z - cut) > half + .1 && !p.streets.some(o => o.way !== s.way && !o.water && abs(a - o.at) < ROAD / 2 + (s.cars ? WALK : 0)); };
      if (!s.cars) { for (let a = s.from + .35; a < s.to - .3; a += .7) if (free(a)) { put_(a, 0, .7, ROAD, .01, round((a - s.from) / .7) % 2 ? '#a9a08c' : '#b3aa95'); if (round((a - s.from) / .7) % 3 === 0 && hypot(X ? a : s.at, X ? s.at : a) > PLAZA + .8 && free(a - .5) && free(a + .5)) { const x = X ? a : s.at, z = X ? s.at : a; tower(h, x, .01, z, .34, .38, .2, '#a5654a', { n: 8, top: '#4d7a3f' }); tree(x, z, .62, 2 + round(a) % 2, .12); } } continue; }
      for (let a = s.from + .4; a < s.to - .3; a += .8) if (free(a)) { put_(a, 0, .8, .035, .012, '#e8c25a'); if (round((a - s.from) / .8) % 2) for (const o of [-1, 1]) put_(a, o * (LANES[0] + LANES[1]) / 2, .42, .035, .012, '#c9cede'); }
    }
    for (const c of p.crossings) { if (c.bridge || !c.cars) continue; for (let i = -3; i <= 3; i++) { const o = i * .32; if (c.way === 'x') flat(h, c.x + o, .014, c.z, .18, .74, '#f2efe6'); else flat(h, c.x, .014, c.z + o, .74, .18, '#f2efe6'); } }
    // The bridges: a deck with a way for walking on both sides, and arches of light over it.
    for (const b of p.bridges) {
      box(h, b.x, -.14, b.z, b.w, .14, b.d + .1, '#b9b4a7', { top: b.cars ? TAR : '#b3aa95' }); for (const s of [-1, 1]) { box(h, b.x + s * (b.w / 2 - .4), 0, b.z, .8, .05, b.d, KERB, { top: STONE }); box(h, b.x + s * b.w / 2, 0, b.z, .07, .34, b.d, '#8f95a8', { top: '#e8ebf4' }); box(g, b.x + s * (b.w / 2 + .03), -.1, b.z, .03, .05, b.d, b.cars ? '#38d8ff' : '#ff8ac8');
        for (let k = 0; k < 10; k++) { const t = (k + .5) / 10, a = t * PI, y = sin(a) * 1.15 + .3, y1 = sin(a - PI / 20) * 1.15 + .3, y2 = sin(a + PI / 20) * 1.15 + .3; put(g, [b.x + s * b.w / 2, y, b.z + (t - .5) * b.d, 0, -atan2(y2 - y1, b.d / 10)], g => box(g, 0, -.03, 0, .06, .06, hypot(b.d / 10, y2 - y1) * 1.04, b.cars ? '#5fdcff' : '#ff9ad0')); if (k % 2) box(h, b.x + s * b.w / 2, .3, b.z + (t - .5) * b.d, .025, y - .3, .025, '#c9cede'); } }
      if (b.cars) for (let a = -1.3; a <= 1.3; a += .65) flat(h, b.x, .012, b.z + a, .035, .5, '#e8c25a');
    }
    // hue: its own colour, or one of these. y: on a terrace, it stands higher.
    function tree(x, z, s = 1, kind = 0, y = .04) { const turn = (x * 7 + z * 3) % 6; add('trunk', x, y, z, turn, s); if (kind === 2) add('pine', x, y, z, turn, s, '#3f8f5b'); else add('leaf', x, y, z, turn, [s, s * (.92 + rnd() * .2), s], LEAF[kind] || LEAF[0]); }
    const lamp = (x, z) => { add('lamp', x, .05, z); add('bulb', x, .05, z, 0, 1, '#ffe6ad'); lamps.push([x, z]); };
    const bench = (x, z, yaw) => add('bench', x, .06, z, yaw), bush = (x, z, r = .24) => add('bush', x, .05, z, x * 3 + z, r, '#4d9e55');
    const flowers = (x, z, w, d, n = 9) => { box(h, x, .05, z, w, .1, d, '#8a5f43', { top: '#4d7a3f' }); for (let i = 0; i < n; i++) ball(h, x + (rnd() - .5) * (w - .12), .2, z + (rnd() - .5) * (d - .08), .05 + rnd() * .025, ['#ff7a9c', '#ffd23d', '#ffffff', '#c58bff', '#ff8f4d'][i % 5]); };
    const inPlaza = (x, z, r = PLAZA) => hypot(x, z) < r, glowAt = (x, z, r, hex) => pools.push([x, z, r, hex]);

    // The blocks: pavement around, grass inside.
    for (const b of p.blocks) {
      const i = BLOCK - WALK * 2, paved = b.id === 'tower' || b.id === 'shops' || b.id === 'harbor'; box(h, b.x, 0, b.z, BLOCK, .05, BLOCK, KERB, { top: STONE, foot: .8 }); box(h, b.x, .05, b.z, i, .015, i, GRASS[0], { top: paved ? '#aeb0b4' : GRASS[(b.i + b.j) % 2] });
      for (let k = -3; k <= 3; k++) for (const s of [-1, 1]) { flat(h, b.x + k * .8, .053, b.z + s * (BLOCK - WALK) / 2, .02, WALK * .96, KERB); flat(h, b.x + s * (BLOCK - WALK) / 2, .053, b.z + k * .8, WALK * .96, .02, KERB); }
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const x = b.x + sx * (i / 2 + .1), z = b.z + sz * (i / 2 + .1); if (!inPlaza(x, z, PLAZA + .7) && (sx === sz || b.byPlaza)) lamp(x, z); }
      // Along the canal: a railing.
      const wet = b.z < cut ? 1 : -1; if (abs(b.z - cut) < BLOCK / 2 + half + .1) for (let k = 0; k < 4; k++) add('rail', b.x + (k - 1.5) * BLOCK / 4, .05, b.z + wet * (BLOCK / 2 - .05), 0, [BLOCK / 4, 1, 1]);
    }
    for (const j of p.junctions) if (j.lights) for (const [sx, sz] of [[-1, -1], [1, 1], [1, -1], [-1, 1]]) add('pole', j.x + sx * (ROAD / 2 + .13), .05, j.z + sz * (ROAD / 2 + .13), sx === sz ? 0 : PI / 2);

    /* The rest of the city. Houses of one kind are one shape, stretched and coloured. Their windows are painted by the graphics chip (see `walls`). */
    const TONES = ['#8fa3c4', '#a9b4c9', '#7486ad', '#c4b8a8', '#6f7fa6', '#93a8b8', '#b59f97', '#5f6d94'], NEON = ['#38d8ff', '#ff5dc8', '#9a7bff', '#4dffa6', '#ffb13d'];
    const edgeOf = (x, y, z, w, d, hex) => { for (const s of [-1, 1]) { box(g, x, y, z + s * d / 2, w, .045, .045, hex); box(g, x + s * w / 2, y, z, .045, .045, d, hex); } };
    const FILL = {
      tower(b) {
        const back = b.z < 0, tall = back ? 1 : .62, plots = pick([[[-1.02, -1.0, 1.75, 1.8, 1], [1.02, -.95, 1.7, 1.9, .72], [-.95, 1.05, 1.9, 1.6, .5], [1.08, 1.08, 1.6, 1.55, .85]], [[-.98, -.7, 1.8, 2.3, .85], [1.05, -1.0, 1.65, 1.75, 1.05], [1.0, 1.02, 1.75, 1.7, .55], [-1.0, 1.3, 1.7, 1.1, .32]]]);
        const tops = []; plots.forEach(([x, z, w, d, k], i) => {
          const t = (5.2 + rnd() * 2.6) * k * tall, kind = k > .8 ? 'stack' : 'tower'; tops.push(.06 + t); const hex = pick(NEON), W = kind === 'stack' ? w * .66 : w, D = kind === 'stack' ? d * .66 : d; add(kind, b.x + x, .06, b.z + z, 0, [w, t, d], pick(TONES)); edgeOf(b.x + x, .06 + t, b.z + z, W, D, hex); if (kind === 'stack') edgeOf(b.x + x, .06 + t * .62, b.z + z, w, d, hex);
          if (i === 0) { tower(h, b.x + x, t, b.z + z, .05, .02, 1.5, '#c9cede', { n: 5 }); g.whose = 7; ball(g, b.x + x, t + 1.55, b.z + z, .09, '#ff5d73'); g.whose = -1; } else if (i === 1) for (const s of [-1, 1]) tree(b.x + x + s * w * .2, b.z + z, .4, 0, t + .1);
        });
        const [x, z, w_, d] = plots[2], hex = pick(NEON), Y = tops[2] + 1.0; holos.push({ x: b.x + x, y: Y, z: b.z + z + d * .3, w: 2.3, h: 1.31, color: hex }); for (const s of [-1, 1]) box(h, b.x + x + s * w_ * .36, tops[2], b.z + z + d * .3, .06, .4, .06, '#2b3142'); box(g, b.x + x, tops[2] + .3, b.z + z + d * .3, w_ * .8, .05, .06, hex);      // a screen of light on the roof in front
        for (const s of [-1, 1]) if (rnd() > .3) tree(b.x + s * 1.75, b.z + .05, .5, 1);
      },
      shops(b) {
        [[-1.0, -1.05], [1.0, -1.05], [-1.0, .85], [1.0, .85]].forEach(([x, z], i) => {
          const t = 1.15 + rnd() * .7 + (i < 2 ? .7 : 0), hex = pick(['#ff7a6b', '#4fb4c8', '#ffc24d', '#8d7bd6', '#6fbf7a']); add('tower', b.x + x, .06, b.z + z, 0, [1.8, t, 1.45], pick(['#f0dcc4', '#e8e4da', '#d9c1a5', '#c9d3dc'])); const X = b.x + x, Z = b.z + z + .73;
          for (let k = 0; k < 6; k++) put(h, [X - .75 + k * .3, .82, Z, 0, .55], h => box(h, 0, -.03, .22, .3, .04, .5, k % 2 ? '#fbf7ee' : hex)); pane(g, X, .16, Z + .012, 1.45, .5, '#ffe2a6'); box(g, X, 1.0, Z + .02, 1.0, .13, .04, hex); if (i > 1) { for (const s of [-.5, .5]) { tower(h, X + s, .06, Z + .55, .03, .03, .55, '#8d96ad', { n: 5 }); tower(h, X + s, .55, Z + .55, .36, .02, .2, i === 2 ? hex : '#fbf7ee', { n: 8 }); tower(h, X + s, .06, Z + .55, .16, .16, .26, '#d9d3c3', { n: 8 }); } } else { box(h, X, .06 + t, b.z + z, .5, .25, .4, '#8d96ad'); }
        });
      },
      homes(b) {
        [[-1.15, -1.1, 0], [1.1, -1.05, 1], [-1.05, .95, 1], [1.15, 1.0, 0]].forEach(([x, z, r]) => { const w = 1.3 + rnd() * .3, d = 1.25, t = .8 + floor(rnd() * 2) * .5, ry = r * PI / 2; add('home', b.x + x, .06, b.z + z, ry, [w, t, d], pick(['#fbf3e6', '#f3e3cf', '#dfeaf0', '#f6d9cf'])); add('roof', b.x + x, .06 + t, b.z + z, ry, [w, .62, d], pick(['#d8505f', '#c2703f', '#4f7fa8', '#7a5a8a'])); tree(b.x + x + .85 * (x > 0 ? .72 : -.72), b.z + z + .7, .5, pick([0, 1, 2, 3])); });
        for (let k = -1; k <= 1; k++) bush(b.x + k * .5, b.z + .0, .2); flowers(b.x, b.z + 1.8, 1.0, .24, 6); box(h, b.x, .062, b.z + .95, .34, .012, 1.8, '#d9d3c3');
      },
      green(b) {
        disc(h, b.x, .068, b.z - .1, 0, 1.25, '#d9cfa9', { n: 24 }); disc(w, b.x, .074, b.z - .1, 0, 1.08, '#ffffff', { n: 24 }); for (let i = 0; i < 11; i++) { const a = i / 11 * 2 * PI + .2; tree(b.x + cos(a) * (1.62 + (i % 2) * .15), b.z + sin(a) * (1.62 + (i % 2) * .15), .62 + rnd() * .22, i % 5); } bench(b.x - .5, b.z + 1.45, PI); bench(b.x + .5, b.z + 1.45, PI); glowAt(b.x, b.z, 2, '#58c8ff');
      },
      harbor(b) {      // a lighthouse, a yard with containers, and a crane
        tower(h, b.x + 1.15, .06, b.z + 1.0, .62, .4, 2.9, '#f3f0ea', { n: 12 }); for (const k of [.5, 1.5]) tower(h, b.x + 1.15, .06 + k, b.z + 1.0, .62 - k * .076 + .012, .62 - (k + .5) * .076 + .012, .5, '#e0505f', { n: 12 }); tower(h, b.x + 1.15, 2.96, b.z + 1.0, .56, .56, .08, '#3a4152', { n: 12 }); g.whose = 7; tower(g, b.x + 1.15, 3.04, b.z + 1.0, .27, .27, .4, '#fff1b8', { n: 10 }); g.whose = -1; tower(h, b.x + 1.15, 3.44, b.z + 1.0, .4, 0, .34, '#e0505f', { n: 12 }); glowAt(b.x + 1.15, b.z + 1, 2.4, '#ffd98a');
        for (let i = 0; i < 9; i++) box(h, b.x - 1.35 + (i % 3) * .56, .06 + floor(i / 6) * .4, b.z + .35 + (floor(i / 3) % 2) * 1.05, .5, .4, .95, pick(['#d8604f', '#4f8fc0', '#e0b04a', '#5fa878'])); add('tower', b.x - .8, .06, b.z - 1.15, 0, [2.0, 1.2, 1.2], '#b9a58f'); box(h, b.x + 1.1, .06, b.z - 1.2, .2, 2.5, .2, '#ffb13d'); box(h, b.x + .75, 2.45, b.z - 1.2, 2.1, .16, .16, '#ffb13d'); box(h, b.x + 1.65, 2.2, b.z - 1.2, .34, .3, .3, '#3a4152'); box(h, b.x, 1.5, b.z - 1.2, .02, .95, .02, '#3a4152');
      },
    };
    for (const b of p.blocks) FILL[b.id]?.(b);
    // The plaza with its fountain.
    tower(h, 0, .05, 0, PLAZA, PLAZA, .02, KERB, { n: 64, top: '#c4b492' }); for (const [a, b, c, d] of [[3.62, 3.88, '#c2a97d', '#cfb88e'], [2.3, 3.25, '#cdbf9f', '#c2b392'], [1.5, 1.75, '#c2a97d', '#cfb88e']]) disc(h, 0, .075, 0, a, b, c, { n: 64, other: d }); disc(g, 0, .078, 0, 3.3, 3.36, '#58dcff', { n: 64 }); disc(g, 0, .078, 0, 1.8, 1.84, '#ff8ae0', { n: 48 });
    tower(h, 0, .06, 0, 1.22, 1.16, .24, '#c6c1b4', { n: 32, top: '#8f8b80' }); disc(g, 0, .308, 0, 0, 1.05, '#3fb4e8', { n: 32, other: '#56c4f0' }); disc(g, 0, .312, 0, .98, 1.05, '#b8f4ff', { n: 32 }); tower(h, 0, .3, 0, .2, .13, .5, '#c6c1b4', { n: 12 }); tower(h, 0, .78, 0, .16, .6, .14, '#d6d1c4', { n: 20 }); disc(g, 0, .93, 0, 0, .52, '#7ad4f7', { n: 20 }); tower(h, 0, .9, 0, .1, .07, .42, '#c6c1b4', { n: 10 }); tower(h, 0, 1.3, 0, .08, .28, .1, '#d6d1c4', { n: 14 }); disc(g, 0, 1.41, 0, 0, .23, '#a8e8ff', { n: 14 }); glowAt(0, 0, 3.4, '#58c8ff');
    for (const s of p.seats.slice(0, 8)) if (p.seats.indexOf(s) % 2 === 0) { const n = p.nodes[s.node], m = p.nodes[p.seats[p.seats.indexOf(s) + 1].node]; bench((n.x + m.x) / 2 * 1.012, (n.z + m.z) / 2 * 1.012, s.yaw); }
    for (let q = 0; q < 8; q++) { const a = q * PI / 4 + (q % 2 ? 0 : .33), x = cos(a) * 3.72, z = sin(a) * 3.72; if (q % 2) continue; for (const o of [0, -.66]) { const u = cos(a + o) * 3.68, v = sin(a + o) * 3.68; tower(h, u, .06, v, .28, .32, .2, '#a5654a', { n: 10, top: '#4d7a3f' }); if (v < 2.5) tree(u, v, .72, q % 4 ? 2 : 0, .16); else bush(u, v, .27); } }
    for (const a of [.62, PI - .62, PI + .62, -.62]) lamp(cos(a) * 3.7, sin(a) * 3.7);
    // The park around it.
    const PARK = {
      amphi(at) {      // rows of steps in a half circle, a stage, and a screen behind it that shows what is going on
        const [x, z] = at(4.3, 5.2), n = 14; for (const [r, t] of [[1.42, .08], [1.12, .05]]) for (let i = 0; i < n; i++) { const a = -PI * .42 + i / n * PI * .84, b = a + PI * .84 / n, P = (a, r, y) => [x + sin(a) * r, y, z + cos(a) * r], y = .06 + t; S.face(h, [P(a, r - .3, y), P(a, r, y), P(b, r, y), P(b, r - .3, y)], S.shade(i % 2 ? '#d9d3c3' : '#cfc7b4')); S.face(h, [P(a, r, .06), P(b, r, .06), P(b, r, y), P(a, r, y)], S.shade('#a9a18f')); }
        tower(h, x, .06, z - .1, .82, .78, .14, '#7a5236', { n: 20, top: '#a5734d' }); disc(g, x, .205, z - .1, .7, .74, '#ff8ae0', { n: 28 }); for (const s of [-1, 1]) { box(h, x + s * 1.32, .06, z - .62, .1, 1.95, .1, '#2b3142'); box(h, x + s * 1.32, .06, z - .5, .28, .5, .24, '#20253a'); } box(h, x, 1.9, z - .62, 2.74, .1, .16, '#2b3142'); holos.push({ x, y: 1.22, z: z - .6, w: 2.4, h: 1.24, color: '#ff8ae0', stage: true }); glowAt(x, z + .2, 2, '#ff6fd0');
        for (const [u, v, s, k] of [[5.75, 5.75, .7, 2], [2.35, 5.75, .7, 2], [2.3, 4.9, .62, 1], [5.85, 4.3, .55, 0], [2.7, 3.9, .5, 2]]) { const [X, Z] = at(u, v); tree(X, Z, s, k); }
      },
      park(at) {
        const [x, z] = at(4.25, 5.0); disc(h, x, .068, z, 0, 1.18, '#d9cfa9', { n: 26 }); disc(w, x, .074, z, 0, 1.02, '#ffffff', { n: 26 }); for (const [a, r] of [[.4, .98], [2.2, 1.04], [3.9, 1], [5.2, 1.06], [1.3, 1.05]]) ball(h, x + cos(a) * r, .1, z + sin(a) * r, .13, '#a9a596', { rough: .3, seed: a });
        for (const [a, b, yaw] of [[.25, .2, .8], [-.4, -.35, 2.4], [.1, -.5, 4]]) put(h, [x + a, .09, z + b, yaw], h => { ball(h, 0, .03, 0, .1, '#ffe066', { up: .7 }); ball(h, 0, .14, .07, .06, '#ffe066'); box(h, 0, .12, .14, .04, .02, .05, '#ff9a3d'); });
        for (const [u, v, s, k] of [[2.4, 5.7, .85, 2], [2.35, 4.75, .75, 0], [5.8, 5.85, .8, 1], [5.85, 3.0, .7, 0], [5.2, 2.2, .72, 3], [4.7, 2.0, .5, 1], [3.1, 4.1, .55, 3]]) { const [X, Z] = at(u, v); if (!inPlaza(X, Z, PLAZA + .35)) tree(X, Z, s, k); }
      },
      garden(at) {      // hedges and flower beds around a small pavilion
        for (const [u, v, w, d] of [[2.6, 5.55, 1.0, .3], [2.75, 4.6, .9, .3], [5.55, 2.35, .5, .9], [4.95, 2.6, .3, 1.1], [5.6, 3.9, .5, .8], [3.7, 5.75, .7, .26]]) { const [X, Z] = at(u, v); if (!inPlaza(X, Z, PLAZA + .5)) flowers(X, Z, w, d, 11); }
        const [x, z] = at(5.55, 4.75); for (const [u, v] of [[4.3, 5.4], [3.3, 4.0], [4.3, 2.4], [5.85, 5.85], [2.35, 5.05], [5.9, 3.2]]) { const [X, Z] = at(u, v); if (!inPlaza(X, Z, PLAZA + .35)) tree(X, Z, .5 + rnd() * .15, 3); } for (const [a, b] of [[-.3, -.25], [.3, -.25], [.3, .25], [-.3, .25]]) box(h, x + a, .06, z + b, .05, .85, .05, '#fbf7ee'); tower(h, x, .9, z, .62, 0, .45, '#3fb8a8', { n: 6 }); ball(g, x, 1.38, z, .06, '#ffe6ad');
      },
      grove(at) {
        for (const [u, v, s, k] of [[2.35, 5.8, .8, 1], [2.4, 4.9, .7, 0], [3.1, 5.6, .75, 4], [3.9, 5.75, .7, 3], [4.6, 5.8, .62, 2], [5.85, 2.3, .8, 1], [5.2, 2.2, .7, 4], [5.9, 3.2, .72, 2], [5.85, 5.0, .55, 0], [4.9, 4.3, .5, 3], [3.55, 4.0, .5, 1]]) { const [X, Z] = at(u, v); if (!inPlaza(X, Z, PLAZA + .35)) tree(X, Z, s, k); }
        const [x, z] = at(4.95, 4.95); box(h, x, .06, z, .1, .24, .1, '#7a5236'); box(h, x, .3, z, .62, .05, .36, '#b9794a'); for (const s of [-.3, .3]) box(h, x, .06, z + s, .6, .16, .12, '#b9794a');
      },
    };
    for (const b of p.blocks) if (b.byPlaza) {
      const at = (u, v) => [b.out * u, b.up * v], trail = b.trail.map(n => p.nodes[n]); if (b.id !== 'amphi') { const [x, z] = at(6.1, 6.1); trail.push({ x, z }); }
      trail.forEach((n, k) => { tower(h, n.x, .06, n.z, .24, .24, .012, '#d9d3c3', { n: 10 }); const o = trail[k - 1]; if (o) put(h, [(n.x + o.x) / 2, .06, (n.z + o.z) / 2, atan2(n.x - o.x, n.z - o.z)], h => box(h, 0, 0, 0, .46, .012, hypot(n.x - o.x, n.z - o.z), '#d9d3c3')); });
      for (const s of b.seats) if (s.bench) { const n = p.nodes[s.node]; bench(n.x - sin(s.yaw) * .02, n.z - cos(s.yaw) * .02, s.yaw); } PARK[b.id](at);
    }

    // Windows: rows of panes on a wall that looks towards +z. Most of them have light behind them.
    const rows = (x0, x1, y0, y1, z, nx, ny, lit, whose, dim = .22) => { const w = (x1 - x0) / nx, t = (y1 - y0) / ny; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const on = rnd() > dim, H = on ? g : h; H.whose = whose; pane(H, x0 + (i + .5) * w, y0 + j * t + t * .16, z + .012, w * .62, t * .66, on ? lit : '#2a3550'); H.whose = -1; } };
    const around = (w, d, f) => { f(w, d / 2); put(h, [0, 0, 0, PI / 2], () => put(g, [0, 0, 0, PI / 2], () => f(d, w / 2))); put(h, [0, 0, 0, -PI / 2], () => put(g, [0, 0, 0, -PI / 2], () => f(d, w / 2))); };      // the front and both sides; nobody sees the back
    let base = [0, 0]; const garden = [];
    const helipad = (x, y, z, hex) => { tower(h, x, y, z, .5, .56, .09, '#2b3142', { n: 20, top: '#3a4152' }); disc(g, x, y + .1, z, .42, .47, hex, { n: 24 }); for (const s of [-.13, .13]) box(g, x + s, y + .09, z, .055, .015, .36, '#ffffff'); box(g, x, y + .09, z, .26, .015, .055, '#ffffff'); pads.push([base[0] + x, .05 + y + .12, base[1] + z]); };
    const beacon = (x, y, z) => { tower(h, x, y - .35, z, .025, .015, .45, '#c9cede', { n: 5 }); g.whose = 7; ball(g, x, y + .14, z, .1, '#ff5d73'); g.whose = -1; };
    const HOUSES = {
      'claude-hq'(w, d, t, me) {      // three steps of terracotta, each with a garden on it, and fins of light up the corners
        box(h, 0, 0, 0, w, 1.5, d, '#f4e4d1', { r: .08 }); box(h, 0, 1.5, 0, w + .08, .1, d + .08, '#c56b42'); around(w, d, (w, z) => rows(-w / 2 + .15, w / 2 - .15, .72, 1.42, z, round(w * 1.9), 1, '#ffd08a', me));
        const parts = [[w - .7, d - .5, 1.6, t * .6, 0], [w - 1.5, d - .9, t * .6, t * .85, -.42], [w - 2.2, d - 1.3, t * .85, t, -.42]];
        for (const [W, D, a, b, x] of parts) both([x, 0, -.1], () => { box(h, 0, a, 0, W, b - a, D, '#dd7f52', { r: .08, top: '#c56b42' }); around(W, D, (w, z) => rows(-w / 2 + .12, w / 2 - .12, a + .14, b - .1, z, max(2, round(w * 2.4)), max(2, round((b - a) / .42)), '#ffdca0', me)); for (const s of [-1, 1]) { g.whose = me; box(g, s * W / 2, a, D / 2, .07, b - a, .07, '#ffa552'); g.whose = -1; } box(g, 0, b, D / 2, W, .05, .05, '#ffb878'); });
        helipad(w / 2 - .85, t * .6 + .02, -.1, '#ffa552'); for (const s of [-1, 1]) garden.push([s * (w / 2 - .18), 1.6, d / 2 - .2]);
        put(g, [-.42, t + .86, -.2, 0, -.3], g => { for (let i = 0; i < 4; i++) put(g, [0, 0, 0, 0, 0, i * PI / 4], g => box(g, 0, -.7, 0, .15, 1.4, .15, '#ffb266')); }); tower(h, -.42, t, -.2, .32, .16, .22, '#8e4a2d', { n: 10 }); beacon(-.42, t + 1.7, -.2);
      },
      'chatgpt-hq'(w, d, t, me) {      // a tower with six sides that gets slimmer, with a ring of light around every other floor
        box(h, 0, 0, 0, w, 1.5, d, '#eef5f1', { r: .08 }); box(h, 0, 1.5, 0, w + .08, .1, d + .08, '#2fb98a'); around(w, d, (w, z) => rows(-w / 2 + .15, w / 2 - .15, .72, 1.42, z, round(w * 1.9), 1, '#b8ffe0', me));
        const R = [[1.2, 1.6, t * .5], [1.0, t * .5, t * .78], [.78, t * .78, t]]; for (const [r, a, b] of R) {
          tower(h, -.35, a, -.05, r, r, b - a, '#e3efe9', { n: 6, top: '#2fb98a' }); for (let y = a + .5; y < b - .1; y += 1) { g.whose = me; tower(g, -.35, y, -.05, r + .035, r + .035, .06, '#3fe39a', { n: 6, lid: false }); g.whose = -1; } tower(g, -.35, b - .03, -.05, r + .03, r + .03, .06, '#5cf2b4', { n: 6, lid: false });
          for (let i = -1; i <= 1; i++) both([-.35, 0, -.05, (i + .5) * PI / 3], () => { for (let y = a + .12; y < b - .34; y += .5) for (const s of [-1, 0, 1]) { const H = rnd() > .18 ? g : h; H.whose = me; pane(H, s * r * .3, y, r * .867 + .012, r * .25, .32, H === g ? '#a9f7d6' : '#2a3550'); H.whose = -1; } });
        }
        box(h, w / 2 - .62, 1.6, -.25, 1.05, t * .4 - 1.6, 1.3, '#d3e6dd', { r: .06, top: '#2fb98a' }); both([w / 2 - .62, 0, -.25], () => rows(-.45, .45, 1.75, t * .4 - .1, .65, 3, 3, '#a9f7d6', me)); helipad(w / 2 - .62, t * .4 + .02, -.25, '#5cf2b4'); garden.push([-w / 2 + .2, 1.6, d / 2 - .22]);
        put(g, [-.35, t + .84, -.1, 0, -.3], g => { for (let i = 0; i < 6; i++) put(g, [0, 0, 0, 0, 0, i * PI / 3], g => { box(g, 0, .56, 0, .76, .14, .14, '#5cf2b4'); box(g, 0, .2, 0, .3, .09, .11, '#5cf2b4'); }); }); tower(h, -.35, t, -.1, .3, .18, .18, '#1f7d5d', { n: 6 }); beacon(-.35, t + 1.72, -.1);
      },
      'grok-hq'(w, d, t, me) {      // two black towers with a bridge between them
        box(h, 0, 0, 0, w, 1.5, d, '#2b3142', { r: .08, top: '#20253a' }); around(w, d, (w, z) => rows(-w / 2 + .15, w / 2 - .15, .72, 1.42, z, round(w * 1.9), 1, '#9be9ff', me));
        for (const [x, W, D, b, hex] of [[-.72, 1.7, d - .5, t, '#232838'], [1.02, 1.3, d - .8, t * .66, '#343b50']]) both([x, 0, -.1], () => { box(h, 0, 1.5, 0, W, b - 1.5, D, hex, { r: .06, top: '#1a1e2c' }); around(W, D, (w, z) => rows(-w / 2 + .12, w / 2 - .12, 1.66, b - .14, z, max(2, round(w * 2.4)), round((b - 1.6) / .42), '#8fe4ff', me, .34)); g.whose = me; for (const s of [-1, 1]) box(g, s * W / 2, 1.5, D / 2, .06, b - 1.5, .06, '#38d8ff'); g.whose = -1; edgeOf(0, b, 0, W, D, '#5fe2ff'); });
        box(h, .2, t * .52, -.1, .5, .34, .7, '#4a5270'); box(g, .2, t * .52 + .1, .26, .5, .14, .02, '#c8f6ff'); g.whose = me; for (const s of [-1, 1]) box(g, s * (w / 2 + .005), .05, d / 2 + .005, .05, 1.45, .05, '#38d8ff'); box(g, 0, 1.48, d / 2 + .01, w, .05, .04, '#38d8ff'); g.whose = -1; helipad(1.02, t * .66 + .02, -.1, '#5fe2ff');
        put(g, [-.72, t + .84, -.2, 0, -.3], g => { for (let i = 0; i < 14; i++) put(g, [0, 0, 0, 0, 0, i * PI / 7], g => box(g, 0, .5, 0, .26, .12, .12, '#5fe2ff')); put(g, [0, 0, 0, 0, 0, -PI / 4], g => box(g, 0, -.84, .02, .12, 1.68, .14, '#e9fbff')); }); tower(h, -.72, t, -.2, .28, .16, .16, '#151824', { n: 10 }); beacon(-.72, t + 1.7, -.2);
      },
      'game-studio'(w, d, t, me) {
        box(h, 0, 0, 0, w, t, d, '#7d5bd6', { r: .1, top: '#6446b5' }); box(h, 0, t - .28, 0, w + .08, .16, d + .08, '#ff8ac0');
        around(w, d, (w, z) => rows(-w / 2 + .2, w / 2 - .2, .75, 1.55, z, round(w * 1.5), 1, '#ffc1e2', me));
        put(h, [0, t + .42, -.25, 0, .42], h => {      // a game controller as big as a car
          box(h, 0, 0, 0, 1.5, .34, .8, '#f3f0fa', { r: .14 }); for (const s of [-1, 1]) put(h, [s * .68, 0, .28, s * .3], h => box(h, 0, 0, .1, .46, .34, .82, '#f3f0fa', { r: .16 }));
          box(h, -.48, .33, .02, .36, .06, .12, '#3b3f58'); box(h, -.48, .33, .02, .12, .06, .36, '#3b3f58'); for (const s of [-.2, .2]) tower(h, s, .33, .3, .12, .14, .12, '#3b3f58', { n: 10 });
        });
        put(g, [0, t + .42, -.25, 0, .42], g => { [['#ff5d73', .13, 0], ['#5fe28a', 0, .13], ['#4fb4ff', -.13, 0], ['#ffd23d', 0, -.13]].forEach(([c, x, z]) => tower(g, .48 + x, .33, .02 + z, .065, .06, .07, c, { n: 10 })); }); for (const s of [-.5, .5]) box(h, s, t - .02, -.3, .14, .42, .14, '#4d3691');
        rows(-w / 2 + .2, w / 2 - .2, 1.75, t - .4, d / 2, 8, 1, '#ffc1e2', me); edgeOf(0, t - .3, 0, w + .1, d + .1, '#ff5dc8'); box(h, w / 2 - .5, t, .55, .7, .3, .5, '#4d3691'); for (const s of [-1, 1]) garden.push([s * (w / 2 - .3), t, d / 2 - .3]);
      },
      'content-studio'(w, d, t, me) {
        box(h, 0, 0, 0, w, t, d, '#ffd66e', { r: .1, top: '#e0b04a' }); box(h, 0, 0, 0, w + .07, .34, d + .07, '#3a3550');
        around(w, d, (w, z) => rows(-w / 2 + .2, w / 2 - .2, .75, 1.55, z, round(w * 1.4), 1, '#fff0b8', me));
        put(h, [-.55, t, -.3, .12, -.1], h => { box(h, 0, .05, 0, 1.7, 1.0, .16, '#2b2b3a', { r: .04 }); put(h, [-.83, 1.1, 0, 0, 0, .28], h => { box(h, .85, 0, 0, 1.7, .2, .16, '#f4f1ea'); for (let i = 0; i < 4; i++) box(h, .25 + i * .42, .001, .005, .18, .2, .165, '#2b2b3a'); }); });      // a clapperboard
        put(g, [-.55, t, -.3, .12, -.1], g => S.face(g, [[-.2, .3, .09], [.3, .56, .09], [-.2, .84, .09]], S.shade('#ff5d73')));
        put(h, [1.15, t, -.25, .5], h => { tower(h, 0, 0, 0, .09, .06, .55, '#8d96ad', { n: 8 }); put(h, [0, .72, 0, 0, .75], h => { tower(h, 0, -.05, 0, .1, .48, .2, '#eef0f5', { n: 16, top: '#c9cedb' }); tower(h, 0, .15, 0, .02, .02, .28, '#8d96ad', { n: 5 }); }); });
      },
      'real-estate-hub'(w, d, t, me) {
        box(h, 0, 0, 0, w, 1.25, d, '#fbf3e6', { r: .04 }); for (let k = 0; k < 8; k++) put(h, [(k - 3.5) * w / 8, 1.02, d / 2, 0, .5], h => box(h, 0, 0, .16, w / 8, .04, .38, k % 2 ? '#fbf7ee' : '#ff7385'));      // an awning in front
        const roof = S.shade('#d8505f'), edge = S.shade('#fbf3e6'), X = w / 2 + .2, Z = d / 2 + .22, y = 1.22, top = t + .55; for (const s of [-1, 1]) S.face(h, s < 0 ? [[X, y, -Z], [-X, y, -Z], [-X, top, 0], [X, top, 0]] : [[-X, y, Z], [X, y, Z], [X, top, 0], [-X, top, 0]], roof, [.85, .85, 1.05, 1.05]); for (const s of [-1, 1]) S.face(h, s > 0 ? [[w / 2, 1.22, d / 2], [w / 2, 1.22, -d / 2], [w / 2, top - .14, 0]] : [[-w / 2, 1.22, -d / 2], [-w / 2, 1.22, d / 2], [-w / 2, top - .14, 0]], edge);
        around(w, d, (w, z) => rows(-w / 2 + .25, w / 2 - .25, .45, 1.1, z, round(w * 1.1), 1, '#ffe3a6', me, .1)); box(h, 1.05, 1.5, -.5, .36, 1.25, .36, '#b7604f'); box(h, 1.05, 2.7, -.5, .44, .1, .44, '#8c4438');
        put(h, [w / 2 + .32, 0, d / 2 + .28], h => { box(h, 0, 0, 0, .06, .95, .06, '#8a5f43'); box(h, .02, .52, .03, .56, .34, .05, '#fdfaf3'); }); pane(g, w / 2 + .34, .57, d / 2 + .28 + .06, .46, .24, '#ff5d73');
      },
      'code-lab'(w, d, t, me) {
        box(h, 0, 0, 0, w, t, d, '#5a6390', { r: .1, top: '#474f78' }); box(h, 0, t, 0, w - .2, .1, d - .2, '#6d77a8');
        around(w, d, (w, z) => { for (let i = 0, n = round(w * 1.3); i < n; i++) for (let k = 0; k < 4; k++) { g.whose = me; const x = -w / 2 + .22 + (i + .5) * (w - .44) / n, l = (w - .44) / n * (.35 + .5 * rnd()); pane(g, x - ((w - .44) / n * .85 - l) / 2, .75 + k * .2, z + .012, l, .09, ['#b9a4ff', '#7df0c8', '#ffd98a', '#8fd6ff'][floor(rnd() * 4)]); g.whose = -1; } });      // lines of code
        put(g, [0, t + .75, -.2, 0, -.3], g => { for (const s of [-1, 1]) for (const u of [-1, 1]) put(g, [s * .72, u * .19, 0, 0, 0, s * u * .75], g => box(g, 0, -.3, 0, .13, .6, .13, '#c3b1ff')); put(g, [0, 0, 0, 0, 0, -.28], g => box(g, 0, -.5, 0, .12, 1.0, .12, '#7df0c8')); }); for (const s of [-.72, 0, .72]) box(h, s, t, -.3, .08, .4, .08, '#38405f');
        for (const s of [-1, 1]) { box(h, s * 1.4, t + .1, -.75, .42, .42, .42, '#d5d9e6', { r: .04 }); tower(h, s * 1.4, t + .52, -.75, .15, .15, .03, '#38405f', { n: 10 }); garden.push([s * (w / 2 - .3), t + .1, d / 2 - .35]); }
        edgeOf(0, t + .08, 0, w, d, '#9a7bff'); for (let k = 0; k < 3; k++) put(h, [(k - 1) * .8, t + .12, .55, 0, -.45], h => box(h, 0, 0, 0, .66, .04, .5, '#28407a'));      // solar panels
      },
    };
    for (const id of ids) {
      const b = p.places[id], me = ids.indexOf(id), color = { 'claude-hq': '#ff9a3d', 'chatgpt-hq': '#4dffa6', 'grok-hq': '#2ee6ff', 'game-studio': '#ff8ac8', 'content-studio': '#ffd23d', 'real-estate-hub': '#ff7385', 'code-lab': '#b9a4ff' }[id];
      base = [b.x, b.z]; garden.length = 0;
      both([b.x, .05, b.z], () => {
        HOUSES[id](b.w, b.d, b.h, me); const z = b.d / 2;
        box(h, 0, 0, z, 1.0, 1.2, .1, '#2b2f3f'); g.whose = me; pane(g, 0, .04, z + .06, .78, 1.06, '#fff1c9'); g.whose = -1; box(h, 0, .04, z + .07, .03, 1.06, .02, '#2b2f3f'); box(h, 0, 0, z + .28, 1.2, .025, .5, '#8e8a7d');
        put(h, [0, 1.98, z + .3, 0, -.5], h => box(h, 0, -.76, -.05, SIGN.w + .1, SIGN.h + .1, .08, '#141826', { r: .03 })); for (const s of [-1.5, 1.5]) box(h, s, 1.3, z + .1, .06, .5, .06, '#3a4152');
      });
      for (const [x, y, z] of garden) tree(b.x + x, b.z + z, .36, 1, .05 + y);
      signs.push({ id, color, x: b.x, y: 2.03, z: b.z + b.d / 2 + .3, w: SIGN.w, h: SIGN.h, lean: -.5 }); steam[id] = [b.x, b.h + .4, b.z]; glowAt(b.x, b.z + b.d / 2 + .5, 2.9, color);
      // The garden in front of it.
      const y = b.z + b.d / 2, block = p.blocks[b.block], left = block.x - BLOCK / 2 + WALK, right = block.x + BLOCK / 2 - WALK, low = block.z + BLOCK / 2 - WALK, room = low - y; box(h, b.x, .05, (y + low) / 2 + .1, .8, .02, room, '#d9d3c3', { top: '#d9d3c3' });
      for (const s of [-1, 1]) { flowers(b.x + s * 1.2, low - .2, 1.2, .26); tree(s > 0 ? right - .12 : left + .12, low - .45, .5, (me + (s > 0)) % 4); bush(b.x + s * .62, low - .7, .18); }
      for (const [x, s] of [[left + .2, 1], [right - .2, -1]]) tree(x, block.z - 1.86, .5, (me + s + 1) % 3);
    }
    return { solid: h, glow: g, water: w, signs, lamps, steam, ids, many, holos, pools, pads };
  }
  const SIGN = { w: 4.3, h: 1.46 };

  /* ---------- the picture ---------- */
  const LENS = 24 * PI / 180, WORD = { working: 'working', review: 'needs you', standby: 'standby' };
  function start(canvas, { labels, onPick = () => {}, onOffice = () => {}, onPlace = () => {}, onFlick = () => {}, onView = () => {}, reduce = false, dpr = 0 }) {
    const T = root.THREE, want = { alpha: true, antialias: true, powerPreference: 'high-performance', premultipliedAlpha: true }; if (!T) return null;
    const gl = canvas.getContext('webgl2', want) || canvas.getContext('webgl', want); if (!gl) return null;
    const R = new T.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true }), S = shapes(T), scene = new T.Scene(), cam = new T.PerspectiveCamera(LENS * 180 / PI, 1, 1, 400), clock = () => performance.now(), still = reduce;
    R.outputEncoding = T.sRGBEncoding; R.setClearColor(0, 0); R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.shadowMap.autoUpdate = false; R.info.autoReset = false;
    // A warm sun low on the left, and the blue of space from everywhere else.
    const sun = new T.DirectionalLight('#ffdcae', .98); sun.position.set(-11, 17, 9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .03; scene.add(sun, sun.target, new T.HemisphereLight('#cfe0ff', '#7a6a9c', .66));
    const U = { uTime: { value: 0 }, uBusy: { value: new Float32Array(8) }, uDot: { value: 1 } }, MOST = 32;
    const COLOR = 'vec3 shown(vec3 c){return pow(max(c,0.),vec3(1./2.2));}';
    const mats = {
      solid: new T.MeshLambertMaterial({ vertexColors: true }),
      glow: new T.ShaderMaterial({ uniforms: U, vertexShader: `attribute vec3 color; attribute float who; varying vec3 vC; uniform float uTime; uniform float uBusy[8];
        void main(){ float b = 1.; vec4 at = vec4(position, 1.);
        #ifdef USE_INSTANCING
        at = instanceMatrix * at;
        #endif
        if (who > -.5) { int k = int(who + .5); b = .78 + uBusy[k] * (.38 + .22 * sin(uTime * 2.6 + position.x * 5. + position.y * 7.)); } vC = color * b;
        #ifdef USE_INSTANCING_COLOR
        vC *= instanceColor;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * at; }`, fragmentShader: `varying vec3 vC; ${COLOR} void main(){ gl_FragColor = vec4(shown(vC), 1.); }` }),
      // Round and soft: the light under a lamp, and the shadow under somebody's feet.
      pool: new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: {}, vertexShader: 'attribute vec3 tone; varying vec3 vC; varying vec2 vU; void main(){ vC = tone; vU = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec3 vC; varying vec2 vU; void main(){ float d = max(0., 1. - length(vU)); gl_FragColor = vec4(vC * d * d * .34, 1.); }' }),
      under: new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: {}, vertexShader: 'varying vec2 vU; void main(){ vU = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 vU; void main(){ float d = max(0., 1. - length(vU)); gl_FragColor = vec4(.03, .04, .10, min(.5, d * 1.1)); }' }),
      ring: new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: U.uTime, uC: { value: new T.Color() }, uA: { value: 0 } }, vertexShader: 'varying vec2 vU; void main(){ vU = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 vU; uniform float uTime, uA; uniform vec3 uC; void main(){ float r = length(vU), w = .74 + .06 * sin(uTime * 4.); gl_FragColor = vec4(uC, uA * (smoothstep(.12, .0, abs(r - w)) + .22 * step(r, w))); }' }),
      // Drops in the fountain, and sparks over every house where somebody works.
      dots: new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: U, vertexShader: `attribute vec4 seed; attribute vec3 tone; varying vec4 vC; uniform float uTime, uDot; uniform float uBusy[8];
        void main(){ vec3 p = position; float s; if (seed.w < 0.) { float t = fract(uTime * .62 + seed.x), a = seed.y * 6.2832; p.xz += vec2(cos(a), sin(a)) * t * .52; p.y += 1.15 * t - 1.72 * t * t + .1; vC = vec4(tone, .9 * (1. - t * .6)); s = .085; }
        else { int k = int(seed.w + .5); float t = fract(uTime * (.16 + .1 * seed.z) + seed.x); p += vec3(seed.y * 2.6 - 1.3 + sin(uTime + seed.x * 40.) * .12, t * 1.5, seed.z * .9 - .4); vC = vec4(tone, uBusy[k] * sin(t * 3.1416) * .95); s = .11 * (1. - t * .5); }
        vec4 m = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * m; gl_PointSize = max(1.5, s * uDot / -m.z); }`, fragmentShader: `varying vec4 vC; ${COLOR} void main(){ float d = length(gl_PointCoord * 2. - 1.); if (d > 1. || vC.a < .02) discard; gl_FragColor = vec4(shown(vC.rgb), vC.a * smoothstep(1., .55, d)); }` }),
      // Water: ripples that drift, and streaks that fall where it runs over the edge.
      water: new T.ShaderMaterial({ side: T.DoubleSide, uniforms: { uTime: U.uTime }, vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `varying vec3 vP; uniform float uTime; ${COLOR} void main(){ vec3 c; if (vP.y < -.33) { float d = clamp(-vP.y / 3.6, 0., 1.), s = .5 + .5 * sin(vP.z * 17. + sin(vP.y * 2. + uTime * 7.) * .7); c = mix(vec3(.10, .52, .78), vec3(.75, .95, 1.), s * s * .7) * (1. - d * d); if (d > .97 - .5 * s * s) discard; }
        else { vec2 p = vP.xz; float t = uTime * .7, a = sin(p.x * 2.1 + t + sin(p.y * 1.7 - t * .6) * 1.4) * sin(p.y * 2.7 - t * .8 + sin(p.x * 1.3 + t * .5) * 1.6), b = sin(p.x * 5.3 - t * 1.6 + a * 2.) * sin(p.y * 4.7 + t * 1.2); c = mix(vec3(.02, .20, .38), vec3(.06, .42, .62), .5 + .5 * a); c += vec3(.45, .75, .9) * smoothstep(.62, .95, b * .6 + a * .5) * .8; } gl_FragColor = vec4(shown(c), 1.); }` }),
      // Screens of light. What they say is on `map`, one tile each; lines run over them, and now and then one flickers.
      holo: new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { uTime: U.uTime, map: { value: null } }, vertexShader: 'attribute vec3 tone; attribute vec2 own; varying vec2 vU, vO; varying vec3 vC; void main(){ vU = uv; vO = own; vC = tone; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `varying vec2 vU, vO; varying vec3 vC; uniform float uTime; uniform sampler2D map; ${COLOR} void main(){ vec4 t = texture2D(map, vU); float line = .82 + .18 * sin(vO.y * 150. - uTime * 6.), sweep = smoothstep(.06, 0., abs(fract(vO.y + uTime * .17 + vC.r) - .5)), live = .92 + .08 * sin(uTime * 23. + vC.g * 40.) * step(.8, sin(uTime * 1.3 + vC.b * 30.)); vec3 c = mix(vC * .16, mix(vC, vec3(1.), t.g), t.r) * line + vC * sweep * .35; gl_FragColor = vec4(shown(c * live), min(1., .72 + .3 * t.r + .15 * sweep)); }` }),
      sign: new T.MeshBasicMaterial(), tint: new T.MeshLambertMaterial({ vertexColors: true }), eyes: new T.MeshBasicMaterial({ vertexColors: true }),
    };
    // Walls with windows: the graphics chip paints them by where on the house it is, so a house with a hundred windows is still one box.
    mats.walls = new T.MeshLambertMaterial({ vertexColors: true }); mats.walls.onBeforeCompile = m => {
      m.vertexShader = m.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt, vDir; varying float vOwn;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vAt = position; vDir = normal; vOwn = 0.;
        #ifdef USE_INSTANCING
        vAt *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vOwn = fract(instanceMatrix[3].x * .371 + instanceMatrix[3].z * .713);
        #endif`);
      m.fragmentShader = m.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt, vDir; varying float vOwn;\nfloat odd(vec2 p){ return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }').replace('#include <envmap_fragment>', `
        if (abs(vDir.y) < .5) { vec2 p = vec2((abs(vDir.x) > .5 ? vAt.z : vAt.x) / (.26 + .1 * vOwn) + .5, (vAt.y - .16) / .4), k = floor(p), f = p - k; float w = smoothstep(.14, .2, f.x) * smoothstep(.86, .8, f.x) * smoothstep(.2, .27, f.y) * smoothstep(.84, .77, f.y) * step(0., k.y), r = odd(k + floor(vOwn * 90.) + vDir.xz * 7.); vec3 lit = mix(vec3(1., .72, .36), vec3(.45, .82, 1.), step(.55, fract(vOwn * 7.))) * (.55 + .6 * fract(r * 9.)); outgoingLight = mix(outgoingLight, r > .42 ? lit : vec3(.035, .05, .10), w); }
        #include <envmap_fragment>`);
    };
    let town = null, folk = null, things = null, cast = [], places = [], tags = new Map(), boards = new Map(), focused = null, visited = null, ready = false, lost = false, dead = false, on = true, talker = null, steps = [], stale = true;
    const it = {}, extra = [], kit = {}, FLEET = 40;

    /* ---------- the AIs and the cars ---------- */
    function models() {
      const { heap, box, round: tower, ball, geometry, put, face } = S, white = '#ffffff', mesh = (name, h, mat, n) => { const m = new T.InstancedMesh(geometry(h), mat, n); m.frustumCulled = false; m.receiveShadow = mat !== mats.eyes; m.setColorAt(0, new T.Color(1, 1, 1)); m.count = 0; m.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.add(m); it[name] = m; extra.push(m); };
      const body = heap(); tower(body, 0, 0, 0, .17, .215, .16, white, { n: 12, lid: false, foot: .7 }); tower(body, 0, .16, 0, .215, .185, .2, white, { n: 12 }); mesh('body', body, mats.tint, MOST);
      const head = heap(); box(head, 0, 0, 0, .54, .4, .46, '#f3f5fa', { r: .12, foot: .8 }); box(head, 0, .07, .205, .42, .25, .05, '#10131f', { r: .02, foot: 1 }); mesh('head', head, mats.tint, MOST);
      const cap = heap(); box(cap, 0, .33, -.01, .5, .1, .43, white, { r: .07, foot: 1 }); for (const s of [-1, 1]) put(cap, [s * .27, .19, 0, 0, 0, -s * PI / 2], c => tower(c, 0, 0, 0, .1, .085, .06, white, { n: 10, foot: .9 })); mesh('cap', cap, mats.tint, MOST);
      const eyes = heap(); for (const s of [-1, 1]) box(eyes, s * .095, .135, .258, .075, .12, .012, white, { foot: 1 }); tower(eyes, 0, .43, -.02, .012, .012, .15, '#8d96ad', { n: 5 }); ball(eyes, 0, .61, -.02, .062, white); mesh('eyes', eyes, mats.eyes, MOST);
      const limb = heap(); box(limb, 0, -.25, 0, .11, .27, .12, white, { r: .035, foot: .7 }); box(limb, 0, -.29, .025, .125, .08, .18, '#2c3246', { r: .03 }); mesh('limb', limb, mats.tint, MOST * 4);
      const car = heap(); box(car, 0, .1, 0, .56, .22, 1.06, white, { r: .07 }); box(car, 0, .31, -.05, .48, .2, .56, '#27304a', { r: .07 }); box(car, 0, .46, -.05, .42, .06, .46, white, { r: .03 }); for (const x of [-.25, .25]) for (const z of [-.32, .32]) put(car, [x, .11, z, 0, 0, PI / 2], c => tower(c, 0, -.05, 0, .11, .11, .1, '#161a26', { n: 10 })); for (const x of [-.18, .18]) { box(car, x, .17, .52, .12, .07, .03, '#fff6cf', { foot: 1 }); box(car, x, .17, -.52, .12, .07, .03, '#ff4d5e', { foot: 1 }); } mesh('car', car, mats.tint, FLEET);
      const bus = heap(); box(bus, 0, .12, 0, .6, .5, 1.5, white, { r: .09 }); box(bus, 0, .3, .01, .615, .2, 1.3, '#10182e', { foot: 1 }); box(bus, 0, .32, .745, .46, .2, .03, '#10182e'); box(bus, 0, .62, 0, .3, .07, .8, '#c9cede', { r: .03 }); for (const x of [-.27, .27]) for (const z of [-.5, .5]) put(bus, [x, .12, z, 0, 0, PI / 2], c => tower(c, 0, -.05, 0, .12, .12, .1, '#161a26', { n: 10 })); for (const x of [-.19, .19]) { box(bus, x, .18, .75, .11, .07, .03, '#fff6cf', { foot: 1 }); box(bus, x, .18, -.75, .11, .07, .03, '#ff4d5e', { foot: 1 }); } mesh('shuttle', bus, mats.tint, 12);
      const boat = heap(); box(boat, 0, 0, 0, .56, .2, 1.3, white, { r: .1 }); face(boat, [[-.27, .16, .63], [.27, .16, .63], [0, .2, 1.05]], S.shade(white)); face(boat, [[-.27, 0, .63], [0, .05, 1.0], [0, .2, 1.05], [-.27, .18, .63]], S.shade('#c9cede')); face(boat, [[0, .05, 1.0], [.27, 0, .63], [.27, .18, .63], [0, .2, 1.05]], S.shade('#c9cede')); box(boat, 0, .2, -.15, .4, .14, .6, '#27304a', { r: .04 }); mesh('boat', boat, mats.tint, 4);
      const drone = heap(); box(drone, 0, 0, 0, .3, .1, .42, white, { r: .04 }); for (const x of [-1, 1]) for (const z of [-1, 1]) { box(drone, x * .2, .04, z * .2, .3, .03, .05, '#3a4152'); tower(drone, x * .32, .06, z * .24, .15, .15, .02, '#9fdcff', { n: 10 }); } mesh('drone', drone, mats.tint, 4);
      const bulb = heap(); ball(bulb, 0, 0, 0, .062, white); mesh('signal', bulb, mats.glow, 64);
      // What stands in the city many times, one shape of each. raise() puts them where they belong.
      const make = (name, mat, fill, shadow = true) => { const h = heap(); fill(h); kit[name] = { geometry: geometry(h), mat, shadow }; }, block = (h, x, y, z, w, t, d, o) => box(h, x, y, z, w, t, d, white, { foot: .72, ...o });
      make('trunk', mats.tint, h => tower(h, 0, 0, 0, .075, .055, .66, '#7a5236', { n: 6 })); make('leaf', mats.tint, h => { ball(h, 0, .98, 0, .44, white, { rough: .12, seed: 3, up: .92 }); ball(h, .24, .8, .1, .28, white, { rough: .12, seed: 5 }); ball(h, -.22, .84, -.08, .27, white, { rough: .12, seed: 8 }); });
      make('pine', mats.tint, h => { for (const [y, r] of [[.3, .46], [.68, .36], [1.02, .25]]) tower(h, 0, y, 0, r, 0, .58, white, { n: 8, foot: .7 }); }); make('bush', mats.tint, h => ball(h, 0, .55, 0, 1, white, { up: .8, rough: .12, seed: 2 }));
      make('lamp', mats.tint, h => { tower(h, 0, 0, 0, .07, .045, .14, '#3a4152', { n: 8 }); tower(h, 0, .1, 0, .025, .02, 1.28, '#3a4152', { n: 6 }); tower(h, 0, 1.53, 0, .13, 0, .1, '#3a4152', { n: 8 }); }); make('bulb', mats.glow, h => ball(h, 0, 1.45, 0, .105, white), false);
      make('bench', mats.tint, h => { box(h, 0, .2, .03, .82, .05, .26, '#b9794a'); box(h, 0, .27, -.12, .82, .24, .045, '#b9794a'); for (const s of [-.32, .32]) box(h, s, 0, .02, .05, .2, .22, '#3a4152'); });
      make('tower', mats.walls, h => { block(h, 0, 0, 0, 1, 1, 1, { top: '#8d93a5' }); box(h, -.2, 1, -.18, .3, .07, .3, '#6d7488'); box(h, .24, 1, .1, .2, .05, .26, '#a4abbd'); }); make('stack', mats.walls, h => { block(h, 0, 0, 0, 1, .62, 1, { top: '#5f8f5b' }); block(h, 0, .62, 0, .66, .38, .66, { top: '#8d93a5', foot: 1 }); box(h, .08, 1, -.06, .22, .05, .22, '#6d7488'); });
      make('home', mats.walls, h => block(h, 0, 0, 0, 1, 1, 1)); make('roof', mats.tint, h => { const c = S.shade(white), X = .56, Z = .62, y = -.06; face(h, [[-X, y, Z], [X, y, Z], [X, 1, 0], [-X, 1, 0]], c, [.8, .8, 1.05, 1.05]); face(h, [[X, y, -Z], [-X, y, -Z], [-X, 1, 0], [X, 1, 0]], c, [.8, .8, 1.05, 1.05]); for (const s of [-1, 1]) face(h, s > 0 ? [[.5, 0, .5], [.5, 0, -.5], [.5, .9, 0]] : [[-.5, 0, -.5], [-.5, 0, .5], [-.5, .9, 0]], S.shade('#fbf3e6')); box(h, .22, .3, -.24, .13, .8, .13, '#b7604f'); });
      make('rail', mats.tint, h => { box(h, 0, .3, 0, 1, .035, .04, '#e8ebf4'); box(h, 0, .17, 0, 1, .02, .025, '#c9cede'); for (let i = 0; i < 4; i++) box(h, (i + .5) / 4 - .5, 0, 0, .025, .3, .04, '#8f95a8'); });
      make('pole', mats.tint, h => { tower(h, 0, 0, 0, .06, .04, .1, '#2b2f3f', { n: 8 }); tower(h, 0, .1, 0, .025, .025, 1.0, '#2b2f3f', { n: 6 }); box(h, 0, 1.0, 0, .17, .46, .17, '#1a1e2c', { r: .03 }); });
      const spot = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-PI / 2), mats.under, MOST + FLEET + 12); spot.frustumCulled = false; spot.count = 0; spot.renderOrder = 2; scene.add(spot); it.under = spot; extra.push(spot);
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
    let PLACE = {}; const props = [];
    // The screens show what goes on, straight from the board: every job that runs, and what is going on at the places.
    let headlines = '';
    function news() {
      const jobs = cast.flatMap(c => c.errands.filter(e => e.kind === 'live').map(e => [c.short || c.name, e.name || e.text])), rest = places.filter(q => q.line).map(q => [q.name, q.line]), all = [...jobs, ...rest].slice(0, 8), key = JSON.stringify(all); if (key === headlines && mats.holo.uniforms.map.value) return; headlines = key;
      const c = document.createElement('canvas'), W = 448, H = 256; c.width = W * 2; c.height = H * 4; const x = c.getContext('2d'); if (!x) return; x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.textBaseline = 'middle';      // red: how bright it is. green: how white.
      const font = (n, b) => { x.font = `${b} ${n}px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace`; };
      for (let i = 0; i < 8; i++) { const [who, what] = all[i % max(1, all.length)] || ['AI City', '']; x.save(); x.translate(i % 2 * W, floor(i / 2) * H); x.beginPath(); x.rect(0, 0, W, H); x.clip(); x.strokeStyle = x.fillStyle = '#c00000'; x.lineWidth = 6; x.strokeRect(10, 10, W - 20, H - 20); x.fillRect(28, 88, W - 56, 4); font(40, 700); x.fillText(who.toUpperCase().slice(0, 16), 30, 54);
        font(46, 800); x.fillStyle = '#ffff00'; const lines = []; let line = ''; for (const w of String(what).split(/\s+/)) { if (line && x.measureText(line + ' ' + w).width > W - 60) { lines.push(line); line = w; } else line = line ? line + ' ' + w : w; } lines.push(line); lines.slice(0, 2).forEach((l, k) => x.fillText(k && lines.length > 2 ? l.slice(0, 12) + '\u2026' : l, 30, lines.length > 1 ? 134 + k * 62 : 164, W - 60)); x.restore(); }
      mats.holo.uniforms.map.value?.dispose(); const t = new T.CanvasTexture(c); t.anisotropy = min(4, R.capabilities.getMaxAnisotropy()); mats.holo.uniforms.map.value = t;
    }
    function raise(p) {
      for (const k of ['solid', 'glow', 'water', 'pools', 'signs', 'holos', 'dots']) if (it[k]) { scene.remove(it[k]); it[k].geometry.dispose(); }
      for (const m of props.splice(0)) { scene.remove(m); m.dispose(); }
      const b = build(T, S, p); things = b; PLACE = Object.fromEntries(places.map(q => [q.id, q]));
      it.solid = new T.Mesh(S.geometry(b.solid), mats.solid); it.solid.castShadow = it.solid.receiveShadow = true; it.glow = new T.Mesh(S.geometry(b.glow), mats.glow); it.water = new T.Mesh(S.geometry(b.water), mats.water); scene.add(it.solid, it.glow, it.water);
      const tint = new T.Color(); for (const [name, list] of Object.entries(b.many)) { if (!list.length) continue; const { geometry, mat, shadow } = kit[name], m = new T.InstancedMesh(geometry, mat, list.length); list.forEach((q, i) => { O.position.set(q.x, q.y, q.z); O.rotation.set(0, q.ry, 0); O.scale.set(...q.s); O.updateMatrix(); m.setMatrixAt(i, O.matrix); m.setColorAt(i, tint.set(q.color).convertSRGBToLinear()); }); m.castShadow = shadow; m.receiveShadow = shadow; m.frustumCulled = false; scene.add(m); props.push(m); }
      const quad = (at, uv, tri, corners, uvs) => { const n = at.length / 3; corners.forEach(c => at.push(...c)); uv.push(...uvs); tri.push(n, n + 1, n + 2, n, n + 2, n + 3); }, made = (at, uv, tri) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(at), 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(tri); return g; };
      let at = [], uv = [], tri = [], hue = []; for (const [x, z, r, hex] of [...b.lamps.map(l => [...l, 1.2, '#ffe0a8']), ...b.pools]) { quad(at, uv, tri, [[x - r, .085, z + r], [x + r, .085, z + r], [x + r, .085, z - r], [x - r, .085, z - r]], [0, 0, 1, 0, 1, 1, 0, 1]); const c = S.shade(hex); for (let k = 0; k < 4; k++) hue.push(...c); } it.pools = new T.Mesh(made(at, uv, tri).setAttribute('tone', new T.BufferAttribute(new Float32Array(hue), 3)), mats.pool); it.pools.renderOrder = 1; scene.add(it.pools);
      at = []; uv = []; tri = []; b.signs.forEach((s, i) => { const c = cos(s.lean), n = sin(s.lean), X = s.w / 2, Y = s.h / 2, u = i % 2 / 2, v = 1 - (floor(i / 2) + 1) / 4, off = .02; quad(at, uv, tri, [[s.x - X, s.y - Y * c, s.z - Y * n + off], [s.x + X, s.y - Y * c, s.z - Y * n + off], [s.x + X, s.y + Y * c, s.z + Y * n + off], [s.x - X, s.y + Y * c, s.z + Y * n + off]], [u, v, u + .5, v, u + .5, v + .25, u, v + .25]); });
      mats.sign.map?.dispose(); mats.sign.map = signboards(b.signs); mats.sign.needsUpdate = true; it.signs = new T.Mesh(made(at, uv, tri), mats.sign); scene.add(it.signs);
      at = []; uv = []; tri = []; hue = []; const own = []; b.holos.forEach((q, i) => { const u = i % 2 / 2, v = 1 - (floor(i / 2) % 4 + 1) / 4, X = q.w / 2, Y = q.h / 2, c = S.shade(q.color); quad(at, uv, tri, [[q.x - X, q.y - Y, q.z], [q.x + X, q.y - Y, q.z], [q.x + X, q.y + Y, q.z], [q.x - X, q.y + Y, q.z]], [u, v, u + .5, v, u + .5, v + .25, u, v + .25]); own.push(0, 0, 1, 0, 1, 1, 0, 1); for (let k = 0; k < 4; k++) hue.push(...c); });
      const wall = made(at, uv, tri); wall.setAttribute('tone', new T.BufferAttribute(new Float32Array(hue), 3)); wall.setAttribute('own', new T.BufferAttribute(new Float32Array(own), 2)); it.holos = new T.Mesh(wall, mats.holo); it.holos.renderOrder = 5; scene.add(it.holos); news();
      const pos = [], seed = [], tone = [], rnd = chance(5); for (let i = 0; i < 80; i++) { pos.push(0, i < 50 ? 1.36 : .8, 0); seed.push(rnd(), rnd(), rnd(), -1); tone.push(.62, .88, 1); } b.signs.forEach(s => { const c = S.shade(s.color), [x, y, z] = b.steam[s.id]; for (let i = 0; i < 9; i++) { pos.push(x, y, z); seed.push(rnd(), rnd(), rnd(), b.ids.indexOf(s.id)); tone.push(...c); } });
      const g = new T.BufferGeometry(); for (const [n, l, k] of [['position', pos, 3], ['seed', seed, 4], ['tone', tone, 3]]) g.setAttribute(n, new T.BufferAttribute(new Float32Array(l), k)); it.dots = new T.Points(g, mats.dots); it.dots.frustumCulled = false; it.dots.renderOrder = 4; scene.add(it.dots);
      // The sun only looks at the town, as closely as it can.
      const c = sun.shadow.camera, eye = new T.Object3D(), v = new T.Vector3(), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; eye.position.copy(sun.position); eye.lookAt(0, 0, 0); eye.rotateY(PI); eye.updateMatrixWorld(); const back = eye.matrixWorld.clone().invert();
      for (const x of [-p.x, p.x]) for (const z of [p.top, p.low]) for (const y of [0, 7.4]) { v.set(x, y, z).applyMatrix4(back); [v.x, v.y, v.z].forEach((n, i) => { lo[i] = min(lo[i], n); hi[i] = max(hi[i], n); }); } c.left = lo[0]; c.right = hi[0]; c.bottom = lo[1]; c.top = hi[1]; c.near = -hi[2] - 1; c.far = -lo[2] + 1; c.updateProjectionMatrix(); R.shadowMap.needsUpdate = true;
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
      if (things) news(); if (folk) { folk.set(cast); if (still || was !== cast.map(c => c.key).join() && still) folk.settle(); paint(); } stale = true; ask();
    }
    function paint() {      // everybody's colours
      const c = new T.Color(), as = (hex, k = 1) => c.set(/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#2ee6ff').convertSRGBToLinear().multiplyScalar(k); folk.actors.forEach((a, i) => { it.body.setColorAt(i, as(a.color)); it.cap.setColorAt(i, as(a.color)); it.head.setColorAt(i, c.setRGB(1, 1, 1)); it.eyes.setColorAt(i, as(a.accent, 1.15)); for (let k = 0; k < 4; k++) it.limb.setColorAt(i * 4 + k, as(a.color, .8)); });
      ['#ffd23d', '#ff5d73', '#4fb4ff', '#f3f5fa'].forEach((h, i) => { for (let k = i; k < FLEET; k += 4) it.car.setColorAt(k, as(h)); it.shuttle.setColorAt(i, as(h)); for (let k = i + 4; k < 12; k += 4) it.shuttle.setColorAt(k, as(h)); it.boat.setColorAt(i, as(i === 2 ? '#ff9a3d' : h)); it.drone.setColorAt(i, as('#e8ecf6')); }); for (const k of ['body', 'cap', 'head', 'eyes', 'limb', 'car', 'shuttle', 'boat', 'drone']) if (it[k].instanceColor) it[k].instanceColor.needsUpdate = true;
    }

    /* ---------- everybody in their place, sixty times a second ---------- */
    const O = new T.Object3D(), M = new T.Matrix4(), HEAD = new T.Matrix4(), hold = (x, y, z, rx, ry, rz, s = 1) => { O.position.set(x, y, z); O.rotation.set(rx, ry, rz, 'YXZ'); O.scale.set(s, s, s); O.updateMatrix(); return O.matrix; }, SIZE = 1.32;
    const LIGHT = ['#3dff8a', '#ffc53d', '#ff4056'].map(h => new T.Color(h).convertSRGBToLinear());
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
      let autos = 0, buses = 0; for (const c of folk.cars) { const bus = c.kind === 'shuttle' && buses < 12; if (!bus && autos >= FLEET) continue; (bus ? it.shuttle : it.car).setMatrixAt(bus ? buses++ : autos++, hold(c.x, .015, c.z, 0, c.yaw, 0, max(.001, c.size * (bus ? .78 : .8)))); it.under.setMatrixAt(n++, hold(c.x, .03, c.z, 0, c.yaw, 0, (bus ? 1.6 : 1.3) * c.size)); }
      // Boats on the canal, and drones that fly from roof to roof. Where they are only depends on the time.
      const span = town.x * 2, boats = 3; for (let i = 0; i < boats; i++) { const dir = i % 2 ? -1 : 1, u = (t * (.021 + i * .003) + i * .37 + .2) % 1, x = (u - .5) * span * dir; it.boat.setMatrixAt(i, hold(x, -.36 + sin(t * 1.4 + i) * .015, town.canal.at + dir * .62, 0, dir * PI / 2, sin(t * 1.1 + i * 2) * .03, max(.001, clamp(min(u, 1 - u) * 22, 0, 1)))); }
      const pads = things.pads, fly = max(0, pads.length); for (let i = 0; i < fly; i++) { const T_ = 17, q = t / T_ + i * .43, k = floor(q), u = clamp((q - k - .22) / .72, 0, 1), e = u * u * (3 - 2 * u), a = pads[(k + i) % fly], b = pads[(k + i + 1) % fly], x = mix(a[0], b[0], e), z = mix(a[2], b[2], e) + sin(e * PI) * 1.6, y = mix(a[1], b[1], e) + sin(e * PI) * (2.4 + i * .5); it.drone.setMatrixAt(i, hold(x, y + .06, z, 0, atan2(b[0] - a[0], b[2] - a[2]), sin(e * PI * 2) * .2, 1.25)); }
      let sig = 0; for (const j of town.junctions) if (j.lights) for (const [sx, sz] of [[-1, -1], [1, 1], [1, -1], [-1, 1]]) { const say = still ? 'go' : folk.signal(j, sx === sz ? 'x' : 'z'), k = say === 'go' ? 0 : say === 'slow' ? 1 : 2, a = sx === sz ? PI / 2 : 0; it.signal.setMatrixAt(sig, hold(j.x + sx * (ROAD / 2 + .13), 1.13 + k * .15, j.z + sz * (ROAD / 2 + .13) + .07, 0, a, 0, 1.25)); it.signal.setColorAt(sig++, LIGHT[k]); }
      it.signal.count = sig; if (it.signal.instanceColor) it.signal.instanceColor.needsUpdate = true; it.boat.count = boats; it.drone.count = fly; it.shuttle.count = buses;
      it.body.count = it.head.count = it.cap.count = it.eyes.count = folk.actors.length; it.limb.count = folk.actors.length * 4; it.car.count = autos; it.under.count = n; for (const k of ['body', 'head', 'cap', 'eyes', 'limb', 'car', 'shuttle', 'boat', 'drone', 'signal', 'under']) it[k].instanceMatrix.needsUpdate = true;
      const f = focused && folk.actors.find(a => a.key === focused), r = mats.ring.uniforms; it.ring.visible = !!f && f.inside < .5; if (f) { it.ring.position.set(f.sx, .1, f.sz); r.uC.value.set(f.color); r.uA.value = .85 * (1 - f.inside); }
    }

    /* ---------- the camera ----------
       goal: where the town, a house or somebody walking wants it. me: how far the person watching has moved, turned, raised or
       zoomed it; eye follows me a little later, which takes the edges off every finger. */
    let W = 0, H = 0, inset = { top: 0, right: 0, bottom: 0, left: 0 }, zoom = 1, goal = null, sharp = 1, level = 0, told = '', tour = 0;
    const view = {}, me = { x: 0, z: 0, yaw: 0, tilt: 0, zoom: 1 }, eye = { ...me }, push = { x: 0, z: 0, yaw: 0 }, FAR = { yaw: 1.05, zoom: 7, out: .6 };      // out: how far away the whole city is in view
    const clear = {}, free = () => { clear.left = inset.left; clear.top = inset.top; clear.right = W - inset.right; clear.bottom = H - inset.bottom; return clear; }, room = () => { const a = free(); return [max(60, a.right - a.left), max(60, a.bottom - a.top)]; };
    function aim(jump) {
      if (!W || !town) return; const a = free(), [w, h] = room(), look = VIEW[town.tall ? 'tall' : 'wide'], pad = min(w, h) * .025 + 3, who = focused && folk.actors.find(x => x.key === focused), house = visited && town.places[visited];
      const near = (x, z, y0, y1, r) => [-1, 1].flatMap(s => [[x + s * r, y0, z + .8], [x + s * r, y1, z]]), to = { yaw: look.yaw, tilt: who || house ? .72 : look.tilt };
      const points = who ? near(who.inside > .5 && town.places[who.place] ? town.places[who.place].x : who.x, who.inside > .5 && town.places[who.place] ? town.places[who.place].z + 1.2 : who.z, -.6, 3.1, 2.7) : house ? near(house.x, house.z + .8, -.4, house.h + 1.9, 3) : outline(town);
      goal = { ...frame(points, { ...to, zoom, w: w - pad * 2, h: h - pad * 2 }), ...to, mx: a.left + w / 2, my: a.top + h / 2 }; if (!who) FAR.out = clamp(goal.far / frame(whole(town), { yaw: look.yaw, tilt: look.tilt, zoom, w: w - pad * 2, h: h - pad * 2 }).far, .3, .95); if (jump || still || !('x' in view)) Object.assign(view, goal);
    }
    // How far the city may be moved: until its edge is a little way in, whatever the zoom. [to the sides, up or down, and around which middle]
    const LIMIT = () => { const [w, h] = room(), ppu = zoom / view.far * me.zoom, k = max(town.x, town.z) * .06; return [max(k, town.x + 1 - w * .42 / ppu), max(k, town.z + 1 - h * .42 / ppu / sin(view.tilt)), town.cz - view.z]; }, inZ = (v, lz, mid) => lz < town.z * .07 ? 0 : clamp(v, mid - lz, mid + lz), inX = (v, lx) => clamp(v, -lx - view.x, lx - view.x);
    function look(dt) {
      if (focused) aim(); const r = still ? 1 : 1 - exp(-(focused ? 3.4 : 4.2) * dt); for (const k in goal) view[k] = mix(view[k], goal[k], r);
      if (!fingers.size) {      // let go: it glides on for a moment, and what went too far comes back
        const k = exp(-4.2 * dt); me.x += push.x * dt; me.z += push.z * dt; me.yaw += push.yaw * dt; push.x *= k; push.z *= k; push.yaw *= k; const [lx, lz, mid] = LIMIT(), to = (v, a) => still ? a : ease(v, a, 9, dt), back = (v, a, b) => to(v, clamp(v, a, b));
        me.x = to(me.x, inX(me.x, lx)); me.z = to(me.z, inZ(me.z, lz, mid)); me.yaw = back(me.yaw, -FAR.yaw, FAR.yaw); me.zoom = back(me.zoom, FAR.out, FAR.zoom); me.tilt = back(me.tilt, -.42, .34);
      }
      const q = still ? 1 : 1 - exp(-(fingers.size ? 26 : 13) * dt); for (const k in me) eye[k] = k === 'zoom' ? exp(mix(Math.log(eye.zoom), Math.log(me.zoom), q)) : mix(eye[k], me[k], q);
      const yaw = view.yaw + eye.yaw, tilt = clamp(view.tilt + eye.tilt, .36, 1.32), far = view.far / eye.zoom, x = view.x + eye.x, z = view.z + eye.z; view.now = { yaw, tilt, far, ppu: zoom / far };
      cam.position.set(x + sin(yaw) * cos(tilt) * far, view.y + sin(tilt) * far, z + cos(yaw) * cos(tilt) * far); cam.lookAt(x, view.y, z); cam.near = max(.5, far - 46); cam.far = far + 60; cam.setViewOffset(W, H, W / 2 - view.mx, H / 2 - view.my, W, H); cam.updateMatrixWorld();
      const s = moved() ? 'moved' : 'home'; if (s !== told) { told = s; onView(s === 'moved'); }
    }
    const moved = () => abs(me.x) + abs(me.z) > .4 || abs(me.yaw) > .06 || abs(me.tilt) > .06 || abs(me.zoom - 1) > .04;
    // px on the screen to the ground, as the camera stands now.
    function ground(dx, dy, ppu = view.now.ppu) { const { yaw, tilt } = view.now, u = dx / ppu, v = -dy / ppu / sin(tilt); return [u * cos(yaw) - v * sin(yaw), -u * sin(yaw) - v * cos(yaw)]; }
    function zoomTo(z, x, y) {      // what is under the finger stays there
      z = clamp(z, FAR.out * .86, FAR.zoom * 1.15); const b = canvas.getBoundingClientRect(), base = zoom / view.far, [ax, az] = ground(x - b.left - view.mx, y - b.top - view.my, base * me.zoom), [bx, bz] = ground(x - b.left - view.mx, y - b.top - view.my, base * z); me.x += ax - bx; me.z += az - bz; me.zoom = z;
      const [lx, lz, mid] = LIMIT(); me.x = inX(me.x, lx + 1.5); me.z = inZ(me.z, lz + 1.5, mid);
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
        const [x, z] = ground(dx, dy), [lx, lz, mid] = LIMIT(), soft = (v, d, l) => abs(v) > l && v * d > 0 ? d * max(.12, 1 - (abs(v) - l) / 3) * .6 : d; me.x -= soft(-me.x - view.x, x, lx); me.z -= soft(mid - me.z, z, lz); const k = min(1, ms / 40); push.x = mix(push.x, -x / ms * 1000, k); push.z = mix(push.z, -z / ms * 1000, k);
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
    function wheel(e) { if (!ready || !view.now || (abs(e.deltaX) > abs(e.deltaY) && !e.ctrlKey)) return; e.preventDefault(); zoomTo(clamp(me.zoom * exp(-clamp(e.deltaY * (e.deltaMode === 1 ? 16 : 1), -160, 160) * (e.ctrlKey ? .010 : .0018)), FAR.out, FAR.zoom), e.clientX, e.clientY); ask(); }
    const click = e => { const b = e.target.closest?.('.rlabel,.olabel'); if (!b || (ignore && e.detail)) { ignore = false; return; } for (const l of tags.values()) if (l.el === b) return pick({ who: folk.actors.find(a => a.key === l.key) }); for (const l of boards.values()) if (l.el === b) return pick({ place: l.id }); };
    const off = [], hear = (el, what, f, more) => { el.addEventListener(what, f, more); off.push(() => el.removeEventListener(what, f, more)); };
    for (const el of [canvas, labels]) { hear(el, 'pointerdown', down); hear(el, 'pointermove', move); hear(el, 'pointerup', up); hear(el, 'pointercancel', up); hear(el, 'wheel', wheel, { passive: false }); hear(el, 'contextmenu', e => e.preventDefault()); }
    hear(labels, 'click', click); canvas.style.touchAction = 'none';
    // Phones take the graphics away from a page now and then. Three.js puts its own things back; the shadow has to be drawn again.
    hear(canvas, 'webglcontextlost', e => { e.preventDefault(); lost = true; }); hear(canvas, 'webglcontextrestored', () => { lost = false; last = 0; sun.shadow.map?.dispose(); sun.shadow.map = null; R.shadowMap.needsUpdate = true; ask(); });
    document.fonts?.ready.then(() => { if (dead) return; stale = true; if (ready) { mats.sign.map?.dispose(); mats.sign.map = signboards(things.signs); mats.sign.needsUpdate = true; headlines = ''; news(); } ask(); });      // the signs are painted with the page's own letters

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
      if (!still) { now += dt; folk.step(dt); } U.uTime.value = still ? 2 : now; BUSY.fill(0); for (const a of folk.actors) if (a.doing === 'work' && a.errand) { const k = things.ids.indexOf(a.place); if (k >= 0) BUSY[k] = 1; } for (let k = 0; k < 8; k++) U.uBusy.value[k] = still ? BUSY[k] : ease(U.uBusy.value[k], BUSY[k], 2.5, dt); U.uBusy.value[7] = still ? 1 : sin(now * 3.4) > .2 ? 1.6 : -.7;      // the red lights on the roofs and the lighthouse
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
      zoom(by) { if (!ready) return; const a = free(), b = canvas.getBoundingClientRect(); zoomTo(clamp(me.zoom * by, FAR.out, FAR.zoom), b.left + (a.left + a.right) / 2, b.top + (a.top + a.bottom) / 2); ask(); },
      turn(by = PI / 6) { me.yaw = me.yaw + by > FAR.yaw + .01 ? -FAR.yaw : me.yaw + by; push.yaw = 0; ask(); },
      home, run(yes) { on = !!yes; last = 0; fingers.clear(); pinch = null; if (on || !frames) ask(); else { cancelAnimationFrame(raf); raf = 0; } }, resize() { if (size() && ready) settle(); ask(); },
      stats: () => ({ fps: still ? 0 : count.fps, dpr: sharp, ...drawn, frames, ms: +busy.toFixed(2), build: round(made.ms), longest: round(made.longest), robots: new Set(cast.map(c => c.id)).size, walkers: cast.length, offices: places.filter(p => p.office).length, places: places.length, plan: town ? town.tall ? 'tall' : 'wide' : '' }),
      view: () => ({ ...me, moved: moved() }), actors: () => (folk?.actors || []).map(a => ({ key: a.key, id: a.id, x: a.x + a.ox, z: a.z + a.oz, doing: a.doing, place: a.place, inside: a.inside, where: where(a, nameOf), thought: thought(a), at: a.sx === undefined ? null : (P.set(a.sx, .75, a.sz).project(cam), [(P.x + 1) * W / 2, (1 - P.y) * H / 2]) })),
      dispose() { if (dead) return; dead = true; cancelAnimationFrame(raf); off.forEach(f => f()); for (const l of [...tags.values(), ...boards.values()]) l.el.remove(); for (const m of Object.values(it)) m.geometry.dispose(); for (const m of props) m.dispose(); for (const k of Object.values(kit)) k.geometry.dispose(); mats.holo.uniforms.map.value?.dispose(); for (const m of Object.values(mats)) { m.map?.dispose(); m.dispose(); } sun.shadow.map?.dispose(); R.dispose(); canvas.style.cursor = ''; },
    };
  }
  function mount(canvas, opts) { try { return start(canvas, opts); } catch (e) { console.warn('The AI City can\u2019t be shown on this device:', e.message); return null; } }

  const City = { mount, build: (T, p) => build(T, shapes(T), p), plan, walkable, route, life, thought, where, frame, outline, whole, suits, untangle, signal, MARKS, COMPANY, VIEW, PLAZA, ROAD, BLOCK };
  if (typeof module === 'object' && module.exports) module.exports = City; else root.City = City;
})(globalThis);
