// The AI office: a miniature command floor at night, with each of Timothy's AIs as a small robot at its own desk.
// What a robot does comes from crew.js: it types while it works, waves under an amber beacon when it waits for
// Timothy, and dozes when there is nothing to do. It is one 3D scene on one canvas; the names are real buttons in a
// layer on top of it, so they can be reached with a keyboard and read out loud.
// Nothing is loaded: every shape, picture and shader is made here. Whatever comes once per robot is drawn in one go
// for all of them, which is what keeps this smooth on a phone.
// Who sits where, how the camera frames it and how a robot moves are plain sums, so tests/ can run them in Node too.
(root => {
  const MOST = 16;      // places the shaders have room for
  const { PI, sin, cos, abs, min, max, floor, round, sqrt, pow, exp, hypot, atan2 } = Math;
  const clamp = (v, a, b) => min(b, max(a, v)), mix = (a, b, t) => a + (b - a) * t;
  const ramp = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const ease = (now, goal, rate, dt) => goal + (now - goal) * exp(-rate * dt);
  const dice = n => { const s = sin(n * 127.1 + 311.7) * 43758.5453; return s - floor(s); };      // always the same throw for the same n
  const turned = a => a - 2 * PI * round(a / (2 * PI));

  /* ---------- who sits where ----------
     Lengths are in units of about one robot. A robot looks towards +z, and so do the people watching. */
  const DESK = .6, CHAIR = .33;      // heights of the desk top and the seat
  const PLACE = { wide: 1.78, high: 2.2, close: 1.3 };      // room for one robot with its desk: across, up and down in the picture, and from one row to the next at least

  // Robots in each row, front row first. Longer and shorter rows take turns, so everybody looks out between two in front.
  function rowsOf(n, r) {
    const out = Array(r).fill(floor(n / r)), extra = n % r;
    for (let i = 0; i < extra; i++) out[Math.ceil((i + .5) * r / extra) - 1]++;
    return out;
  }
  // How far each row moves aside, in places, so that nobody sits right behind somebody else.
  function stagger(rows) {
    let best;
    for (const start of [0, .25, .5, .75]) {
      const shift = rows.map((k, i) => { const off = start + i * .5 - (k % 2 ? 0 : .5); return off - round(off); });
      const across = max(...rows.map((k, i) => k + 2 * abs(shift[i])));
      if (!best || across < best.across - 1e-6) best = { shift, across };
    }
    return best;
  }
  // Seats for n robots when w x h px of the canvas are free: tall on a phone, wide on a desktop.
  function plan(n, w, h) {
    n = clamp(round(n) || 0, 0, MOST); w = max(w, 1); h = max(h, 1);
    let best = { rows: [], shift: [], across: 1, scale: 1 }, top = 0;
    for (let r = 1; r <= min(n, 7); r++) {
      const rows = rowsOf(n, r), { shift, across } = stagger(rows);
      const scale = min(w / (across * PLACE.wide + .3), h / (PLACE.high + (r - 1) * PLACE.close)), good = scale * (1 - .05 * (r - 1));      // a calmer picture beats a slightly bigger one
      if (good > top) { top = good; best = { rows, shift, across, scale }; }
    }
    const { rows, shift, across, scale } = best, r = rows.length;
    const pitch = clamp((w / scale - .3) / across, PLACE.wide, 2.15), rise = clamp((h / scale - PLACE.high) / max(1, r - 1), PLACE.close, 2.05);
    const tilt = mix(.53, .67, ramp(.7, 1.6, h / w));      // a tall picture is seen from a little higher up
    const deep = clamp((rise - .29 * rise * cos(tilt)) / sin(tilt), 1.8, 2.5), step = max(.16, (rise - deep * sin(tilt)) / cos(tilt)), bow = .036;
    const half = across * pitch / 2 + .1, middle = (r - 1) * deep / 2, seats = [], floors = [], spots = [];
    rows.forEach((k, i) => {
      const side = i % 2 ? -1 : 1;      // which side the screens of this row are on. They take turns, so no two of them share a gap
      const line = Array.from({ length: k }, (_, j) => (j - (k - 1) / 2 + shift[i]) * pitch - side * .10);
      if (!i) line.sort((a, b) => abs(a) - abs(b) || a - b);      // the first robot on the list gets the middle of the front row
      for (const x of line) seats.push({ x, y: i * step, z: middle - i * deep + bow * x * x, yaw: side * .25 - x * .05, side, row: i });
      floors.push({ y: i * step, front: middle - i * deep + EDGE });
      // Shorter rows leave some floor free at their ends: a place for a server rack or a plant.
      for (const s of [-1, 1]) {
        let free = half - max(...line.map(x => x * s)) - (s === side ? 1.12 : .88), x = half - .12;
        while (free > .55 && spots.length < 12) { spots.push({ x: s * (x - .25), y: i * step, z: middle - i * deep - .12 + bow * x * x, kind: spots.length % 2 ? 'plant' : 'rack', turn: -s * .22 }); free -= .62; x -= .62; }
      }
    });
    return { rows, seats, floors, spots, wide: half * 2, tall: PLACE.high + (r - 1) * rise, back: middle - (r - 1) * deep - .82, half, step, bow, tilt, scale, key: rows.join('-') };
  }
  const EDGE = 1.16;      // from a chair to the edge of its floor
  // Does everybody stay seated when w x h px are free now? A browser bar that slides away must not move ten desks: only a clearly bigger picture is worth that.
  const settled = (now, next, w, h) => { const size = p => min(w / p.wide, h / p.tall); return now.seats.length === next.seats.length && size(now) > size(next) * (now.key === next.key ? .72 : .8); };
  // The corners of one robot with its desk, its screen and its name, for the camera to keep in the picture, and those of the whole model.
  const NAME = { y: .40, z: .87 };
  const corners = (s, close) => [[s.x, s.y + 1.62, s.z], [s.x - .86, s.y + DESK, s.z + .2], [s.x + .86, s.y + DESK, s.z + .2], [s.x + s.side * 1.12, s.y + .7, s.z], [s.x + s.side * 1.12, s.y + 1.15, s.z], ...(close ? [[s.x, s.y + 1.75, s.z], [s.x, s.y + .1, s.z + .9]] : [[s.x, s.y + NAME.y, s.z + NAME.z, 44, 22]])];
  const outline = p => p.seats.flatMap(s => corners(s)).concat(p.seats.length ? [-1, 1].flatMap(s => { const z = p.floors[0].front + p.bow * p.half * p.half; return [[s * p.half, 0, z - .1], [s * p.half * .9, -.30, z - .1]]; }) : []);      // the front corners come furthest forward, because the floor is bent

  /* ---------- the camera ----------
     It looks at (x, y, z) from `far` away, turned by yaw and raised by tilt. This finds the place from which all points
     are in a w x h px area and as big as they can be, also while the camera sways a little. zoom: px per unit from one
     unit away. A point is [x, y, z, px, py]; px and py are pixels to keep free around it, because a label has a size in pixels. */
  function frame(points, { yaw = 0, tilt = .6, zoom, w, h, sway = 0 }) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const p of points) for (let k = 0; k < 3; k++) { lo[k] = min(lo[k], p[k]); hi[k] = max(hi[k], p[k]); }
    let [x, y, z] = lo.map((v, k) => (v + hi[k]) / 2), far = 40;
    const st = sin(tilt), ct = cos(tilt), cy = cos(yaw), sy = sin(yaw);
    for (let k = 0; k < 24; k++) {
      let l = 1e9, r = -1e9, b = 1e9, t = -1e9;
      for (const a of sway ? [yaw - sway, yaw, yaw + sway] : [yaw]) for (const p of points) {
        const c = cos(a), s = sin(a), dx = p[0] - x, dy = p[1] - y, dz = p[2] - z, size = zoom / max(1, far - (dx * s * ct + dy * st + dz * c * ct));
        const px = (dx * c - dz * s) * size, py = (dy * ct - (dx * s + dz * c) * st) * size, ex = p[3] || 0, ey = p[4] || 0;
        l = min(l, px - ex); r = max(r, px + ex); b = min(b, py - ey); t = max(t, py + ey);
      }
      const mx = (l + r) / 2 * far / zoom, my = (b + t) / 2 * far / zoom, grow = max((r - l) / w, (t - b) / h);
      x += cy * mx - sy * st * my; y += ct * my; z += -sy * mx - cy * st * my;
      far = clamp(far * grow, 4, 400);
      if (abs(grow - 1) < 1e-4 && abs(mx) + abs(my) < 1e-4) break;
    }
    return { x, y, z, far };
  }

  // Moves labels that would cover each other or stick out of the free area, no further than needed. x and y are their middles.
  function arrange(list, { left, top, right, bottom }, gap = 4) {
    for (let k = 0; k < 40; k++) {
      let clash = false;
      for (let i = 1; i < list.length; i++) for (let j = 0; j < i; j++) {
        const a = list[i], b = list[j], dx = (a.w + b.w) / 2 + gap - abs(a.x - b.x), dy = (a.h + b.h) / 2 + gap - abs(a.y - b.y);
        if (dx < .05 || dy < .05) continue;
        clash = true;
        if (dx < dy * 1.4) { const d = dx / 2 * (a.x < b.x ? -1 : 1); a.x += d; b.x -= d; } else { const d = dy / 2 * (a.y < b.y ? -1 : 1); a.y += d; b.y -= d; }
      }
      for (const a of list) { a.x = clamp(a.x, left + a.w / 2, max(left + a.w / 2, right - a.w / 2)); a.y = clamp(a.y, top + a.h / 2, max(top + a.h / 2, bottom - a.h / 2)); }
      if (!clash) return true;
    }
    return false;
  }

  /* ---------- how a robot moves ----------
     Worked out from the time alone: nothing to store, and every robot has its own rhythm through its seed. */
  // One moment of typing. The hands take turns; every few seconds they rest and the robot looks at its screen.
  // lx, rx: where on the keyboard, -1 to 1. ly, ry: how high the hand is, 0 to 1. lk, rk: a key that was just hit, 1 fading to 0.
  function typing(t, seed, out = {}) {
    const long = 6.6, T = t + seed * 53, k = floor(T / long), u = T - k * long, stop = 4.4 + dice(k + seed * 9) * .9;
    const look = ramp(stop, stop + .35, u) * (1 - ramp(long - .4, long, u)), rate = 4.6 + seed * 1.7;
    for (let h = 0; h < 2; h++) {
      const q = T * rate + h * .5, n = floor(q), f = q - n, was = dice((n - 1) * 1.7 + h * 37 + seed * 91) * 2 - 1, now = dice(n * 1.7 + h * 37 + seed * 91) * 2 - 1;
      const x = mix(was, now, ramp(0, .5, f)) * (1 - look), y = (f < .6 ? sin(PI * f / .6) : 0) * (1 - look), hit = (f < .6 ? 0 : 1 - (f - .6) / .4) * (1 - look);
      if (h) { out.rx = x; out.ry = y; out.rk = hit; } else { out.lx = x; out.ly = y; out.lk = hit; }
    }
    out.look = look; out.nod = (out.ly + out.ry) * .5;
    return out;
  }
  // Eyelids: 1 is open, 0 shut. A blink every few seconds, sometimes twice in a row. A drowsy robot takes its time over it.
  const shut = x => x > 0 && x < 1 ? sin(PI * x) : 0;
  function blink(t, seed, drowsy = 0) {
    const every = 3.7 + drowsy * 2.2, T = t + seed * 71, k = floor(T / every), long = mix(.17, 1.3, drowsy), u = (T - k * every - .2 - dice(k + seed * 5) * (every - long * 2.4 - .3)) / long;
    return 1 - min(1, 1.25 * max(shut(u), dice(k * 3 + seed) > .72 ? shut(u - 1.25) : 0));
  }
  // The raised hand: three waves, then it is held still for a moment. -1 to 1.
  function wave(t, seed) { const u = (t + seed * 11) % 3.9; return u < 1.9 ? sin(u / 1.9 * PI * 6) * sqrt(sin(u / 1.9 * PI)) : 0; }

  /* ---------- what each robot has with it ----------
     prop: the small hologram on its desk. show: what its screen shows while it works. top: how it carries its antennas. */
  const KIT = {
    jarvis: { prop: 'orb', show: 1, top: [0], halo: true },
    claude: { prop: 'blocks', show: 0, top: [-.17, .17] },
    chatgpt: { prop: 'gear', show: 0, top: [.2] },
    'real-estate-leads': { prop: 'house', show: 5, top: [0], wears: 'mic' },
    'marketplace-flipper': { prop: 'parcels', show: 5, top: [-.2] },
    'kalshi-forecaster': { prop: 'gauge', show: 4, top: [-.17, .17] },
    quant: { prop: 'surface', show: 3, top: [0] },
    'trade-research': { prop: 'candles', show: 2, top: [.2] },
    'sermon-builder': { prop: 'book', show: 6, top: [-.17, .17] },
    'ai-study-coach': { prop: 'cards', show: 7, top: [], wears: 'hat' },
  };
  const OTHER = { prop: 'crystal', show: 0, top: [0] }, WORN = ['hat', 'mic'];      // what somebody wears on the head: `wears` in the list above
  const WORD = { working: 'working', review: 'needs you', standby: 'standby' };
  // From what crew.js says about a robot to what it does here: types (work), turns to whoever is watching and waves (rev), dozes (neither), and whether its beacon turns (bea).
  const acts = r => ({ work: r.state === 'working' ? 1 : 0, rev: r.state === 'review' ? 1 : 0, bea: r.beacon || r.state === 'review' ? 1 : 0, word: WORD[r.state] || WORD.standby });

  /* ---------- shapes ----------
     A heap collects triangles: where they are, which way they face and what they are made of. One heap is one draw call. */
  function shapes(T) {
    const heap = () => ({ at: [], dir: [], paint: [], stuff: [], tri: [] });
    // m is a material from M below; dark: 1 is in the open, less is tucked away where little light comes.
    function put(h, x, y, z, a, b, c, m, dark = 1) {
      const l = hypot(a, b, c) || 1;
      h.at.push(x, y, z); h.dir.push(a / l, b / l, c / l); h.paint.push(m[0], m[1], m[2], dark); h.stuff.push(m[3], m[4], m[5], m[6]);
      return h.at.length / 3 - 1;
    }
    // A triangle, wound so that it faces the way its corners do. That way no shape has to think about it.
    function face(h, a, b, c) {
      const P = h.at, N = h.dir, x = P[a * 3], y = P[a * 3 + 1], z = P[a * 3 + 2], ux = P[b * 3] - x, uy = P[b * 3 + 1] - y, uz = P[b * 3 + 2] - z, vx = P[c * 3] - x, vy = P[c * 3 + 1] - y, vz = P[c * 3 + 2] - z;
      const s = (uy * vz - uz * vy) * (N[a * 3] + N[b * 3] + N[c * 3]) + (uz * vx - ux * vz) * (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) + (ux * vy - uy * vx) * (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]);
      if (s < 0) h.tri.push(a, c, b); else h.tri.push(a, b, c);
    }
    const quad = (h, a, b, c, d) => { face(h, a, b, c); face(h, a, c, d); };

    // A soft block: a ball pushed towards a box. e and f say how much (2 is an egg, 5 nearly a box), sideways and upwards.
    function blob(h, m, { w, h: t, d, e = 3, f = e, s = 8, x = 0, y = 0, z = 0, bend, dark }) {
      const D = [0, 0, 0], tiny = 2e-3, on = o => { const [X, Y, Z] = D, k = pow(pow(pow(abs(X), e) + pow(abs(Z), e), f / e) + pow(abs(Y), f), -1 / f); o[0] = X * k * w / 2; o[1] = Y * k * t / 2; o[2] = Z * k * d / 2; bend?.(o); };
      const p = [0, 0, 0], q = [0, 0, 0], r = [0, 0, 0], bent = i => { const a = i / s * 2 - 1; return Math.tan(mix(a, sin(a * PI / 2), .35) * PI / 4); };      // closer together where the surface turns
      for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
        const first = h.at.length / 3, U = (axis + 1) % 3, V = (axis + 2) % 3, go = (u, v, o) => { D[axis] = sign; D[U] = u; D[V] = v; on(o); };
        for (let i = 0; i <= s; i++) for (let j = 0; j <= s; j++) {
          const u = bent(i), v = bent(j); go(u, v, p); go(u + tiny, v, q); go(u, v + tiny, r);
          for (let k = 0; k < 3; k++) { q[k] -= p[k]; r[k] -= p[k]; }
          put(h, p[0] + x, p[1] + y, p[2] + z, (q[1] * r[2] - q[2] * r[1]) * sign, (q[2] * r[0] - q[0] * r[2]) * sign, (q[0] * r[1] - q[1] * r[0]) * sign, m, dark ? dark(p[0], p[1], p[2]) : 1);
        }
        for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) { const a = first + i * (s + 1) + j; quad(h, a, a + 1, a + s + 2, a + s + 1); }
      }
    }

    // Rounds the corners of a line of points. What else is in a point counts from there on, so it goes to the second half of the corner.
    function soft(line, r, k = 3, closed = false) {
      const n = line.length, out = [];
      line.forEach((p, i) => {
        if (!closed && (!i || i === n - 1)) return out.push(p);
        const a = line[(i + n - 1) % n], b = line[(i + 1) % n], la = hypot(a[0] - p[0], a[1] - p[1]), lb = hypot(b[0] - p[0], b[1] - p[1]);
        const ux = (a[0] - p[0]) / la, uy = (a[1] - p[1]) / la, vx = (b[0] - p[0]) / lb, vy = (b[1] - p[1]) / lb, cut = min(r, la * .48, lb * .48);
        if (ux * vx + uy * vy < -.97) return out.push(p);
        for (let j = 0; j <= k; j++) { const t = j / k, q = 1 - t; out.push([p[0] + cut * (q * q * ux + t * t * vx), p[1] + cut * (q * q * uy + t * t * vy), ...(j * 2 === k || j === (k + 1) / 2 ? p.slice(2) : [])]); }
      });
      return out;
    }
    // Turns a line [[radius, height, material?], ...] around the upright axis. A material counts from its point on.
    function lathe(h, m, line, { seg = 24, sx = 1, sz = 1, x = 0, y = 0, z = 0, dark } = {}) {
      const n = line.length, nor = line.slice(1).map((q, i) => { const p = line[i], l = hypot(q[0] - p[0], q[1] - p[1]) || 1e-9; return [(q[1] - p[1]) / l, (p[0] - q[0]) / l, l]; });
      for (let i = 0; i < n - 1; i++) {
        const a = nor[i], first = h.at.length / 3; m = line[i][2] || m;
        for (const end of [0, 1]) {
          const b = nor[end ? i + 1 : i - 1], one = b && a[0] * b[0] + a[1] * b[1] > .5, [r, up] = line[i + end];      // a real edge stays sharp
          const nr = one ? a[0] * a[2] + b[0] * b[2] : a[0], ny = one ? a[1] * a[2] + b[1] * b[2] : a[1];
          for (let k = 0; k <= seg; k++) { const g = k / seg * 2 * PI, c = cos(g), s = sin(g); put(h, x + s * r * sx, y + up, z + c * r * sz, s * nr / sx, ny, c * nr / sz, m, dark ? dark(up, r) : 1); }
        }
        for (let k = 0; k < seg; k++) quad(h, first + k, first + k + 1, first + seg + 2 + k, first + seg + 1 + k);
      }
    }

    // Outlines seen from above, as [x, z]. A bent bar between two radii with round ends; angle 0 is straight ahead.
    function band(r0, r1, a, k = 22, e = 6, from = -a) {
      const out = [], m = (r0 + r1) / 2, t = (r1 - r0) / 2, on = (g, r) => out.push([sin(g) * r, cos(g) * r]);
      for (let i = 0; i <= k; i++) on(mix(from, a, i / k), r1);
      for (let i = 1; i < e; i++) { const g = a + PI * i / e; out.push([sin(a) * m + sin(g) * t, cos(a) * m + cos(g) * t]); }
      for (let i = 0; i <= k; i++) on(mix(a, from, i / k), r0);
      for (let i = 1; i < e; i++) { const g = from + PI + PI * i / e; out.push([sin(from) * m + sin(g) * t, cos(from) * m + cos(g) * t]); }
      return out;
    }
    const plate = (w, d, r, k = 4) => soft([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]], r, k, true);
    // Which way is outwards at each point of an outline, and the outline moved that way by d.
    function sides(line) {
      const n = line.length, out = line.reduce((s, p, i) => { const q = line[(i + 1) % n]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) > 0 ? 1 : -1;
      return line.map((_, i) => { const a = line[(i + n - 1) % n], b = line[(i + 1) % n], x = b[1] - a[1], z = a[0] - b[0], l = hypot(x, z) || 1; return [x / l * out, z / l * out]; });
    }
    const grown = (line, d) => { const s = sides(line); return line.map((p, i) => [p[0] + s[i][0] * d, p[1] + s[i][1] * d]); };
    // An outline with thickness, from height y0 to y1, its top (and bottom) edge rounded by r. top: another material for the lid, or null for none.
    function slab(h, m, line, y0, y1, { r = 0, k = 3, top = m, under = false, dark } = {}) {
      const n = line.length, side = sides(line), rings = [];      // [how far in, height, slope outwards, slope up]
      if (r && under) for (let i = 0; i <= k; i++) { const g = PI / 2 * (i / k - 1); rings.push([r * (1 - cos(g)), y0 + r * (1 + sin(g)), cos(g), sin(g)]); } else rings.push([0, y0, 1, 0]);
      if (r) for (let i = 0; i <= k; i++) { const g = PI / 2 * i / k; rings.push([r * (1 - cos(g)), y1 - r * (1 - sin(g)), cos(g), sin(g)]); } else rings.push([0, y1, 1, 0]);
      const first = h.at.length / 3;
      for (const [cut, y, nr, ny] of rings) line.forEach((p, i) => put(h, p[0] - side[i][0] * cut, y, p[1] - side[i][1] * cut, side[i][0] * nr, ny, side[i][1] * nr, m, dark ? dark(p[0], y, p[1], 0) : 1));
      for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < n; i++) { const a = first + j * n + i, b = first + j * n + (i + 1) % n; quad(h, a, b, b + n, a + n); }
      const lid = (y, ny, m) => {
        const at = h.at.length / 3, flat = line.map((p, i) => new T.Vector2(p[0] - side[i][0] * r, p[1] - side[i][1] * r));
        for (const p of flat) put(h, p.x, y, p.y, 0, ny, 0, m, dark ? dark(p.x, y, p.y, ny) : 1);
        for (const [a, b, c] of T.ShapeUtils.triangulateShape(flat, [])) face(h, at + a, at + b, at + c);
      };
      if (top) lid(y1, 1, top);
      if (under) lid(y0, -1, m);
    }
    // A round bar along a line of points. r may change along the way.
    function tube(h, m, line, r, { sides = 8, closed = false } = {}) {
      const n = line.length, first = h.at.length / 3, up = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        const a = line[closed ? (i + n - 1) % n : max(0, i - 1)], b = line[closed ? (i + 1) % n : min(n - 1, i + 1)], p = line[i], l = hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
        const tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l, tz = (b[2] - a[2]) / l, R = typeof r === 'function' ? r(i / (n - 1)) : r;
        if (!i) up[abs(ty) < .9 ? 1 : 0] = 1;
        const d = up[0] * tx + up[1] * ty + up[2] * tz; up[0] -= d * tx; up[1] -= d * ty; up[2] -= d * tz; const k = hypot(...up) || 1; up[0] /= k; up[1] /= k; up[2] /= k;      // carried along, so the bar never twists
        const vx = ty * up[2] - tz * up[1], vy = tz * up[0] - tx * up[2], vz = tx * up[1] - ty * up[0];
        for (let j = 0; j < sides; j++) { const g = j / sides * 2 * PI, c = cos(g), s = sin(g), nx = up[0] * c + vx * s, ny = up[1] * c + vy * s, nz = up[2] * c + vz * s; put(h, p[0] + nx * R, p[1] + ny * R, p[2] + nz * R, nx, ny, nz, m); }
      }
      for (let i = 0; i < (closed ? n : n - 1); i++) for (let j = 0; j < sides; j++) { const a = first + i * sides, b = first + (i + 1) % n * sides, k = (j + 1) % sides; quad(h, a + j, a + k, b + k, b + j); }
    }
    // Moves everything that `fill` adds to the heap.
    const M4 = new T.Matrix4(), E = new T.Euler(), Q = new T.Quaternion(), A = new T.Vector3(), B = new T.Vector3();
    function placed(h, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1, order = 'YXZ' }, fill) {
      const from = h.at.length; fill(h);
      M4.compose(A.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, order)), B.set(s, s, s));
      for (let i = from; i < h.at.length; i += 3) {
        A.fromArray(h.at, i).applyMatrix4(M4); h.at[i] = A.x; h.at[i + 1] = A.y; h.at[i + 2] = A.z;
        A.fromArray(h.dir, i).applyQuaternion(Q); h.dir[i] = A.x; h.dir[i + 1] = A.y; h.dir[i + 2] = A.z;
      }
    }
    // Ready for WebGL. more: other lists that go with the points, { name: [list, numbers per point] }.
    function geometry(h, more = {}, g = new T.BufferGeometry()) {
      for (const [name, [list, n]] of Object.entries({ position: [h.at, 3], normal: [h.dir, 3], ...(h.paint?.length && { paint: [h.paint, 4], stuff: [h.stuff, 4] }), ...more })) g.setAttribute(name, new T.BufferAttribute(new Float32Array(list), n));
      g.setIndex(new T.BufferAttribute(new (h.at.length / 3 > 65535 ? Uint32Array : Uint16Array)(h.tri), 1));
      return g;
    }
    return { heap, put, face, quad, blob, soft, lathe, band, plate, grown, slab, tube, placed, geometry };
  }

  /* ---------- what things are made of ----------
     red, green, blue; how much of the robot's own colour; light it gives (below 0: amber); roughness; lacquer */
  const M = {
    shell: [.80, .82, .87, .07, 0, .42, 1],
    tint: [.95, .95, .95, 1, 0, .40, 1],
    glove: [.86, .88, .92, .16, 0, .45, .8],
    rubber: [.030, .033, .042, 0, 0, .58, .15],
    metal: [.12, .135, .165, 0, 0, .34, .5],
    glass: [.003, .004, .007, 0, 0, .10, 1],
    top: [.018, .023, .034, .16, 0, .20, .9],
    panel: [.026, .032, .047, .10, 0, .40, .35],
    neon: [.01, .01, .01, 1, 2.4, .5, 0],
    faint: [.01, .01, .01, 1, .8, .5, 0],
    amber: [.30, .16, .02, 0, -1, .25, 1],
    cloth: [.030, .032, .055, 0, 0, .8, 0],
  };
  const HEAD = { w: .74, h: .57, d: .6, e: 3.1, f: 2.7 };

  function parts({ heap, put, quad, blob, lathe, band, plate, slab, tube, placed }) {
    const both = f => { f(-1); f(1); };
    // An upright strip along an arc that is only ever seen from the front. low: how dark its lower edge is.
    const strip = (h, m, r, a, y0, y1, k, low = 1) => { let p, q; for (let i = 0; i <= k; i++) { const g = mix(-a, a, i / k), x = sin(g), z = cos(g), b = put(h, x * r, y0, z * r, x, 0, z, m, low), t = put(h, x * r, y1, z * r, x, 0, z, m); if (i) quad(h, p, b, t, q); p = b; q = t; } };
    return {
      // The desk bends around the robot, so it looks right from everywhere. The stool stands with it.
      desk() {
        const h = heap();
        slab(h, M.top, band(.455, .83, 1.2, 18, 6), DESK - .05, DESK, { r: .014, k: 2 });
        strip(h, M.neon, .834, 1.13, DESK - .037, DESK - .021, 18);
        strip(h, M.panel, .765, .98, .06, DESK - .05, 14, .3); strip(h, M.rubber, .742, .94, 0, .07, 10); strip(h, M.neon, .768, .86, .086, .098, 14);
        for (const g of [-.62, -.55, -.48, .48, .55, .62]) placed(h, { ry: g }, h => { const a = put(h, -.011, .20, .7665, 0, 0, 1, M.faint), b = put(h, .011, .20, .7665, 0, 0, 1, M.faint), c = put(h, .011, .42, .7665, 0, 0, 1, M.faint), d = put(h, -.011, .42, .7665, 0, 0, 1, M.faint); quad(h, a, b, c, d); });
        both(s => placed(h, { x: s * .605, y: DESK, z: .265 }, h => lathe(h, M.rubber, [[.092, -.002], [.084, .012], [.070, .014, M.neon], [.062, .014, M.rubber], [.054, .006], [0, .006]], { seg: 18 })));
        slab(h, M.rubber, band(.52, .70, .43, 10, 4), DESK, DESK + .014, { r: .005, k: 1 });
        placed(h, { x: -.462, y: DESK, z: .468, ry: -.9 }, h => {      // even robots like a mug on the desk
          lathe(h, M.shell, [[.033, 0], [.038, .006], [.038, .022, M.tint], [.038, .04, M.shell], [.038, .078], [.032, .078, M.rubber], [.031, .062], [0, .062]], { seg: 14 });
          tube(h, M.shell, [[.034, .062, 0], [.06, .06, 0], [.066, .038, 0], [.055, .018, 0], [.034, .018, 0]], .0065, { sides: 5 });
        });
        lathe(h, M.metal, [[.19, 0], [.186, .014], [.045, .03], [.032, .06], [.032, .24], [.06, .262, M.rubber], [.19, .272], [.207, .3], [.192, .326], [0, .33]], { seg: 14, dark: y => mix(.35, .7, y * 3) });
        return h;
      },
      // Sits on the stool: y 0 is the seat.
      body() {
        const h = heap();
        lathe(h, M.tint, [[.10, .004], [.17, .025], [.212, .075], [.228, .14], [.229, .185, M.rubber], [.2265, .205, M.shell], [.218, .262], [.197, .33], [.163, .388], [.122, .43], [.088, .45, M.rubber], [.078, .5]], { seg: 22, sx: 1.04, sz: .94, dark: y => mix(.55, 1, ramp(0, .12, y)) * mix(1, .4, ramp(.34, .47, y)) });
        both(s => blob(h, M.tint, { w: .13, h: .13, d: .13, e: 2, s: 3, x: s * .214, y: .335, z: .012 }));      // shoulders
        placed(h, { y: .285, z: .197, rx: PI / 2 - .22 }, h => lathe(h, M.metal, [[.084, -.02], [.084, .006], [.075, .014], [.064, .006]], { seg: 18 }));      // where the emblem goes
        return h;
      },
      // Its middle is 0. The ears belong to it; the visor and the coloured crown are painted on by the shader.
      head() {
        const h = heap();
        blob(h, M.shell, { ...HEAD, s: 10, bend: p => { p[0] *= 1 - .13 * p[1] / HEAD.h; }, dark: (x, y) => mix(.5, 1, ramp(-.3, -.12, y)) });      // a little wider at the bottom
        both(s => placed(h, { x: s * .365, y: -.02, rz: -s * PI / 2 }, h => lathe(h, M.tint, [[.112, -.05], [.112, .010], [.104, .027], [.088, .037], [.069, .041, M.neon], [.053, .041, M.rubber], [.045, .03], [0, .028]], { seg: 18 })));
        return h;
      },
      antenna() {
        const h = heap();
        lathe(h, M.rubber, [[.034, -.02], [.034, .008], [.02, .02], [.010, .03]], { seg: 8 });
        tube(h, M.metal, [[0, .02, 0], [0, .08, -.004], [0, .15, -.018]], .0095, { sides: 5 });
        blob(h, M.neon, { w: .068, h: .068, d: .068, e: 2, s: 3, y: .17, z: -.022 });
        return h;
      },
      // A mitten with stubby fingers, palm down, fingers towards +z, the wrist at 0. s: which side, for the thumb.
      hand(s) {
        const h = heap();
        blob(h, M.glove, { w: .115, h: .078, d: .12, e: 2.5, s: 3, z: .055 });
        for (const x of [-.037, 0, .037]) blob(h, M.glove, { w: .037, h: .04, d: .08, e: 2.2, s: 2, x, y: -.006, z: .118 - abs(x) * .25 });
        placed(h, { x: -s * .052, y: -.004, z: .05, ry: -s * .75 }, h => blob(h, M.glove, { w: .037, h: .04, d: .075, e: 2.2, s: 2, z: .02 }));
        return h;
      },
      // Bent by the shader: x and y are the way around, z the way along, and the direction holds how thick it is there.
      arm(rings = [[0, .056], [.14, .049], [.28, .045], [.4, .044], [.5, .043], [.6, .043], [.72, .043], [.82, .044], [.83, .058], [.87, .063], [.94, .062], [1, .045]], n = 8) {
        const h = heap();
        rings.forEach(([t, r]) => { for (let j = 0; j < n; j++) { const g = j / n * 2 * PI; put(h, cos(g), sin(g), t, 1, 0, 0, t > .825 ? M.tint : M.rubber); h.dir[h.dir.length - 3] = r; } });
        for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; h.tri.push(a, b, b + n, a, b + n, a + n); }
        return h;
      },
      lamp() { const h = heap(); lathe(h, M.rubber, [[.05, -.03], [.066, 0], [.066, .022], [.054, .026, M.amber], [.055, .06], [.048, .09], [.03, .112], [0, .12]], { seg: 14 }); return h; },
      hat() {
        const h = heap(), trim = M.tint;
        lathe(h, M.cloth, [[.285, .0], [.292, .07], [.25, .1]], { seg: 24, sz: .84, dark: () => .8 });
        placed(h, { ry: PI / 4 }, h => slab(h, M.cloth, plate(.66, .66, .02, 2), .095, .118, { r: .006, k: 1, under: true }));
        lathe(h, trim, [[.03, .118], [.026, .134], [0, .138]], { seg: 12 });
        tube(h, trim, [[0, .13, 0], [.16, .13, .06], [.33, .127, .12], [.352, .105, .13], [.355, .02, .132]], .009, { sides: 6 });
        lathe(h, trim, [[.012, .03], [.022, .012], [.03, -.06], [0, -.062]], { seg: 10, x: .355, z: .132 });
        return h;
      },
      // For the one who calls people all day.
      mic() {
        const h = heap();
        tube(h, M.rubber, [[.398, -.03, .02], [.408, -.10, .09], [.385, -.172, .19], [.325, -.205, .275], [.25, -.215, .325]], .0105, { sides: 6 });
        blob(h, M.neon, { w: .062, h: .044, d: .044, e: 2, s: 3, x: .235, y: -.215, z: .332 });
        return h;
      },
      // Simple stand-ins that throw the shadows. Nobody can see fingers in a shadow, and this way they cost next to nothing.
      shade: {
        desk() { const h = heap(); slab(h, M.top, band(.455, .83, 1.2, 9, 3), DESK - .05, DESK - .002, { under: true }); slab(h, M.top, band(.70, .765, .98, 7, 2), 0, DESK - .05, { under: true }); return h; },
        body() { const h = heap(); lathe(h, M.top, [[0, 0], [.2, .05], [.226, .17], [.2, .33], [.09, .45], [0, .5]], { seg: 10 }); return h; },
        head() { const h = heap(); blob(h, M.top, { ...HEAD, s: 4 }); return h; },
        hand() { const h = heap(); blob(h, M.top, { w: .12, h: .06, d: .19, e: 2.5, s: 2, z: .085 }); return h; },
        arm: () => parts({ heap, put }).arm([[0, .05], [.25, .044], [.5, .042], [.75, .044], [.88, .058], [1, .045]], 6),
      },
    };
  }

  /* ---------- holograms ----------
     The small thing over each desk that says what its robot does: bars of light and thin panes, in a box from -.5 to .5.
     Every point knows whose it is and how it moves, so all of them together are one draw call. */
  const HOW = { still: 0, turn: 1, wheel: 2, swing: 3, bob: 4, build: 5, page: 6, grow: 7, ripple: 8, blink: 9 }, WHOLE = { faces: 0, sways: 1, turns: 2 };
  function holograms(kits) {
    const h = { at: [], dir: [], look: [], mid: [], move: [], whose: [], tri: [] };
    let mid = [0, 0, 0], move = [0, 0, 0, 0], whose = [0, 0], where = 0;
    const put = (p, d, bright, white, pane) => { h.at.push(...p); h.dir.push(...d); h.look.push(bright, white, pane, where); h.mid.push(...mid); h.move.push(...move); h.whose.push(...whose); return h.at.length / 3 - 1; };
    // What `draw` adds moves by itself around a point.
    const part = (how, around, speed, phase, amount, draw) => { const keep = [mid, move]; mid = around; move = [HOW[how], speed, phase, amount]; draw(); [mid, move] = keep; };
    const bar = (a, b, r = .018, bright = 1, white = .25) => {
      const d = b.map((v, k) => v - a[k]), l = hypot(...d) || 1, o = abs(d[1]) / l < .9 ? [0, 1, 0] : [1, 0, 0], u = [d[1] * o[2] - d[2] * o[1], d[2] * o[0] - d[0] * o[2], d[0] * o[1] - d[1] * o[0]], n = hypot(...u), v = [(d[1] * u[2] - d[2] * u[1]) / l, (d[2] * u[0] - d[0] * u[2]) / l, (d[0] * u[1] - d[1] * u[0]) / l], at = h.at.length / 3;
      for (const p of [a, b]) for (const [s, t] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const w = u.map((x, k) => (x * s + v[k] * t) / n); put(p.map((x, k) => x + w[k] * r), w, bright, white, 0); }
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; h.tri.push(at + i, at + j, at + 4 + j, at + i, at + 4 + j, at + 4 + i); }
    };
    const path = (list, r, bright, white, closed) => { for (let i = 0; i < list.length - (closed ? 0 : 1); i++) bar(list[i], list[(i + 1) % list.length], r, bright, white); };
    const pane = (list, bright = .5, white = 0) => {
      const [a, b, c] = list, u = b.map((v, k) => v - a[k]), v = c.map((x, k) => x - a[k]), d = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = hypot(...d) || 1, at = h.at.length / 3;
      for (const p of list) put(p, d.map(x => x / l), bright, white, 1);
      for (let i = 2; i < list.length; i++) h.tri.push(at, at + i - 1, at + i);
    };
    const ring = (r, tube, n, at, bright, white, from = 0, to = 2 * PI) => path(Array.from({ length: n + 1 }, (_, i) => { const g = mix(from, to, i / n); return at(cos(g) * r, sin(g) * r); }), tube, bright, white);
    const box = (x, y, z, w, t, d, { r = .014, bright = 1, white = .2, fill = .5 } = {}) => {
      const c = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(([a, b, e]) => [x + a * w / 2, y + b * t / 2, z + e * d / 2]);
      for (const f of [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]]) pane(f.map(i => c[i]), fill);
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) bar(c[a], c[b], r, bright, white);
    };
    const flat = (x, y) => [x, y, 0], level = (x, z) => [x, 0, z];

    const draw = {
      // Jarvis: a core of light in a cage, with two rings around it.
      orb() {
        whose[1] = WHOLE.faces;
        const g = (1 + sqrt(5)) / 2, v = []; for (const a of [-1, 1]) for (const b of [-g, g]) v.push([0, a, b], [a, b, 0], [b, 0, a]);
        part('turn', [0, 0, 0], .8, 0, 0, () => { const p = v.map(q => q.map(x => x * .155)); for (let i = 0; i < 12; i++) for (let j = 0; j < i; j++) if (abs(hypot(...v[i].map((x, k) => x - v[j][k])) - 2) < .01) bar(p[i], p[j], .011, .8, .15); });
        part('turn', [0, 0, 0], -1.3, 0, 0, () => ring(.44, .012, 26, (a, b) => [a, b * .35, b * .93], 1, .35));
        part('wheel', [0, 0, 0], .9, 0, 0, () => ring(.5, .01, 20, flat, .8, .2, 0, 4.6));
        part('turn', [0, 0, 0], 2, 0, 0, () => box(0, 0, 0, .13, .13, .13, { r: .02, white: .9, fill: 1 }));
      },
      // Claude Max: blocks that build themselves up between two code brackets.
      blocks() {
        whose[1] = WHOLE.sways;
        for (const s of [-1, 1]) path([[s * .36, .3, 0], [s * .56, 0, 0], [s * .36, -.3, 0]], .034, 1, .55);
        box(-.115, -.24, 0, .21, .21, .21); box(.115, -.24, 0, .21, .21, .21, { fill: .9 });
        [[-.115, 0], [.115, 0], [0, .24]].forEach(([x, y], i) => part('build', [x, y, 0], .26, i * .13, .5, () => box(x, y, 0, .21, .21, .21, { fill: i === 1 ? .4 : .8 })));
      },
      // ChatGPT / Codex: a gear, and the prompt it is waiting at.
      gear() {
        whose[1] = WHOLE.faces;
        const n = 9, out = []; for (let i = 0; i < n; i++) for (const [a, r] of [[-.30, .385], [-.17, .5], [.17, .5], [.30, .385]]) { const g = (i + a) / n * 2 * PI; out.push([cos(g) * r, sin(g) * r, 0]); }
        part('wheel', [0, 0, 0], .55, 0, 0, () => { for (const z of [-.05, .05]) path(out.map(p => [p[0], p[1], z]), .014, z > 0 ? 1 : .45, .1, true); });
        ring(.29, .012, 26, flat, .7, .1);
        path([[-.14, .11, .02], [-.01, 0, .02], [-.14, -.11, .02]], .03, 1, .8);
        part('blink', [0, 0, 0], 1.3, 0, 0, () => bar([.03, -.12, .02], [.17, -.12, .02], .026, 1, .8));
      },
      // Real Estate Leads: a house with somebody home.
      house() {
        whose[1] = WHOLE.turns;
        const w = .30, d = .25, y0 = -.42, y1 = -.05, top = .3, over = .07;
        box(0, (y0 + y1) / 2, 0, w * 2, y1 - y0, d * 2, { fill: .55 });
        for (const s of [-1, 1]) {
          pane([[0, top, -d - over], [0, top, d + over], [s * (w + over), y1 - .05, d + over], [s * (w + over), y1 - .05, -d - over]], 1);
          path([[0, top, s * (d + over)], [w + over, y1 - .05, s * (d + over)]], .018, 1, .3); path([[0, top, s * (d + over)], [-w - over, y1 - .05, s * (d + over)]], .018, 1, .3);
          bar([s * (w + over), y1 - .05, -d - over], [s * (w + over), y1 - .05, d + over], .018, 1, .3);
          pane([[-w, y1, s * d], [w, y1, s * d], [0, top - .03, s * d]], .5);
          path([[-.07, y0, s * (d + .01)], [-.07, y0 + .22, s * (d + .01)], [.07, y0 + .22, s * (d + .01)], [.07, y0, s * (d + .01)]], .014, 1, .6);
          for (const x of [-.19, .19]) pane([[x - .06, -.27, s * (d + .012)], [x + .06, -.27, s * (d + .012)], [x + .06, -.15, s * (d + .012)], [x - .06, -.15, s * (d + .012)]], 3, .6);
        }
        bar([0, top, -d - over], [0, top, d + over], .02, 1, .4);
        box(.17, .27, -.08, .09, .22, .09, { fill: .8 });
      },
      // Marketplace Flipper: parcels, and a price tag that swings.
      parcels() {
        whose[1] = WHOLE.sways;
        const parcel = (x, y, z, w, t, d) => { box(x, y, z, w, t, d, { fill: .7 }); const f = d / 2 + z + .004, u = y + t / 2 + .004; pane([[x - .035, y - t / 2, f], [x + .035, y - t / 2, f], [x + .035, u, f], [x - .035, u, f]], 2.2, .5); pane([[x - .035, u, z - d / 2], [x + .035, u, z - d / 2], [x + .035, u, f], [x - .035, u, f]], 2.2, .5); };
        parcel(-.17, -.27, 0, .42, .30, .36); parcel(.24, -.31, .06, .28, .22, .26);
        part('bob', [0, 0, 0], 1.6, 0, .045, () => parcel(-.12, .10, -.02, .28, .24, .26));
        part('swing', [.3, .42, .1], 1.7, 0, .28, () => {
          const t = [[.3, .36, .1], [.4, .25, .1], [.4, -.02, .1], [.2, -.02, .1], [.2, .25, .1]];
          pane(t, 1.6, .2); path(t, .017, 1, .6, true); path([[.3, .42, .1], [.3, .30, .1]], .01, 1, .8); bar([.25, .13, .11], [.35, .13, .11], .015, 1, 1); bar([.25, .06, .11], [.32, .06, .11], .012, .8, .8);
        });
      },
      // Kalshi Forecaster: how likely is it? A dial with a needle.
      gauge() {
        whose[1] = WHOLE.faces;
        const y = -.2, on = (g, r) => [cos(g) * r, sin(g) * r + y, 0];
        ring(.47, .022, 12, (a, b) => [a, b + y, 0], .45, 0, PI * .55, PI); ring(.47, .03, 12, (a, b) => [a, b + y, 0], 1, .45, 0, PI * .5);
        for (let i = 0; i <= 10; i++) { const g = PI * i / 10; bar(on(g, .33), on(g, i % 5 ? .38 : .41), i % 5 ? .009 : .016, .9, .3); }
        part('swing', [0, y, 0], .9, 0, .75, () => { bar([0, y, .02], [0, y + .36, .02], .022, 1, .9); });
        part('turn', [0, y, 0], 0, 0, 0, () => ring(.055, .02, 10, (a, b) => [a, b + y, .02], 1, .8));
        bar([-.5, y - .12, 0], [.5, y - .12, 0], .012, .6, .2); bar([-.36, y - .21, 0], [-.12, y - .21, 0], .022, .5, 0); bar([.12, y - .21, 0], [.36, y - .21, 0], .022, 1, .7);
      },
      // Quant: a surface of numbers that never sits still.
      surface() {
        whose[1] = WHOLE.turns;
        const n = 6, at = (i, j) => { const x = i / n - .5, z = j / n - .5; return [x, .5 * exp(-9 * (x * x + z * z)) - .22, z]; };
        part('ripple', [0, 0, 0], 2.1, 0, .07, () => { for (let i = 0; i <= n; i++) for (let j = 0; j < n; j++) { bar(at(i, j), at(i, j + 1), .0095, 1, .25); bar(at(j, i), at(j + 1, i), .0095, .75, 0); } });
        path([[-.5, -.4, -.5], [.5, -.4, -.5], [.5, -.4, .5], [-.5, -.4, .5]], .012, .45, 0, true);
      },
      // Trade Research: candles going up and down, mostly up.
      candles() {
        whose[1] = WHOLE.sways;
        [[-.30, .22, 0], [-.16, .30, 1], [-.24, .20, 0], [-.05, .34, 1], [.02, .22, 1], [.0, .2, 0], [.12, .30, 1]].forEach(([y, t, up], i) => {
          const x = (i - 3) * .15;
          part('grow', [x, y, 0], 1.1 + dice(i) * .7, i * 1.9, .28, () => { box(x, y + t / 2 - .08, 0, .092, t, .092, { fill: up ? 2.2 : .3, white: up ? .5 : .05, r: .011 }); bar([x, y - .17, 0], [x, y - .08, 0], .011, 1, .3); bar([x, y + t - .08, 0], [x, y + t + .03, 0], .011, 1, .3); });
        });
        bar([-.53, -.5, 0], [.53, -.5, 0], .012, .6, .1);
      },
      // Sermon Builder: an open book, its light, and a page that turns.
      book() {
        whose[1] = WHOLE.faces;
        const leaf = (s, lift, bright) => {
          const p = [0, .16, .33, .5].map((x, i) => [s * x, [0, .075, .065, .02][i] + lift]);
          for (let i = 0; i < 3; i++) pane([[p[i][0], p[i][1] - .2, -.27], [p[i + 1][0], p[i + 1][1] - .2, -.27], [p[i + 1][0], p[i + 1][1] - .2, .27], [p[i][0], p[i][1] - .2, .27]], bright, .35);
          for (const z of [-.27, .27]) path(p.map(q => [q[0], q[1] - .2, z]), .015, 1, .5);
          bar([s * .5, p[3][1] - .2, -.27], [s * .5, p[3][1] - .2, .27], .015, 1, .5);
        };
        const tilt = () => { const from = h.at.length; return () => { for (let i = from; i < h.at.length; i += 3) for (const l of [h.at, h.dir]) { const y = l[i + 1], z = l[i + 2]; l[i + 1] = y * .82 - z * .57; l[i + 2] = y * .57 + z * .82; } }; }, done = tilt();
        leaf(-1, 0, 1.1); leaf(1, 0, 1.1); bar([0, -.2, -.28], [0, -.2, .28], .024, 1, .6);
        for (const s of [-1, 1]) for (let i = 0; i < 5; i++) bar([s * .10, -.115, -.17 + i * .085], [s * (i === 4 ? .26 : .40), -.115, -.17 + i * .085], .0085, .9, .8);
        done();
        part('page', [0, -.17, 0], .22, 0, 0, () => { const done = tilt(); leaf(1, .012, 1.3); done(); });
        for (let i = 0; i < 6; i++) { const g = i * 1.05, r = .13 + .05 * (i % 2); pane([[cos(g) * .05, -.12, sin(g) * .05], [cos(g + .6) * .05, -.12, sin(g + .6) * .05], [cos(g + .6) * r * 1.6, .5, sin(g + .6) * r * 1.6], [cos(g) * r * 1.6, .5, sin(g) * r * 1.6]], -.55, .3); }
      },
      // AI Study Coach: flash cards that turn over, one after the other.
      cards() {
        whose[1] = WHOLE.sways;
        [[-.31, -.05, -.1], [0, .06, 0], [.31, -.05, -.1]].forEach(([x, y, z], i) => part('turn', [x, y, z], .75, i * 1.3, 0, () => {
          const c = [[-.13, -.2], [.13, -.2], [.13, .2], [-.13, .2]].map(([a, b]) => [x + a, y + b, z]);
          pane(c, 1.1, .15); path(c, .016, 1, .4, true); ring(.045, .015, 9, (a, b) => [x + a, y + .06 + b, z], 1, .8); bar([x - .07, y - .07, z], [x + .07, y - .07, z], .012, .9, .5); bar([x - .07, y - .12, z], [x + .03, y - .12, z], .012, .7, .3);
        }));
      },
      // Anybody new on the board.
      crystal() {
        whose[1] = WHOLE.turns;
        const v = [[0, .46, 0], [.26, 0, 0], [0, 0, .26], [-.26, 0, 0], [0, 0, -.26], [0, -.46, 0]];
        for (let i = 1; i < 5; i++) { const j = i % 4 + 1; for (const e of [0, 5]) { pane([v[e], v[i], v[j]], 1); bar(v[e], v[i], .016, 1, .3); } bar(v[i], v[j], .016, 1, .3); }
        part('turn', [0, 0, 0], -1.6, 0, 0, () => ring(.46, .01, 22, level, .8, .1));
      },
    };
    kits.forEach((kit, i) => {
      whose = [i, 0]; where = 0; draw[kit.prop]();
      if (kit.halo) { where = 1; whose[1] = WHOLE.faces; const at = (a, b) => [a, .385, b]; ring(.40, .0075, 44, at, .75, .1); part('turn', [0, .385, 0], 1.1, 0, 0, () => { for (const g of [0, 2.1, 4.2]) ring(.40, .017, 7, at, 1, .8, g, g + .5); }); }
    });
    return h;
  }

  /* ---------- shaders ----------
     What a robot is doing goes to all shaders as a few numbers per seat. */
  const SCREEN = { x: .735, y: .905, z: .13, w: .80, h: .52, turn: .58, lean: .22, bow: .75 };      // the screen beside the robot: where, how big, turned and tilted how far; bow: how far around it bends
  const n = (v, d = 4) => v.toFixed(d);      // a number the way GLSL wants it
  const AMBER = 'vec3(1., .52, .06)', AMBER_ON_SCREEN = 'vec3(1., .761, .29)';
  const SEATS = `
    uniform vec4 uSeat[${MOST}];   // where: x, y, z, turn
    uniform vec4 uHue[${MOST}];    // its colour, and which side the screen is on
    uniform vec4 uLife[${MOST}];   // working, waiting for a review, beacon, light (less while somebody else is in focus)
    uniform vec4 uBeat[${MOST}];   // voice, angle of the beacon, its own clock (slow when it rests), its seed
    uniform vec4 uHead[${MOST}];   // middle of the head, and where it looks
    uniform float uTime;
    vec3 around(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }
    vec3 placed(vec3 p, vec4 s) { return s.xyz + around(p, s.w); }
  `;
  const NOISE = `
    float chance(float n) { return fract(sin(n * 12.9898 + 4.1414) * 43758.5453); }
    float swell(float x) { float i = floor(x), f = x - i; return mix(chance(i), chance(i + 1.), f * f * (3. - 2. * f)); }
  `;
  const INK = `
    float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
    float ink(float d) { float w = fwidth(d) * .8 + .0008; return 1. - smoothstep(-w, w, d); }      // a sharp edge at any size
    float line(float d, float w) { return ink(abs(d) - w); }
  `;

  // Everything solid shares one material: a lacquered surface that also catches the light of its own robot's screen
  // and beacon. Real lamps for ten desks would be far too slow, but each thing only ever sees its own desk.
  const SOLID = {
    vertexHead: `
      attribute vec4 paint, stuff;
      varying vec4 vPaint, vStuff; varying vec3 vWorld;
      #ifdef FLOOR
        attribute vec3 zone; varying vec3 vZone;
      #else
        attribute float seat; ${SEATS}
        varying vec4 vHue, vLamp; varying vec3 vScreen, vBeam; varying vec4 vTurn;
      #endif
      #ifdef HEAD
        uniform vec4 uEyes[${MOST}], uMood[${MOST}]; varying vec4 vFace, vEast, vNorth, vEyes;      // the mood rides along in the fourth numbers: some phones only take 15 of these
      #endif
      #ifdef ARM
        attribute vec3 from, over, to;
      #endif
    `,
    // An arm is a curve from the shoulder over the elbow to the wrist.
    armNormal: `
      float at = position.z, le = 1. - at;
      vec3 along = normalize((over - from) * le + (to - over) * at + vec3(0., 1e-5, 0.)), flank = normalize(cross(over - from, to - over) + vec3(1e-6, 0., 0.));
      vec3 objectNormal = flank * position.x + cross(along, flank) * position.y;`,
    armPoint: `vec3 transformed = from * le * le + over * 2. * le * at + to * at * at + objectNormal * normal.x;`,
    vertexTail: `
      vec4 spot = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        spot = instanceMatrix * spot;
      #endif
      vWorld = (modelMatrix * spot).xyz; vPaint = paint; vStuff = stuff;
      #ifdef FLOOR
        vZone = zone;
      #else
        int s = int(seat + .5); vec4 S = uSeat[s], hue = uHue[s], life = uLife[s], beat = uBeat[s]; float rest = max(0., 1. - life.x - life.y);
        vPaint.rgb *= mix(vec3(1.), hue.rgb, stuff.x);
        vHue = vec4(hue.rgb, life.w);
        vScreen = placed(vec3(hue.w * ${n(SCREEN.x)}, ${n(SCREEN.y)}, ${n(SCREEN.z)}), S);
        vBeam = mix(hue.rgb * (life.x * (.92 + .08 * sin(beat.z * 7.)) + rest * .16), ${AMBER} * .8, life.y);
        vTurn = vec4(around(vec3(0., 0., 1.), S.w - hue.w * ${n(SCREEN.turn)}).xz, beat.y, life.x + life.y * .8 + rest * (.42 + .2 * sin(uTime * 1.5 + beat.w * 6.)) + beat.x * .8);
        vLamp = vec4(uHead[s].xyz + vec3(0., .42, 0.), life.z);
      #endif
      #ifdef HEAD
        vEyes = uEyes[s]; vFace = vec4(position, uMood[s].x); vEast = vec4((viewMatrix * instanceMatrix[0]).xyz, uMood[s].y); vNorth = vec4((viewMatrix * instanceMatrix[1]).xyz, uMood[s].z);
      #endif`,
    fragmentHead: `
      varying vec4 vPaint, vStuff; varying vec3 vWorld; vec4 mine, kind; ${INK}      // mine, kind: what it is made of right here
      #ifdef FLOOR
        varying vec3 vZone; uniform vec2 uPlate; uniform float uFloor, uTime; ${NOISE}
      #else
        varying vec4 vHue, vLamp; varying vec3 vScreen, vBeam; varying vec4 vTurn;
      #endif
      #ifdef HEAD
        varying vec4 vFace, vEast, vNorth, vEyes; uniform float uTime; float glass;
        float visor(vec2 p) { return box(p + vec2(0., .006), vec2(.288, .172), .135); }
        // How far a point is from the light of one eye. e: open, smile, how far the lid hangs.
        float eye(vec2 p, vec3 e) {
          vec2 size = vec2(.043, .066 * max(e.x, .05)); float d = box(p, size, min(size.x, size.y) * .98);
          d = max(d, p.y - mix(.09, .004, e.z));
          return mix(d, max(d, .064 - length(p + vec2(0., .048))), e.y);
        }
      #endif
    `,
    // What the surface is. On a head: white in front, the robot's colour behind a seam, and the black glass of the visor.
    fragmentPaint: `
      mine = vPaint; kind = vStuff;
      #ifdef HEAD
        glass = 9.;
        if (abs(vStuff.x - .07) < .01) {      // the shell; the ears are something else
          float seam = vFace.z + .055 - vFace.y * .10; mine.rgb = mix(vHue.rgb * .95, mine.rgb, ink(-seam)); mine *= 1. - .85 * line(seam, .0035);
          if (vFace.z > .08) { glass = visor(vFace.xy); float in_ = ink(glass), gap = line(glass - .005, .005); mine = mix(mine * (1. - .8 * gap), vec4(.003, .004, .007, 1.), in_); kind = mix(kind, vec4(0., 0., .09, 1.), in_); }
        }
      #endif
      diffuseColor.rgb = mine.rgb;`,
    // The glass stands out a little: its edge catches the light like something cut and polished.
    fragmentNormal: `
      #ifdef HEAD
        if (glass < .02) { vec2 q = vFace.xy, g = vec2(visor(q + vec2(.002, 0.)), visor(q + vec2(0., .002))) - glass; normal = normalize(normal + (vEast.xyz * g.x + vNorth.xyz * g.y) * 420. * smoothstep(-.026, -.004, glass) * (1. - smoothstep(-.001, .001, glass))); geometryNormal = normal; }
      #endif`,
    // After the lamps: the screen as a soft light and as a mirror image, the beacon, and what glows by itself.
    fragmentGlow: `
      vec3 wn = inverseTransformDirection(geometry.normal, viewMatrix), look = normalize(vWorld - cameraPosition);
      #ifndef FLOOR
        reflectedLight.indirectDiffuse *= mine.a; reflectedLight.indirectSpecular *= mine.a; reflectedLight.directSpecular *= mine.a;
        vec3 gap = vScreen - vWorld, front = vec3(vTurn.x, 0., vTurn.y); float d2 = dot(gap, gap);
        reflectedLight.directDiffuse += diffuseColor.rgb * vBeam * max(dot(wn, gap) * inversesqrt(d2) * .75 + .25, 0.) * .5 / (.22 + d2 * 1.7);
        vec3 back = reflect(look, wn); float slope = dot(back, front), far = dot(gap, front) / (abs(slope) < .001 ? .001 : slope);
        vec3 hit = back * far - gap; float blur = (.02 + kind.z * .42) * (.35 + far);
        float seen = step(0., far) * (1. - smoothstep(-blur, blur, abs(dot(hit, vec3(front.z, 0., -front.x))) - ${n(SCREEN.w / 2)})) * (1. - smoothstep(-blur, blur, abs(hit.y) - ${n(SCREEN.h / 2)}));
        float edge = pow(1. - max(dot(-look, wn), 0.), 4.);
        reflectedLight.directSpecular += vBeam * seen * kind.w * (.10 + .7 * edge);
        vec3 up = vLamp.xyz - vWorld; float u2 = dot(up, up), sweep = pow(abs(dot(normalize(up.xz + 1e-4), vec2(sin(vTurn.z), cos(vTurn.z)))), 5.);
        reflectedLight.directDiffuse += diffuseColor.rgb * ${AMBER} * vLamp.w * max(dot(wn, up) * inversesqrt(u2) * .7 + .3, 0.) * (.3 + 1.7 * sweep) / (.16 + u2 * 1.6);
        totalEmissiveRadiance += kind.y >= 0. ? vHue.rgb * kind.y * vTurn.w : ${AMBER} * -kind.y * vLamp.w * (1.6 + 2.4 * pow(abs(dot(normalize(look.xz), vec2(sin(vTurn.z), cos(vTurn.z)))), 8.));
      #endif
      #ifdef HEAD
        if (glass < 0.) {
          vec3 mood = vec3(vFace.w, vEast.w, vNorth.w); vec2 f = vFace.xy, p = f - vEyes.xy * vec2(.05, .035), side = vec2(sign(p.x) * .115, .004); vec3 e = vec3(vEyes.z, vEyes.w, mood.x);
          float d = eye(p - side, e), core = ink(d), halo = exp(-max(d, 0.) * 26.);
          // While it talks, a small voice print under the eyes.
          float bars = floor(f.x / .026 + .5), tall = (.006 + mood.z * .05 * (.35 + .65 * abs(sin(uTime * 13. + bars * 2.1))) * (1. - abs(bars) / 5.)), voice = step(abs(bars), 4.) * ink(box(vec2(f.x - bars * .026, f.y + .105), vec2(.0075, tall), .007)) * smoothstep(0., .06, mood.z);
          vec3 shine = mix(vHue.rgb, vec3(1.), .30);
          totalEmissiveRadiance += (shine * core * 3.2 * (.93 + .07 * sin(f.y * 900.)) + vHue.rgb * halo * .34 + shine * voice * 2.4) * mood.y * smoothstep(0., -.02, glass);
        }
      #endif
      #ifdef FLOOR
        vec3 rim = mix(vec3(.027, .62, 1.), vec3(.62, .10, 1.), smoothstep(-2.4, 2.4, vWorld.x)); float x2 = vWorld.x * vWorld.x * uPlate.y;
        if (vZone.x > 90.) {      // things that stand around. The front of a rack is all little lights, and they are busy
          vec2 g = vZone.yz * vec2(8., 12.), c = floor(g), f = abs(fract(g) - .5); float id = c.x + c.y * 17. + vZone.x * 31., wide = step(.45, chance(c.y + vZone.x)), on = step(.42, chance(id + floor(uTime * (.8 + 3. * chance(id * 1.7)) + id)));
          float led = ink(max(f.x - mix(.16, .52, wide * step(c.x, 4.)), f.y - .11)); vec3 tone = chance(id * 3.3) > .90 ? vec3(1., .45, .08) : rim;
          totalEmissiveRadiance += kind.y * tone * led * (.10 + on * mix(1., .35, wide));
        } else totalEmissiveRadiance += rim * kind.y;
        if (vZone.x > 90.) {} else if (wn.y > .9) {
          // How far it is to the edges, round corners included, and to the step up to the next floor.
          float s = uPlate.x - abs(vWorld.x), f = vZone.x + x2 - vWorld.z, b = vWorld.z - vZone.y - x2 * vZone.z, near = min(f, b), d = min(s, near); vec2 c = .27 - vec2(s, near); if (min(c.x, c.y) > 0.) d = .27 - length(c);
          vec2 w = fwidth(vWorld.xz), g = abs(fract(vWorld.xz / .445 + .5) - .5) * .445, far = abs(fract(vWorld.xz / 1.78 + .5) - .5) * 1.78;
          vec2 fine = 1. - smoothstep(vec2(.5), vec2(1.5), g / w), wide = 1. - smoothstep(vec2(.5), vec2(1.5), far / w);
          totalEmissiveRadiance += rim * (max(fine.x, fine.y) * .014 + max(wide.x, wide.y) * .035 + exp(-d * 11.) * .16 + exp(-d * 2.6) * .035);
        } else totalEmissiveRadiance += rim * exp(-mine.a * 9.) * .30;
      #endif
    `,
  };

  // Everything made of light: [what moves its corners, what colours it]. They hand over ready-to-show colours, so neon stays neon.
  const HUE = 'vec3 hue(vec3 c) { return pow(c, vec3(.4545)); }';
  const LIGHT = {
    // The void around the model: almost black, with a breath of blue and violet behind it.
    sky: ['void main() { gl_Position = vec4(position.xy, 1., 1.); }', `
      uniform vec2 uSize, uMid;
      void main() {
        vec2 p = (gl_FragCoord.xy - uMid) / max(uSize.x, uSize.y);
        vec3 c = vec3(.008, .016, .039) + vec3(.010, .034, .070) * exp(-dot(p * vec2(1., 1.25), p * vec2(1., 1.25)) * 7.) + vec3(.040, .006, .060) * exp(-dot(p - vec2(.20, .16), p - vec2(.20, .16)) * 16.);
        gl_FragColor = vec4(c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 160., 1.);      // the noise keeps the dark from showing steps
      }`],
    // What falls on the floor around a desk: shade under it, light from it, its mark on the floor, the sweep of the beacon.
    pool: [`attribute float seat; ${SEATS} varying vec2 vAt; varying vec4 vLife, vBeat; varying vec3 vHue; varying vec2 vSeat; ${HUE}
      void main() {
        int s = int(seat + .5); vec4 S = uSeat[s]; vec3 p = position * 1.7; vAt = p.xz; vLife = uLife[s]; vBeat = uBeat[s]; vHue = hue(uHue[s].rgb); vSeat = S.xw;
        gl_Position = projectionMatrix * viewMatrix * vec4(S.xyz + p + vec3(0., .004, 0.), 1.);
      }`, `varying vec2 vAt; varying vec4 vLife, vBeat; varying vec3 vHue; varying vec2 vSeat; uniform float uTime; uniform vec2 uPlate; ${INK}
      void main() {
        float edge = min(${n(EDGE - .012)} + uPlate.y * vAt.x * (2. * vSeat.x + vAt.x) - vAt.y, uPlate.x - .012 - abs(vSeat.x + vAt.x));      // to the edge of the floor, which bends like the rows do
        float r = length(vAt), a = atan(vAt.x, vAt.y), b = a - vSeat.y; b -= 6.28318 * floor(b / 6.28318 + .5);
        float rest = max(0., 1. - vLife.x - vLife.y), power = vLife.x + vLife.y * .55 + rest * .34, front = smoothstep(1.35, .8, abs(b));
        vec3 c = vHue * power * (exp(-r * r * 1.3) * .16 + front * exp(-abs(r - .79) * 8.) * .42);
        c += vHue * (.2 + .3 * power) * (line(r - 1.04, .0045) * step(.16, abs(fract(a * 1.9099) - .5)) * .8 + line(r - 1.09, .012) * smoothstep(.06, .04, abs(fract(a * 1.9099) - .5)));
        float sweep = pow(abs(cos(a - vBeat.y)), 26.) * smoothstep(.15, .5, r) * exp(-r * 1.15), wave = fract(uTime * .45 + vBeat.w), ring = exp(-pow((r - .85 - wave * .6) * 22., 2.)) * (1. - wave);
        c += ${AMBER_ON_SCREEN} * vLife.z * (sweep * 1.1 + exp(-r * r * 1.8) * .20 + ring * .5);
        gl_FragColor = vec4(c * vLife.w, .82 * smoothstep(1.12, .35, r)) * smoothstep(0., .02, edge) * smoothstep(1.7, 1.2, r);
      }`],
    // The light the model throws on whatever it floats above.
    under: ['varying vec2 vAt; void main() { vAt = (modelMatrix * vec4(position, 1.)).xz; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }', `
      uniform vec4 uBase; varying vec2 vAt; ${INK}
      void main() {
        vec2 p = vAt; float x = min(abs(p.x), uBase.x), f = uBase.y + uBase.w * x * x, d = box(p - vec2(0., (f + uBase.z) / 2.), vec2(uBase.x, (f - uBase.z) / 2.), .3), out_ = max(d, 0.);
        gl_FragColor = vec4(mix(vec3(.05, .50, 1.), vec3(.58, .12, 1.), smoothstep(-2.4, 2.4, p.x)) * (exp(-out_ * 1.6) * .17 + exp(-out_ * 7.) * .16) * exp(min(d, 0.) * 4.) * smoothstep(2.6, 1.6, d), 0.);
      }`],
    // The bloom of the neon lines along the floors.
    rim: ['attribute float much; varying float vMuch, vX; void main() { vMuch = much; vX = position.x; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }', `
      varying float vMuch, vX;
      void main() { gl_FragColor = vec4(mix(vec3(.14, .74, 1.), vec3(.72, .24, 1.), smoothstep(-2.4, 2.4, vX)) * vMuch * vMuch * .5, 0.); }`],
    keys: [`attribute float seat; ${SEATS} uniform vec4 uKeys[${MOST}]; varying vec4 vKeys, vLife; varying vec3 vHue; varying vec2 vUv; varying float vSeed; ${HUE}
      void main() { int s = int(seat + .5); vUv = uv; vKeys = uKeys[s]; vLife = uLife[s]; vSeed = uBeat[s].w; vHue = hue(uHue[s].rgb); gl_Position = projectionMatrix * viewMatrix * vec4(placed(position, uSeat[s]), 1.); }`, `
      varying vec4 vKeys, vLife; varying vec3 vHue; varying vec2 vUv; varying float vSeed; uniform float uTime; ${NOISE}
      void main() {
        vec2 g = vUv * vec2(14., 4.), f = abs(fract(g) - .5), w = fwidth(g); float key = (1. - smoothstep(.36 - w.x, .36 + w.x, f.x)) * (1. - smoothstep(.34 - w.y, .34 + w.y, f.y)), id = floor(g.x) + floor(g.y) * 31. + vSeed * 97.;
        float hit = vKeys.y * exp(-pow((vUv.x - vKeys.x) * 13., 2.)) + vKeys.w * exp(-pow((vUv.x - vKeys.z) * 13., 2.));
        float lit = (.16 + .20 * chance(id)) * (.35 + vLife.x) + vLife.x * (hit * 1.3 + .5 * step(.93, chance(id + floor(uTime * 7.))));
        gl_FragColor = vec4((vHue * lit + vec3(1.) * hit * .45 * vLife.x) * key * vLife.w, 0.);
      }`],
    // The light on a robot's chest, with the sign of its job in it. Jarvis has a ring of light there instead.
    badge: [`attribute float seat, sign; ${SEATS} varying vec2 vUv, vTile; varying vec3 vHue; varying float vPower, vLit; ${HUE}
      void main() {
        int s = int(seat + .5); vUv = uv; float i = floor(sign + .5); vTile = i < .5 ? vec2(-1.) : vec2(mod(i, 4.), 3. - floor(i / 4.)); vHue = hue(uHue[s].rgb); vLit = uLife[s].w; float rest = max(0., 1. - uLife[s].x - uLife[s].y);
        vPower = 1. - rest * (.62 - .22 * sin(uTime * 1.5 + uBeat[s].w * 6.)) + uBeat[s].x * .5;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.);
      }`, `uniform sampler2D uSigns; uniform float uTime; varying vec2 vUv, vTile; varying vec3 vHue; varying float vPower, vLit; ${INK}
      void main() {
        vec2 p = vUv * 2. - 1.; float r = length(p); if (r > 1.) discard; vec3 c;
        if (vTile.x < -.5) { float a = atan(p.y, p.x) + uTime * .5; c = mix(vHue, vec3(1.), .55) * (line(r - .66, .17) * (.35 + .65 * smoothstep(.05, .09, abs(fract(a * 1.2732) - .5) - .02)) + ink(r - .27) * 1.1) + vHue * .30; }
        else { float i = texture2D(uSigns, (vTile + vUv * .92 + .04) / 4.).r; c = vHue * (.40 + .35 * (1. - r)) + mix(vHue, vec3(1.), .85) * i; }
        gl_FragColor = vec4(c * vPower * vLit, 1.);
      }`],
    // The screens. Working: whatever the job looks like. Resting: a slow line. Waiting: one amber card that stands still.
    screen: [`attribute float seat, show; ${SEATS} varying vec2 vUv; varying vec4 vLife, vBeat; varying vec3 vHue; varying float vShow; ${HUE}
      void main() {
        int s = int(seat + .5); float side = uHue[s].w, bend = position.x * ${n(SCREEN.bow)}, r = ${n(SCREEN.w / SCREEN.bow)};
        vec3 p = around(vec3(sin(bend) * r, (position.y - .5) * ${n(SCREEN.h * Math.cos(SCREEN.lean))}, (1. - cos(bend)) * r - (position.y - .5) * ${n(SCREEN.h * Math.sin(SCREEN.lean))}), -side * ${n(SCREEN.turn)}) + vec3(side * ${n(SCREEN.x)}, ${n(SCREEN.y)} + sin(uTime * .9 + uBeat[s].w * 40.) * .006, ${n(SCREEN.z)});
        vUv = uv; vShow = show; vLife = uLife[s]; vBeat = uBeat[s]; vHue = hue(uHue[s].rgb); gl_Position = projectionMatrix * viewMatrix * vec4(placed(p, uSeat[s]), 1.);
      }`, `varying vec2 vUv; varying vec4 vLife, vBeat; varying vec3 vHue; varying float vShow; uniform float uTime; const float A = ${n(SCREEN.w / SCREEN.h)}; ${NOISE} ${INK}
      // Each of these gives (how bright, how white) at p, with 0 in the middle and heights from -.5 to .5.
      vec2 code(vec2 p, float t) {      // the newest line is at the bottom and still being written
        float s = smoothstep(0., .35, fract(t)), y = (p.y + .42) / .1 + 1. - s, k = floor(y), f = (y - k - .5) * .1, id = floor(t) - k, x = p.x + A * .5 - .10 - floor(chance(id * 1.7) * 3.4) * .085;
        float w = fwidth(p.x) * .8, row = ink(abs(f) - .021), at = 0., lit = 0., white = 0., typed = k < .5 ? fract(t) * 1.25 : 9.;
        for (int i = 0; i < 4; i++) {
          float j = float(i), wide = .07 + .22 * chance(id * 3.1 + j * 7.7), on = row * smoothstep(-w, w, x - at) * (1. - smoothstep(-w, w, x - min(at + wide, typed)));
          lit += on * (.55 + .45 * chance(id + j)); white += on * step(.6, chance(id * 5.3 + j * 2.9)) * .8; at += wide + .045; if (chance(id * 9.1 + j) > .82) break;
        }
        if (k < .5) lit += ink(box(vec2(x - min(at, typed) - .03, f), vec2(.016, .036), 0.)) * step(.4, fract(t * 4.));
        return vec2(lit, white) * step(p.y, .33);
      }
      vec2 pulse(vec2 p, float t) {      // a voice in a ring
        p.y += .04; float r = length(p), a = atan(p.y, p.x), loud = .35 + .65 * swell(t * 2.3), wave = sin(a * 5. + t * 3.) * .5 + sin(a * 9. - t * 4.) * .5;
        float i = floor(p.x / .055 + .5), tall = (.02 + .13 * swell(i * 1.3 + t * 4.) * loud), bars = step(.34, abs(p.x)) * step(abs(p.x), A * .5 - .08) * ink(box(vec2(p.x - i * .055, p.y), vec2(.013, tall), .012));
        return vec2(line(r - .30, .006) * step(.10, abs(fract(a * .4775 + t * .12) - .5)) + line(r - .19 - wave * .05 * loud, .010) + ink(r - .055 - .03 * loud) + bars * .8, ink(r - .055 - .03 * loud) * .8 + .15);
      }
      float price(float i) { return (swell(i * .33) + swell(i * .9) * .35) * .55 - .42; }
      vec2 candles(vec2 p, float t) {
        float x = p.x * 9. + t * .55, i = floor(x), f = (x - i - .5) / 9., a = price(i), b = price(i + 1.), lo = min(a, b), hi = max(a, b);
        float body = ink(box(vec2(f, p.y - (lo + hi) * .5), vec2(.034, (hi - lo) * .5 + .012), .006)), wick = ink(box(vec2(f, p.y - (lo + hi) * .5), vec2(.005, (hi - lo) * .5 + .04 + .06 * chance(i)), .004));
        return vec2(max(body * (b > a ? 1. : .5), wick * .8) + line(p.y - price(t * .55 + 4.5), .003) * .4, body * step(a, b) * .7);
      }
      vec2 graph(vec2 p, float t) {
        float x = p.x + t * .16, y = (swell(x * 3.1) + .4 * swell(x * 8.3)) * .5 - .38, e = .01, slope = ((swell((x + e) * 3.1) + .4 * swell((x + e) * 8.3)) * .5 - .38 - y) / e, d = (p.y - y) / sqrt(1. + slope * slope);
        float grid = max(line(fract(x * 4.) / 4. - .125, .0015), line(fract((p.y + .5) * 5.) / 5. - .1, .0015)) * .22, y2 = swell(x * 2.2 + 40.) * .5 - .34;
        return vec2(line(d, .010) + step(p.y, y) * (.10 + .30 * smoothstep(-.45, .3, p.y)) + grid + line(p.y - y2, .005) * step(.5, fract(p.x * 18.)) * .6, line(d, .010) * .6);
      }
      vec2 odds(vec2 p, float t) {      // how likely is each of them
        float y = (p.y + .40) / .145, k = floor(y), f = (y - k - .5) * .145, s = t * .4 + k * .37, v = mix(chance(k * 5.1 + floor(s)), chance(k * 5.1 + floor(s) + 1.), smoothstep(0., .4, fract(s))) * .8 + .12, x = (p.x + A * .5 - .10) / (A - .20);
        float in_ = step(0., k) * step(k, 4.) * step(0., x) * step(x, 1.);
        return vec2(ink(abs(f) - .036) * in_ * (.16 + .8 * step(x, v)) + line(x - .5, .003) * .5 * step(-.42, p.y) * step(p.y, .34), ink(abs(f) - .036) * in_ * step(x, v) * step(.55, v) * .55);
      }
      vec2 offers(vec2 p, float t) {      // little cards, one after the other is looked at
        vec2 size = vec2((A - .16) / 3., .37), q = (p + vec2(A * .5 - .08, .42)) / size, id = floor(q), f = (q - id - .5) * size; float i = id.x + id.y * 3., in_ = step(0., q.x) * step(q.x, 3.) * step(0., q.y) * step(q.y, 2.), pick = step(abs(i - floor(mod(t * .8, 6.))), .1);
        float card = box(f, size * .5 - .022, .02), photo = ink(box(f - vec2(0., .055), vec2(size.x * .5 - .05, .075), .012)), text = ink(box(f + vec2(.03, .075), vec2(.085 + .03 * chance(i), .011), .008)) + ink(box(f + vec2(.06, .115), vec2(.055, .009), .008)) * .7;
        return vec2(line(card, .004) * (.5 + pick) + photo * (.28 + .4 * chance(i * 3.7) + pick * .3) + text + ink(card) * pick * .15, pick * .5 * line(card, .004) + text * .6) * in_;
      }
      vec2 page(vec2 p, float t) {      // a text that is being written, paragraph after paragraph
        float s = smoothstep(0., .3, fract(t)), y = (p.y + .42) / .082 + 1. - s, k = floor(y), f = (y - k - .5) * .082, id = floor(t) - k, last = step(.70, chance(id * 2.3)), first = step(.70, chance((id - 1.) * 2.3)), x = p.x + A * .5 - .14 - first * .05;
        float wide = (A - .28 - first * .05) * mix(1., .35 + .3 * chance(id), last), on = ink(abs(f) - .014) * step(0., x) * step(x, k < .5 ? min(wide, fract(t) * 1.4) : wide);
        return vec2(on * .8 + line(p.x + A * .5 - .09, .005) * .5 * step(-.42, p.y) * step(p.y, .33), on * .55) * step(p.y, .33);
      }
      vec2 quiz(vec2 p, float t) {      // a question with three answers, and how far you are
        vec2 c = p - vec2(-A * .5 + .29, -.05); float r = length(c), a = fract(atan(c.x, c.y) / 6.28318 + 1.), done = fract(t * .07), pick = floor(mod(t * .5, 3.)), k = floor((p.y + .34) / .2), f = (p.y + .34) - (k + .5) * .2, x = p.x - .16;
        float in_ = step(0., k) * step(k, 2.), row = box(vec2(x - .08, f), vec2(.31, .072), .03), on = step(abs(k - pick), .1);
        return vec2(line(r - .165, .018) * (.2 + .8 * step(a, done)) + ink(r - .06) * .6 + in_ * (line(row, .004) * .7 + ink(row) * on * .35 + ink(box(vec2(x - .03 - .02 * k, f), vec2(.13 + .02 * k, .013), .01)) * (.5 + .5 * on) + ink(length(vec2(x + .16, f)) - .022) * (.4 + .6 * on)), in_ * on * .6);
      }
      vec2 dream(vec2 p, float t) { float y = sin(p.x * 4.2 + t * 1.1) * .07 + sin(p.x * 2.1 - t * .7) * .07; return vec2(line(p.y - y, .006) + line(p.y - y * .6 - .02, .003) * .5 + ink(length(p - vec2(sin(t * .35) * (A * .5 - .2), sin(t * .35) * .02 + .0)) - .016) * .0, .1); }
      void main() {
        vec2 p = (vUv - .5) * vec2(A, 1.); float t = vBeat.z, rest = max(0., 1. - vLife.x - vLife.y), pane = box(p, vec2(A, 1.) * .5 - .012, .055), in_ = ink(pane); if (in_ < .01) discard;
        vec2 c = vec2(0.); vec3 h = vHue;
        if (vLife.x > .01) {
          float u = t * 1.35;
          if (vShow < .5) c = code(p, u); else if (vShow < 1.5) c = pulse(p, t); else if (vShow < 2.5) c = candles(p, t); else if (vShow < 3.5) c = graph(p, t); else if (vShow < 4.5) c = odds(p, t); else if (vShow < 5.5) c = offers(p, t); else if (vShow < 6.5) c = page(p, u * .7); else c = quiz(p, t);
          c.x += (ink(length(p - vec2(-A * .5 + .085, .41)) - .014) + ink(box(p - vec2(-A * .5 + .23, .41), vec2(.09, .012), .01)) * .7 + line(p.y - .355, .0025) * .5) ;
        }
        vec2 d = rest > .01 ? dream(p, t * 2.4) : vec2(0.);
        float scan = .94 + .06 * sin(p.y * 180.) + .10 * exp(-pow((fract(uTime * .11 + vBeat.w) * 1.6 - .8 - p.y) * 7., 2.));
        vec3 glow = (h * (.10 + .10 * vUv.y) + mix(h, vec3(1.), clamp(c.y, 0., .8)) * c.x * scan) * vLife.x + (h * .055 + h * d.x * .55) * rest;
        // The amber card: something here needs an answer.
        vec3 amber = ${AMBER_ON_SCREEN}; float card = box(p, vec2(A * .5 - .09, .37), .06), mark = ink(box(p - vec2(-.30, .045), vec2(.034, .135), .03)) + ink(length(p - vec2(-.30, -.175)) - .042), words = ink(box(p - vec2(.13, .12), vec2(.24, .026), .02)) + ink(box(p - vec2(.13, .01), vec2(.24, .018), .016)) * .7 + ink(box(p - vec2(.05, -.10), vec2(.16, .018), .016)) * .7;
        glow += vLife.y * amber * (.08 + ink(card) * .26 + line(card, .010) * 1. + (mark + words) * 1.);
        float rimline = line(pane + .008, .006) + ink(-pane - .10) * 0.; glow += mix(h, amber, vLife.y) * rimline * (.75 * vLife.x + .9 * vLife.y + .30 * rest);
        gl_FragColor = vec4(glow * in_ * vLife.w, .42 * in_);
      }`],
    prop: [`attribute vec4 look, move; attribute vec3 mid; attribute vec2 whose; ${SEATS} uniform float uView; varying vec4 vLook; varying vec3 vHue; varying float vPower, vGraze, vUp; ${HUE}
      vec2 spin(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c - p.y * s, p.x * s + p.y * c); }
      void main() {
        int s = int(whose.x + .5); vec4 S = uSeat[s], life = uLife[s]; float clock = uBeat[s].z, t = clock * move.y + move.z, how = move.x, seen = 1., rest = max(0., 1. - life.x - life.y); vec3 p = position - mid, d = normal;
        if (how > .5) {
          if (how < 1.5) { p.xz = spin(p.xz, t); d.xz = spin(d.xz, t); }
          else if (how < 2.5) { p.xy = spin(p.xy, -t); d.xy = spin(d.xy, -t); }
          else if (how < 3.5) p.xy = spin(p.xy, (sin(t) + .35 * sin(t * 2.7)) * move.w);
          else if (how < 4.5) p.y += sin(t) * move.w;
          else if (how < 5.5) { float u = fract(t); p.y += pow(1. - smoothstep(0., .16, u), 2.) * move.w; seen = smoothstep(0., .08, u) * (1. - smoothstep(.80, .95, u)); }
          else if (how < 6.5) { float u = smoothstep(.55, 1., fract(t)); p.xy = spin(p.xy, u * 3.1416); d.xy = spin(d.xy, u * 3.1416); seen = 1. - smoothstep(.96, 1., u); }
          else if (how < 7.5) p.y *= 1. + sin(t) * move.w;
          else if (how < 8.5) p.y += sin(position.x * 7. + position.z * 4. + t) * move.w;
          else seen = step(.5, fract(t));
        }
        p += mid; float a = whose.y > 1.5 ? clock * .55 : whose.y > .5 ? sin(clock * .8) * .6 : 0.; p.xz = spin(p.xz, a); d.xz = spin(d.xz, a);
        vec3 at; if (look.w < .5) { at = placed(vec3(-uHue[s].w * .585, ${n(DESK + .285)} + sin(uTime * 1.2 + uBeat[s].w * 30.) * .012, .26), S) + around(p, uView) * .37 * (1. - rest * .12); d = around(d, uView); } else { p.xy = spin(p.xy, sin(uTime * .5) * .05); at = uHead[s].xyz + p; }
        vLook = look; vHue = hue(uHue[s].rgb); vPower = seen * life.w * (life.x + life.y * .6 + rest * .30 + uBeat[s].x * .5); vUp = p.y; vGraze = 1. - abs(dot(d, normalize(cameraPosition - at)));
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
      }`, `varying vec4 vLook; varying vec3 vHue; varying float vPower, vGraze, vUp; uniform float uTime;
      void main() {
        float a = vLook.z < .5 ? vLook.x * 1.05 : vLook.x < 0. ? -vLook.x * .12 * smoothstep(.5, -.1, vUp) : vLook.x * (.17 + .26 * vGraze * vGraze);
        gl_FragColor = vec4(mix(vHue, vec3(1.), vLook.y * .62) * a * vPower * (.90 + .10 * sin(vUp * 90. - uTime * 5.)), 0.);
      }`],
    // Small bits of light that rise from the keys and the screen while there is work going on. They need no sums per frame.
    bits: [`attribute float seat; attribute vec4 dice4; ${SEATS} uniform float uDot; varying float vMuch; varying vec3 vHue; ${HUE}
      void main() {
        int s = int(seat + .5); vec4 D = dice4; float side = uHue[s].w, t = fract(uBeat[s].z * (.20 + .22 * D.x) + D.y); vec3 p = vec3((D.z - .5) * .52, ${n(DESK + .03)}, .61 + (D.w - .5) * .12 - abs(D.z - .5) * .16);
        if (D.x > .62) p = around(vec3((D.z - .5) * ${n(SCREEN.w)}, (D.w - .5) * ${n(SCREEN.h)}, .06), -side * ${n(SCREEN.turn)}) + vec3(side * ${n(SCREEN.x)}, ${n(SCREEN.y)}, ${n(SCREEN.z)});
        p += vec3(sin(t * 5. + D.y * 40.) * .05, t * (.45 + .5 * D.w), cos(t * 4. + D.z * 40.) * .05 + t * .08);
        vHue = mix(hue(uHue[s].rgb), vec3(1.), .25 * step(.7, D.w)); vMuch = uLife[s].x * uLife[s].w * sin(t * 3.1416) * (.55 + .45 * sin(uTime * 9. + D.y * 60.));
        gl_Position = projectionMatrix * viewMatrix * vec4(placed(p, uSeat[s]), 1.); gl_PointSize = (.030 + .040 * D.w) * uDot / gl_Position.w * step(.004, vMuch);
      }`, `varying float vMuch; varying vec3 vHue;
      void main() { vec2 q = abs(gl_PointCoord - .5); float d = max(q.x, q.y); gl_FragColor = vec4(vHue * ((1. - smoothstep(.14, .20, d)) + .32 * exp(-dot(q, q) * 26.) * (1. - smoothstep(.4, .5, d))) * vMuch, 0.); }`],
    // Two arms of light that go round, and a soft cone that stands above the lamp.
    beam: [`attribute float seat; attribute vec2 along; ${SEATS} varying vec2 vAlong; varying float vMuch, vEdge;
      void main() {
        int s = int(seat + .5); vec3 p = position, d = normal; if (along.y < .5) { p = around(p, uBeat[s].y); d = around(d, uBeat[s].y); }
        vec3 at = uHead[s].xyz + vec3(0., .40, 0.) + p * vec3(uLife[s].z); vAlong = along; vMuch = uLife[s].z * uLife[s].w; vEdge = abs(dot(d, normalize(cameraPosition - at))); gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
      }`, `varying vec2 vAlong; varying float vMuch, vEdge;
      void main() { float a = vAlong.x; gl_FragColor = vec4(${AMBER_ON_SCREEN} * vMuch * pow(1. - a, 1.7) * smoothstep(0., .06, a) * vEdge * vEdge * (vAlong.y < .5 ? .75 : .30), 0.); }`],
    // Halos: a real lens would show them around everything this bright.
    halo: [`attribute float seat, kind; ${SEATS} varying vec2 vAt; varying vec3 vGlow; ${HUE}
      void main() {
        int s = int(seat + .5); vec4 life = uLife[s]; float rest = max(0., 1. - life.x - life.y), size; vec3 at; vAt = position.xy; vec3 toward = cameraPosition - uHead[s].xyz;
        if (kind < .5) { float flash = pow(abs(dot(normalize(toward.xz), vec2(sin(uBeat[s].y), cos(uBeat[s].y)))), 10.); at = uHead[s].xyz + vec3(0., .40, 0.); size = .62 + .25 * flash; vGlow = ${AMBER_ON_SCREEN} * life.z * (.42 + .55 * flash); }
        else { at = placed(vec3(uHue[s].w * ${n(SCREEN.x)}, ${n(SCREEN.y)}, ${n(SCREEN.z - .05)}), uSeat[s]); size = .62; vGlow = mix(hue(uHue[s].rgb), ${AMBER_ON_SCREEN}, life.y) * (.20 * life.x + .20 * life.y + .05 * rest); }
        vGlow *= life.w; vec4 v = viewMatrix * vec4(at, 1.); v.xy += position.xy * size; gl_Position = projectionMatrix * v;
      }`, 'varying vec2 vAt; varying vec3 vGlow; void main() { float r = length(vAt); gl_FragColor = vec4(vGlow * exp(-r * r * 4.6) * smoothstep(1., .6, r), 0.); }'],
    // Dust in the light, far out of focus.
    dust: [`attribute vec4 dice4; uniform float uTime, uDot; uniform vec3 uRoom; varying float vMuch; varying vec3 vTone;
      void main() {
        vec4 D = dice4; vec3 p = (D.xyz - .5) * uRoom * 2.2 + vec3(0., 1.6, 0.); p += vec3(sin(uTime * .11 + D.w * 40.), sin(uTime * .15 + D.x * 40.) * .7, cos(uTime * .09 + D.y * 40.)) * .5;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); gl_PointSize = (.02 + .16 * D.w * D.w * D.w) * uDot / gl_Position.w; vMuch = (.30 - .24 * D.w) * (.6 + .4 * sin(uTime * .5 + D.z * 50.)); vTone = mix(vec3(.35, .8, 1.), vec3(.9, .5, 1.), D.y);
      }`, 'varying float vMuch; varying vec3 vTone; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vTone * vMuch * (1. - smoothstep(.55, 1., r)), 0.); }'],
  };

  /* ---------- the office on the page ----------
     opts: { labels: a layer that covers the canvas exactly, onPick(robotId), reduce: true for a still picture }.
     dpr and debug are for tests: a fixed sharpness, and shader mistakes written to the console. */
  function mount(canvas, opts = {}) {
    try { return root.THREE && canvas && opts.labels ? open(root.THREE, canvas, opts) : null; }
    catch (e) { console.warn('The 3D office can\u2019t be shown on this device.', e); return null; }
  }

  function open(T, canvas, { labels, onPick = () => {}, reduce = false, dpr = 0, debug = false }) {
    const how = { alpha: false, antialias: true, depth: true, stencil: false, powerPreference: 'high-performance' };
    const gl = canvas.getContext('webgl2', how) || canvas.getContext('webgl', how); if (!gl) return null;
    const R = new T.WebGLRenderer({ ...how, canvas, context: gl }), clock = () => performance.now();
    R.outputEncoding = T.sRGBEncoding; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.08;
    R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.shadowMap.autoUpdate = false;
    R.info.autoReset = false; R.debug.checkShaderErrors = debug;

    const LENS = 16 * PI / 180;      // a long lens from far away is what makes things look small
    const S = shapes(T), P = parts(S), scene = new T.Scene(), cam = new T.PerspectiveCamera(16, 1, 4, 120), list = n => new Float32Array(n);
    const U = { uTime: { value: 0 }, uView: { value: 0 }, uDot: { value: 1 }, uFloor: { value: 1 }, uSigns: { value: null }, uSize: { value: new T.Vector2() }, uMid: { value: new T.Vector2() }, uRoom: { value: new T.Vector3(1, 1, 1) }, uPlate: { value: new T.Vector2(1, .036) }, uBase: { value: new T.Vector4() } };
    for (const k of ['uSeat', 'uHue', 'uLife', 'uBeat', 'uHead', 'uEyes', 'uMood', 'uKeys']) U[k] = { value: list(MOST * 4) };
    const four = (k, i, a, b, c, d) => { const v = U[k].value; v[i * 4] = a; v[i * 4 + 1] = b; v[i * 4 + 2] = c; v[i * 4 + 3] = d; };

    /* ---------- materials and meshes ---------- */
    const swap = (text, changes) => { for (const [k, v] of Object.entries(changes)) text = text.replace(`#include <${k}>`, v); return text; };
    const ARM = { beginnormal_vertex: SOLID.armNormal, begin_vertex: SOLID.armPoint };
    function solid(kind) {
      const flat = kind === 'FLOOR', mat = new T[flat ? 'MeshStandardMaterial' : 'MeshPhysicalMaterial']({ metalness: 0, envMapIntensity: flat ? .3 : 1, dithering: true, ...(!flat && { clearcoat: 1, clearcoatRoughness: .10 }) });
      mat.defines = { ...mat.defines, [kind]: '' };
      mat.onBeforeCompile = s => {
        Object.assign(s.uniforms, U);
        s.vertexShader = swap(s.vertexShader, { common: '#include <common>' + SOLID.vertexHead, ...(kind === 'ARM' && ARM), fog_vertex: SOLID.vertexTail });
        s.fragmentShader = swap(s.fragmentShader, {
          common: '#include <common>' + SOLID.fragmentHead, color_fragment: SOLID.fragmentPaint, roughnessmap_fragment: 'float roughnessFactor = kind.z;', normal_fragment_maps: SOLID.fragmentNormal,
          lights_physical_fragment: '#include <lights_physical_fragment>\n' + (flat ? '' : 'material.clearcoat = kind.w;'), lights_fragment_end: '#include <lights_fragment_end>' + SOLID.fragmentGlow,
          tonemapping_fragment: `gl_FragColor.rgb *= ${flat ? 'uFloor' : 'vHue.w'};\n#include <tonemapping_fragment>`,
        });
      };
      mat.customProgramCacheKey = () => 'office ' + kind;
      return mat;
    }
    const veil = (name, more = {}) => new T.ShaderMaterial({ vertexShader: LIGHT[name][0], fragmentShader: LIGHT[name][1], uniforms: U, transparent: true, depthWrite: false, toneMapped: false, extensions: { derivatives: true }, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, ...more });
    const seatOf = (count, per = 1) => new T.InstancedBufferAttribute(list(count).map((_, i) => floor(i / per)), 1);
    const add = (mesh, order = 0, lit = false) => { mesh.frustumCulled = false; mesh.renderOrder = order; mesh.receiveShadow = lit; scene.add(mesh); return mesh; };
    // The same shape once per robot (or `per` times), each with a place of its own. With `like` it goes where another one goes.
    function many(geo, mat, { per = 1, like, order, lit = true } = {}) {
      geo.setAttribute('seat', seatOf(MOST * per, per));
      const m = new T.InstancedMesh(geo, mat, MOST * per); if (like) m.instanceMatrix = like.instanceMatrix; else m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      m.per = per; return add(m, order, lit);
    }
    // The same, but the shader finds the place itself from the numbers of the seat.
    function flock(geo, mat, { per = 1, order, more = {} } = {}) {
      const g = new T.InstancedBufferGeometry(); g.setIndex(geo.index); for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
      g.setAttribute('seat', seatOf(MOST * per, per)); for (const [k, a] of Object.entries(more)) g.setAttribute(k, a);
      const m = new T.Mesh(g, mat); m.per = per; return add(m, order);
    }
    const it = {};      // everything in the scene, by name

    // A photo studio that is only there to be reflected: a big soft box above, a strip at the side, a cold light behind, some neon near the floor.
    let studio;
    function reflections() {
      const room = new T.Scene(), sheet = new T.PlaneGeometry(1, 1), mats = [], glow = (color, power) => { const m = new T.MeshBasicMaterial({ color: new T.Color(color).convertSRGBToLinear().multiplyScalar(power), side: T.DoubleSide }); mats.push(m); return m; };
      const lamp = (w, h, x, y, z, color, power) => { const m = new T.Mesh(sheet, glow(color, power)); m.scale.set(w, h, 1); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
      const ball = new T.SphereGeometry(12, 20, 12), dome = new T.Mesh(ball, glow('#131b2e', .8)); room.add(dome);
      lamp(5, 3.4, -1.8, 6, .6, '#fff0dc', 7); lamp(1.1, 6, -6.5, 2.6, 3.2, '#ffe2c4', 5); lamp(1.5, 7, 6, 2.6, -4.2, '#8fc0ff', 7); lamp(5, .7, 1.5, 2.2, 7.5, '#cfe4ff', 2.2);
      lamp(9, .5, -4, -.4, -7, '#b14dff', 3); lamp(9, .5, 5, -.4, 6.5, '#2ec8ff', 1.6); lamp(24, 24, 0, -5, 0, '#010204', 1);
      const maker = new T.PMREMGenerator(R); studio?.dispose(); studio = maker.fromScene(room, .015, .1, 40); scene.environment = studio.texture;
      maker.dispose(); sheet.dispose(); ball.dispose(); mats.forEach(m => m.dispose());
    }
    // The signs on the robots' chests, white on black, sixteen in one picture. The first is Jarvis's and drawn by the shader.
    const SIGNS = ['orb', 'blocks', 'gear', 'house', 'parcels', 'gauge', 'surface', 'candles', 'book', 'cards', 'crystal'];
    function signs() {
      const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 512; g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512); g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 9; g.lineCap = g.lineJoin = 'round';
      const lines = (...all) => { g.beginPath(); for (const l of all) l.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); }, arc = (x, y, r, a = 0, b = 2 * PI) => { g.beginPath(); g.arc(x, y, r, a, b); g.stroke(); };
      const draw = [
        () => {}, () => lines([[48, 42], [28, 64], [48, 86]], [[80, 42], [100, 64], [80, 86]], [[70, 36], [58, 92]]), () => lines([[36, 42], [60, 64], [36, 86]], [[68, 88], [96, 88]]),
        () => lines([[26, 64], [64, 32], [102, 64]], [[38, 58], [38, 94], [90, 94], [90, 58]]), () => { lines([[62, 32], [94, 34], [96, 66], [62, 98], [30, 66], [62, 32]]); arc(82, 48, 4); }, () => { arc(64, 78, 36, PI, 2 * PI); lines([[64, 78], [84, 54]]); },
        () => lines([[28, 90], [48, 60], [66, 74], [100, 34]], [[80, 34], [100, 34], [100, 54]]), () => { lines([[42, 34], [42, 94]], [[64, 44], [64, 100]], [[86, 28], [86, 80]]); g.fillRect(34, 48, 16, 32); g.fillRect(56, 56, 16, 28); g.fillRect(78, 40, 16, 26); },
        () => lines([[64, 44], [64, 94], [30, 84], [30, 36], [64, 44], [98, 36], [98, 84], [64, 94]]), () => lines([[64, 38], [104, 56], [64, 74], [24, 56], [64, 38]], [[42, 68], [42, 86], [64, 94], [86, 86], [86, 68]]), () => lines([[64, 28], [94, 64], [64, 100], [34, 64], [64, 28]]),
      ];
      draw.forEach((d, i) => { g.save(); g.translate(i % 4 * 128, floor(i / 4) * 128); d(); g.restore(); });
      U.uSigns.value?.dispose(); const t = U.uSigns.value = new T.CanvasTexture(c); t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 4;
    }

    // Light with shadows from the front left, a cold one from behind for the edges, and a little from everywhere.
    const key = new T.DirectionalLight(0xffe0be, 1.45), cold = new T.DirectionalLight(0x6ea6ff, 1.1), fill = new T.HemisphereLight(0x46587f, 0x07080d, .5);
    key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -.0006; key.shadow.normalBias = .022; cold.position.set(4.5, 4, -7);
    scene.add(key, key.target, cold, fill);

    // The shadows are thrown by simple stand-ins in a room of their own. Three.js only has to be told to look there.
    const wings = new T.Group(), dull = new T.MeshBasicMaterial();
    const stage = () => { const map = R.shadowMap, render = map.render; map.render = (lights, _, camera) => render.call(map, lights, wings, camera); };
    stage();
    const stand = (mesh, like) => { mesh.frustumCulled = false; mesh.castShadow = true; mesh.per = like.per; if (mesh.isInstancedMesh) mesh.instanceMatrix = like.instanceMatrix; wings.add(mesh); return mesh; };
    const shade = (k, like) => { it['shade ' + k] = stand(new T.InstancedMesh(S.geometry(P.shade[k.split(' ')[0]]()), dull, MOST), like); };

    // The building goes in small steps, a few milliseconds of it per picture, so the page never stands still.
    const mats = {}, skin = k => mats[k] ??= solid(k);
    const steps = [
      reflections, signs,
      () => { it.desk = many(S.geometry(P.desk()), skin('PLAIN')); shade('desk', it.desk); },
      () => { it.body = many(S.geometry(P.body()), skin('PLAIN')); shade('body', it.body); },
      () => { it.head = many(S.geometry(P.head()), skin('HEAD')); shade('head', it.head); },
      () => { it.antenna = many(S.geometry(P.antenna()), skin('PLAIN'), { per: 2 }); it.lamp = many(S.geometry(P.lamp()), skin('PLAIN')); for (const k of WORN) it[k] = many(S.geometry(P[k]()), skin('PLAIN')); },
      () => { it.left = many(S.geometry(P.hand(-1)), skin('PLAIN')); it.right = many(S.geometry(P.hand(1)), skin('PLAIN')); shade('hand left', it.left); shade('hand right', it.right); },
      () => {
        const line = () => new T.InstancedBufferAttribute(list(MOST * 6), 3).setUsage(T.DynamicDrawUsage), more = { from: line(), over: line(), to: line() };
        it.arm = flock(S.geometry(P.arm()), skin('ARM'), { per: 2, more }); it.arm.receiveShadow = true;
        const g = new T.InstancedBufferGeometry(), dark = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }); S.geometry(P.shade.arm(), {}, g); for (const k in more) g.setAttribute(k, more[k]);
        dark.onBeforeCompile = s => { s.vertexShader = swap(s.vertexShader, { common: '#include <common>\nattribute vec3 from, over, to;', begin_vertex: ARM.beginnormal_vertex + ARM.begin_vertex }); }; dark.customProgramCacheKey = () => 'office arm shadow';
        it['shade arm'] = stand(new T.Mesh(g, dull), it.arm); it['shade arm'].customDepthMaterial = dark;
      },
      () => {
        const flat = new T.PlaneGeometry(2, 2), square = new T.PlaneGeometry(2, 2).rotateX(-PI / 2), full = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
        it.sky = add(new T.Mesh(full, veil('sky', { transparent: false, depthTest: false, blending: T.NoBlending })), -10);
        it.pool = flock(square, veil('pool'), { order: 1 });
        it.halo = flock(flat, veil('halo'), { per: 2, order: 7, more: { kind: new T.InstancedBufferAttribute(list(MOST * 2).map((_, i) => i % 2), 1) } });
        const badge = new T.PlaneGeometry(.128, .128).rotateX(-.22).translate(0, .285 + .009 * sin(.22), .197 + .009 * cos(.22));
        it.badge = many(badge, veil('badge', { transparent: false, blending: T.NoBlending, depthWrite: true }), { like: it.body, lit: false }); it.badge.geometry.setAttribute('sign', new T.InstancedBufferAttribute(list(MOST), 1));
      },
      () => {
        const bent = new T.PlaneGeometry(1, 1, 16, 1).translate(0, .5, 0), keys = new T.PlaneGeometry(1, 1, 14, 1), k = keys.attributes.position;
        for (let i = 0; i < k.count; i++) { const g = k.getX(i) * .80, r = .609 - k.getY(i) * .145; k.setXYZ(i, sin(g) * r, DESK + .0165, cos(g) * r); }
        it.keys = flock(keys, veil('keys'), { order: 2 });
        it.screen = flock(bent, veil('screen', { side: T.DoubleSide }), { order: 4, more: { show: new T.InstancedBufferAttribute(list(MOST), 1) } });
      },
      () => {
        const n = 34, h = { at: [], dir: [], tri: [] }, along = [], g = new T.BufferGeometry(), seat = [], d = [];
        for (let s = 0; s < MOST; s++) for (let i = 0; i < n; i++) { seat.push(s); d.push(dice(i * 3.1 + s * 17), dice(i * 5.7 + s * 29), dice(i * 7.3 + s * 41), dice(i * 9.1 + s * 53)); }
        g.setAttribute('position', new T.BufferAttribute(list(seat.length * 3), 3)); g.setAttribute('seat', new T.BufferAttribute(new Float32Array(seat), 1)); g.setAttribute('dice4', new T.BufferAttribute(new Float32Array(d), 4));
        it.bits = add(new T.Points(g, veil('bits')), 6); it.bits.each = n;
        // Three cones from the lamp: two that go round and one that stands up.
        const cone = (long, wide, kind) => {
          const from = h.at.length / 3, K = 18;
          for (const u of [0, .25, 1]) for (let j = 0; j <= K; j++) { const a = j / K * 2 * PI, c = cos(a), s = sin(a), slope = -wide / abs(long); h.at.push(...(kind ? [c * wide * u, long * u, s * wide * u] : [c * wide * u, s * wide * u, long * u])); h.dir.push(...(kind ? [c, slope, s] : [c, s, slope * Math.sign(long)])); along.push(u, kind); }
          for (let i = 0; i < 2; i++) for (let j = 0; j < K; j++) { const a = from + i * (K + 1) + j; h.tri.push(a, a + 1, a + K + 2, a, a + K + 2, a + K + 1); }
        };
        cone(1.05, .25, 0); cone(-1.05, .25, 0); cone(.75, .30, 1);
        it.beam = flock(S.geometry(h, { along: [along, 2] }), veil('beam', { side: T.DoubleSide }), { order: 5 });
      },
      () => {
        const n = 44, g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(list(n * 3), 3)); g.setAttribute('dice4', new T.BufferAttribute(list(n * 4).map((_, i) => dice(i * 1.37 + 5)), 4));
        it.dust = add(new T.Points(g, veil('dust')), 9); it.under = add(new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-PI / 2), veil('under')), -9);
      },
    ];

    // What stands around on the floor. The front of a rack gets places from 0 to 1, for its lights.
    function furnish(h, low, zone, { x, y, z, kind, turn }, id) {
      const fill = (...v) => { while (zone.length < h.at.length) zone.push(...v); };
      S.placed(h, { x, y, z, ry: turn }, h => {
        if (kind === 'rack') {
          S.slab(h, [.022, .027, .038, 0, 0, .32, 0], S.plate(.50, .44, .05, 3), 0, 1.02, { r: .02, k: 2, dark: (x, y) => mix(.4, 1, ramp(0, .3, y)) }); fill(99, 0, 0);
          const p = [[-.2, .10], [.2, .10], [.2, .94], [-.2, .94]].map(([a, b]) => S.put(h, a, b, .2215, 0, 0, 1, [.004, .005, .008, 0, 2.2, .2, 0])); S.quad(h, ...p); for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) zone.push(99 + id, a, b);
        } else {
          S.lathe(h, [.62, .63, .67, 0, 0, .35, 0], [[.085, 0], [.095, .01], [.135, .17], [.137, .20], [.124, .204, [.02, .015, .012, 0, 0, .9, 0]], [.118, .185], [0, .185]], { seg: 16 });
          for (let i = 0; i < 9; i++) {      // bent leaves, seen from both sides
            const g = i * 2.4 + id, long = .30 + .20 * dice(i + id), up = 1.15 - (i % 3) * .28, c = cos(g), s = sin(g), rows = [];
            for (let j = 0; j <= 4; j++) { const t = j / 4, r = long * t * (.35 + .5 * t) + .02, b = .18 + long * up * (t * 1.5 - t * t * .75), w = .062 * sin(PI * (.10 + .90 * t)) + .004; rows.push([[s * r + c * w, b - .02 * t, c * r - s * w], [s * r, b - .018, c * r], [s * r - c * w, b - .02 * t, c * r + s * w]]); }
            for (const f of [1, -1]) { const m = [.022, .15 + .05 * (i % 2), .075, 0, 0, .38, 0], at = rows.map((q, j) => q.map(([a, b, d], k) => S.put(h, a, b, d, f * (-s * .5 + c * (1 - k) * .5), f, f * (-c * .5 - s * (1 - k) * .5), m, mix(.35, 1, j / 4)))); for (let j = 0; j < 4; j++) for (let k = 0; k < 2; k++) S.quad(h, at[j][k], at[j][k + 1], at[j + 1][k + 1], at[j + 1][k]); }
          }
        }
        fill(99, 0, 0);
      });
      S.placed(low, { x, y, z, ry: turn }, low => kind === 'rack' ? S.slab(low, M.top, S.plate(.48, .42, .02, 1), 0, 1, { under: true }) : (S.lathe(low, M.top, [[0, 0], [.1, 0], [.13, .2], [0, .2]], { seg: 8 }), S.blob(low, M.top, { w: .55, h: .26, d: .55, e: 2, s: 2, y: .48 })));
    }
    // The floors: one bent terrace per row, each a step higher, with a line of light along its edge.
    function ground(p) {
      const h = S.heap(), stone = [.0105, .0135, .021, 0, 0, .30, 0], neon = [.01, .01, .01, 0, 2.2, .5, 0], glow = { at: [], dir: [], tri: [] }, much = [], zone = [], thick = .30, last = p.floors.length - 1;
      p.floors.forEach((f, i) => {
        const at = (x, z) => [x, z + p.bow * x * x], xs = [-1, ...Array.from({ length: 13 }, (_, k) => mix(-.86, .86, k / 12)), 1].map(x => x * p.half), y0 = i ? p.floors[i - 1].y - .02 : -thick;
        const line = S.soft([...xs.map(x => at(x, f.front)), ...xs.reverse().map(x => at(x, p.back))], .24, 6, true);
        S.slab(h, stone, line, y0, f.y, { r: .022, k: 2, dark: (x, y, z, up) => up ? 1 : f.y - y });
        S.slab(h, neon, S.grown(line, .003), f.y - .046, f.y - .030, { top: null, dark: () => 9 });
        const from = glow.at.length / 3, n = line.length;      // bloom: brightest on the line, gone a little above and below it
        for (const [up, m] of [[.10, 0], [-.038, 1], [-.20, 0]]) for (const q of S.grown(line, .008)) { glow.at.push(q[0], f.y + up, q[1]); glow.dir.push(0, 1, 0); much.push(m); }
        for (const k of [0, n]) for (let j = 0; j < n; j++) { const a = from + k + j, b = from + k + (j + 1) % n; glow.tri.push(a, b, b + n, a, b + n, a + n); }
        while (zone.length < h.at.length) zone.push(f.front, i < last ? p.floors[i + 1].front : p.back, 1);
      });
      const low = S.heap(); p.spots.forEach((s, i) => furnish(h, low, zone, s, i + 1));
      for (const k of ['floor', 'rim', 'shade things']) if (it[k]) { it[k].parent.remove(it[k]); it[k].geometry.dispose(); }
      if (low.tri.length) stand(it['shade things'] = new T.Mesh(S.geometry(low), dull), { per: 0 }); else delete it['shade things'];
      it.floor = add(new T.Mesh(S.geometry(h, { zone: [zone, 3] }), skin('FLOOR')), 0, true);
      it.rim = add(new T.Mesh(S.geometry(glow, { much: [much, 1] }), mats.rim ??= veil('rim', { side: T.DoubleSide })), 1);
      U.uPlate.value.set(p.half, p.bow); U.uBase.value.set(p.half, p.floors[0].front, p.back, p.bow);
      it.under.position.set(0, 0, 0); it.under.scale.set(p.half * 2 + 6, 1, p.floors[0].front - p.back + 7); it.under.position.set(0, -thick - .35, (p.floors[0].front + p.back) / 2);
    }

    /* ---------- the robots ---------- */
    let crew = [], room = null, focused = null, ready = false, lost = false, dead = false, on = true, still = reduce;
    const seedOf = id => { let h = 7; for (const c of id) h = (h * 31 + c.codePointAt(0)) % 9973; return h / 9973; };
    const linear = hex => { const c = new T.Color(/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#2ee6ff').convertSRGBToLinear(); return [c.r, c.g, c.b]; };

    function join(r) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'rlabel'; b.dataset.robot = r.id; b.append(document.createElement('b'), document.createElement('small')); b.style.setProperty('--c', r.color); b.style.visibility = 'hidden'; labels.append(b);
      return { id: r.id, color: r.color, hue: linear(r.color), kit: KIT[r.id] || OTHER, seed: seedOf(r.id), x: 0, y: 0, z: 0, yaw: 0, side: 1, from: null, to: null, work: 0, rev: 0, bea: 0, lit: 1, goal: {}, clock: seedOf(r.id) * 40, hi: 0, hiUntil: 0, hopAt: -9, voice: 0, voiceGoal: 0, talks: 0, rise: 0, hy: 0, hp: 0, hr: 0, an: 0, v: { hy: 0, hp: 0, hr: 0, an: 0 }, gx: 0, gy: 0, smile: 0, label: b, spot: { x: 0, y: 0, w: 0, h: 0 }, shown: null, px: 1e9, py: 1e9 };
    }
    // What crew.js says about a robot, turned into goals. The robot gets there by itself.
    function tell(w, r) {
      const { word } = w.goal = acts(r), beacon = !!w.goal.bea, b = w.label;
      if (b.firstChild.textContent !== r.short) b.firstChild.textContent = r.short || r.name;
      if (b.lastChild.textContent !== word) { b.lastChild.textContent = word; stale = true; }
      b.dataset.state = WORD[r.state] ? r.state : 'standby'; b.toggleAttribute('data-beacon', beacon);
      b.setAttribute('aria-label', `${r.name || r.short}, ${word}${beacon && r.state !== 'review' ? ', and something needs you' : ''}. ${r.line || ''}`.trim());
    }
    const hurry = w => { w.work = w.goal.work; w.rev = w.goal.rev; w.bea = w.goal.bea; };

    // Everybody gets a seat. On the first call they rise out of the floor; when the shape of the page changes a lot they fly over.
    function sit(p, fresh) {
      const moving = room && !fresh && !still;
      room = p;
      crew.forEach((w, i) => { const s = p.seats[i], to = { x: s.x, y: s.y, z: s.z, yaw: s.yaw }; w.side = s.side; w.row = s.row; w.from = moving && w.to ? { x: w.x, y: w.y, z: w.z, yaw: w.yaw } : to; w.to = to; Object.assign(w, w.from); });
      flight = moving ? 0 : 1; U.uRoom.value.set(p.half * 2, 3.5, p.floors[0].front - p.back);
      if (!moving) { ground(p); U.uFloor.value = 1; }
      lamps(p); aim();
    }
    // The light that throws shadows only looks at the model, as closely as it can.
    const eye = new T.Object3D(), spot = new T.Vector3(), flip = new T.Matrix4();
    function lamps(p) {
      const c = key.shadow.camera, top = p.floors[p.floors.length - 1].y + 1.5, f = p.floors[0].front, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      key.target.position.set(0, 0, 0); key.position.set(-6, 13, 8.5); eye.position.copy(key.position); eye.lookAt(0, 0, 0); eye.rotateY(PI); eye.updateMatrixWorld(); flip.copy(eye.matrixWorld).invert();
      for (const x of [-p.half, p.half]) for (const [y, z] of [[0, f], [1.4, f - .4], [top - 1.5, p.back], [top, p.back + .5]]) { spot.set(x, y, z).applyMatrix4(flip); ['x', 'y', 'z'].forEach((k, i) => { lo[i] = min(lo[i], spot[k]); hi[i] = max(hi[i], spot[k]); }); }
      c.left = lo[0] - .2; c.right = hi[0] + .2; c.bottom = lo[1] - .2; c.top = hi[1] + .2; c.near = -hi[2] - 2; c.far = -lo[2] + 2; c.updateProjectionMatrix(); key.updateMatrixWorld(); key.target.updateMatrixWorld();
    }

    function set(robots) {
      if (dead) return;
      const next = robots.slice(0, MOST), same = next.length === crew.length && next.every((r, i) => r.id === crew[i].id && r.color === crew[i].color), first = !crew.length;
      if (!same) {
        const old = crew; crew = next.map(r => old.find(w => w.id === r.id && w.color === r.color) || join(r));
        for (const w of old) if (!crew.includes(w)) { w.label.remove(); if (focused === w) focused = null; }
        for (const w of crew) labels.append(w.label);      // in the order of the list, for the keyboard
      }
      next.forEach((r, i) => { const w = crew[i], known = 'work' in w.goal; tell(w, r); if (!known || still) hurry(w); });
      if (ready && !same) { dress(); seatAll(true); } else if (first) seatAll(true);
      ask();
    }
    // Everything that depends on who is in the room.
    function dress() {
      const n = crew.length;
      for (const m of Object.values(it)) if (m.isInstancedMesh) m.count = n * m.per; else if (m.geometry.isInstancedBufferGeometry) m.geometry.instanceCount = n * m.per;
      crew.forEach((w, i) => { it.badge.geometry.attributes.sign.array[i] = max(0, SIGNS.indexOf(w.kit.prop)); it.screen.geometry.attributes.show.array[i] = w.kit.show; four('uHue', i, w.hue[0], w.hue[1], w.hue[2], w.side); });
      for (const k of WORN) { let c = 0; crew.forEach((w, i) => { if (w.kit.wears === k) { w.wornAt = c; it[k].geometry.attributes.seat.array[c++] = i; } }); it[k].count = c; it[k].geometry.attributes.seat.needsUpdate = true; } it.bits.geometry.setDrawRange(0, n * it.bits.each);
      it.badge.geometry.attributes.sign.needsUpdate = it.screen.geometry.attributes.show.needsUpdate = true;
      const h = holograms(crew.map(w => w.kit)); if (it.prop) { scene.remove(it.prop); it.prop.geometry.dispose(); }
      it.prop = add(new T.Mesh(S.geometry(h, { look: [h.look, 4], mid: [h.mid, 3], move: [h.move, 4], whose: [h.whose, 2] }), mats.prop ??= veil('prop', { side: T.DoubleSide })), 3);
    }

    const O = new T.Object3D(), chair = new T.Matrix4(), body = new T.Matrix4(), head = new T.Matrix4(), M1 = new T.Matrix4(), A = new T.Vector3(), C = new T.Vector3(), D = new T.Vector3(), hands = {};
    const at = (out, parent, x, y, z, rx = 0, ry = 0, rz = 0, order = 'YXZ', s = 1) => { O.position.set(x, y, z); O.rotation.set(rx, ry, rz, order); O.scale.set(s, s, s); O.updateMatrix(); return parent ? out.multiplyMatrices(parent, O.matrix) : out.copy(O.matrix); };
    const pull = (w, k, goal, stiff, damp, dt) => { w.v[k] += ((goal - w[k]) * stiff - w.v[k] * damp) * dt; w[k] += w.v[k] * dt; };      // a spring: it goes a little too far and comes back
    const HAND = { x: .125, y: DESK + .062, z: .50 }, BONE = .29;

    function pose(w, i, t, dt) {
      const { seed, side } = w, k = still ? 1 : 0, settle = still ? 1 : 0, go = (now, goal, rate) => settle ? goal : ease(now, goal, rate, dt);
      w.work = go(w.work, w.goal.work, 3.2); w.rev = go(w.rev, w.goal.rev, 3.2); w.bea = go(w.bea, w.goal.bea, 4); w.lit = go(w.lit, focused && focused !== w ? .34 : 1, 4);
      w.voice = go(w.voice, w.voiceGoal, 16); w.talks = go(w.talks, talker === w ? 1 : 0, 5); w.hi = go(w.hi, (still ? focused === w : t < w.hiUntil) ? 1 : 0, 7);
      const a = w.work, r = w.rev, s = max(0, 1 - a - r), g = max(w.hi, w.talks), breath = sin(t * 1.35 + seed * 6), waves = still ? .55 : wave(t, seed) * r;
      w.clock += dt * (.3 + .7 * a + .25 * r); typing(still ? 1.31 + seed : w.clock, seed, hands);
      const viewer = turned(atan2(cam.position.x - w.x, cam.position.z - w.z) - w.yaw), look = hands.look * a * (1 - g), u = (t - w.hopAt) / .42, hop = u > 0 && u < 1 ? sin(u * PI) * .085 : 0;

      // The body turns to whoever it waits for, bends over the keys, or breathes.
      const by = viewer * (r * .8 + g * .4 * (1 - r)), bp = a * (.10 + hands.nod * .016) + s * (.055 + breath * .012) - r * .03 - g * .05, br = a * (hands.lx + hands.rx) * .012 + waves * .05;
      const hy = mix(a * (look * side * .80 + (1 - look) * sin(t * .8 + seed * 9) * .07) + r * viewer * .2 + s * (sin(t * .23 + seed * 20) * .10 + side * .08), viewer - by, g);
      const hp = mix(a * (mix(.13, -.05, look) + hands.nod * .035) - r * .20 + s * (.17 + breath * .02), -.22, g) + w.voice * .13 * w.talks - (still ? 0 : sin(t * 7.3 + seed) * .03 * w.voice);
      const hr = a * (hands.lx - hands.rx) * .012 + r * (side * .08 + waves * .05) + s * (seed > .5 ? .075 : -.075);
      if (settle) { w.hy = hy; w.hp = hp; w.hr = hr; w.an = 0; } else { const d = min(dt, .034); pull(w, 'hy', hy, 95, 15, d); pull(w, 'hp', hp, 120, 15, d); pull(w, 'hr', hr, 90, 14, d); pull(w, 'an', -w.v.hp * .10 - hands.nod * .05 * a - hop * 2, 260, 9, d); }

      at(chair, null, w.x, w.y + w.rise, w.z, 0, w.yaw); it.desk.setMatrixAt(i, chair);
      at(body, chair, 0, CHAIR + a * hands.nod * .006 + s * breath * .005 + abs(waves) * .012 + hop, 0, bp, by, br); it.body.setMatrixAt(i, body);
      at(head, body, 0, .742, .015, w.hp, w.hy, w.hr); it.head.setMatrixAt(i, head);
      const he = head.elements; four('uHead', i, he[12], he[13], he[14], w.yaw + by + w.hy);
      for (let j = 0; j < 2; j++) { const x = w.kit.top[j]; at(M1, head, x || 0, x ? .266 : .278, -.05, w.an, 0, -(x || 0) * 1.5 + w.v.hy * -.02, 'YXZ', x === undefined ? 0 : x ? 1 : max(.001, 1 - w.bea * 1.4)); it.antenna.setMatrixAt(i * 2 + j, M1); }
      at(M1, head, 0, w.kit.wears === 'hat' ? .355 : .295, -.05, 0, 0, 0, 'YXZ', w.bea < .01 ? 0 : 1.15 * w.bea); it.lamp.setMatrixAt(i, M1);
      if (w.kit.wears) { if (w.kit.wears === 'hat') at(M1, head, 0, .205, -.012, -.06, .06, .05); else M1.copy(head); it[w.kit.wears].setMatrixAt(w.wornAt, M1); }

      // Hands: on the keys, on the desk, or one of them up in the air. The arms follow.
      for (let h = -1; h < 2; h += 2) {
        const n = h < 0 ? 0 : 1, kx = n ? hands.rx : hands.lx, ky = n ? hands.ry : hands.ly, up = h === -side ? r : 0;
        A.set(h * .222, .335, .02).applyMatrix4(body);
        D.set(h * mix(.165, HAND.x, a) + a * kx * .055, HAND.y - (1 - a) * .008 + a * ky * .055 + breath * .002 * s, mix(.47, HAND.z, a) - a * ky * .012).applyMatrix4(chair);
        if (up > .001) D.lerp(C.set(h * .43 + waves * .085, .86 - abs(waves) * .02, .17).applyMatrix4(body), up);
        const far = min(A.distanceTo(D) / 2, BONE * .998), out = sqrt(BONE * BONE - far * far), turn = w.yaw + by * (.3 + up * .7), px = h * mix(.95, 1, up), py = mix(-.55, -.75, up), pz = mix(-.35, .05, up), wx = px * cos(turn) + pz * sin(turn), wz = pz * cos(turn) - px * sin(turn);
        const dx = D.x - A.x, dy = D.y - A.y, dz = D.z - A.z, l = hypot(dx, dy, dz) || 1, along = (wx * dx + py * dy + wz * dz) / l / l, qx = wx - dx * along, qy = py - dy * along, qz = wz - dz * along, q = hypot(qx, qy, qz) || 1, b = 1.7 * out / q, e = i * 2 + n, ga = it.arm.geometry.attributes;
        ga.from.setXYZ(e, A.x, A.y, A.z); ga.to.setXYZ(e, D.x, D.y, D.z); ga.over.setXYZ(e, (A.x + D.x) / 2 + qx * b, (A.y + D.y) / 2 + qy * b, (A.z + D.z) / 2 + qz * b);
        at(M1, null, D.x, D.y, D.z, a * (.20 - ky * .35) * (1 - up) - up * 1.42, w.yaw + by * up - h * mix(.30, .16, a) * (1 - up), up * waves * .55, 'YZX'); (n ? it.right : it.left).setMatrixAt(i, M1);
      }

      // Eyes move before the head does; that is what makes them look alive.
      const lids = still ? 1 : blink(t, seed, s * .8); w.gx = go(w.gx, a * (look * side * .95 + (1 - look) * (hands.lx + hands.rx) * .22), 13); w.gy = go(w.gy, mix(a * mix(-.85, .1, look) + r * .25 - s * .5, .15, g), 13); w.smile = go(w.smile, max(w.hi, r * (still || abs(waves) > .05 ? .9 : 0)), 9);
      four('uSeat', i, w.x, w.y + w.rise, w.z, w.yaw); U.uHue.value[i * 4 + 3] = side; four('uLife', i, a, r, w.bea, w.lit * ramp(-1.2, -.1, w.rise)); four('uBeat', i, w.voice * w.talks, t * 3.5 + seed * 6, w.clock, seed);
      four('uEyes', i, w.gx, w.gy, (a * .95 + r * 1.12 + s * mix(.62, 1, g)) * lids, w.smile); four('uMood', i, s * .60 * (1 - g) + a * .10, a + r * 1.15 + s * mix(.62, 1, g) + w.voice * w.talks * .9, w.voice * w.talks + w.talks * .12, 0);
      const key = (h, x) => .5 + atan2(h * HAND.x + x * .055, .6) / .82; four('uKeys', i, key(-1, hands.lx), hands.lk * a, key(1, hands.rx), hands.rk * a);
    }

    /* ---------- the camera ----------
       view: where it is. goal: where it is going. me: how far the person looking has turned, tilted or zoomed it. */
    let W = 0, H = 0, inset = { top: 0, right: 0, bottom: 0, left: 0 }, zoom = 1, goal = null, flight = 1, stale = true, talker = null, sharp = 1;
    const view = { v: {} }, me = { yaw: 0, tilt: 0, zoom: 1, x: 0, y: 0, vy: 0, vt: 0, home: false }, HOME = { yaw: 0, tilt: 0, zoom: 1, x: 0, y: 0 }, SIDES = { yaw: [-.62, .62], tilt: [-.30, .42], zoom: [1, 2.8] };
    const clear = { left: 0, top: 0, right: 0, bottom: 0 }, free = () => { clear.left = inset.left; clear.top = inset.top; clear.right = W - inset.right; clear.bottom = H - inset.bottom; return clear; };      // the part of the canvas that nothing covers
    function aim() {
      if (!W || !room || !crew.length) return;
      const area = free(), w = max(60, area.right - area.left), h = max(60, area.bottom - area.top), pad = min(w, h) * .02 + 2, close = focused && room.seats[crew.indexOf(focused)];
      const points = close ? corners(close, true) : outline(room);
      const tilt = close ? .44 : room.tilt, yaw = close ? close.yaw * .35 : 0;
      goal = { ...frame(points, { yaw, tilt, zoom, w: w - pad * 2, h: h - pad * 2, sway: still ? 0 : .05 }), yaw, tilt, mx: area.left + w / 2, my: area.top + h / 2 };
      if (!('x' in view) || still) Object.assign(view, goal, { v: {} });
    }
    // Follows its goal like something heavy: it starts gently and arrives gently.
    function glide(k, time, dt) { const v = view.v[k] || 0, w = 2 / time, x = w * dt, e = 1 / (1 + x + .48 * x * x + .235 * x * x * x), d = view[k] - goal[k], t = (v + w * d) * dt; view.v[k] = (v - w * t) * e; view[k] = goal[k] + (d + t) * e; }
    function look(t, dt) {
      if (!still) for (const k in goal) glide(k, k === 'mx' || k === 'my' ? .30 : .42, dt);
      if (!fingers.size) {      // let go: it glides on for a moment
        me.yaw += me.vy * dt; me.tilt += me.vt * dt; me.vy *= exp(-3.2 * dt); me.vt *= exp(-3.2 * dt);
        if (me.home) for (const k in HOME) me[k] = still ? HOME[k] : ease(me[k], HOME[k], 5, dt);
        for (const k in SIDES) { const v = clamp(me[k], SIDES[k][0], SIDES[k][1]); me[k] = still ? v : ease(me[k], v, 9, dt); }      // past the limit it is drawn back
      }
      const a = free(), rx = (me.zoom - 1) * (a.right - a.left) / 2, ry = (me.zoom - 1) * (a.bottom - a.top) / 2; me.x = clamp(me.x, -rx, rx); me.y = clamp(me.y, -ry, ry);
      const calm = still ? 0 : focused ? .5 : 1, yaw = view.yaw + me.yaw + calm * .05 * sin(t * .23), tilt = clamp(view.tilt + me.tilt + calm * .018 * sin(t * .17 + 1), .12, 1.25), far = view.far / me.zoom * (1 + calm * .008 * (sin(t * .13) + 1));
      cam.position.set(view.x + sin(yaw) * cos(tilt) * far, view.y + sin(tilt) * far, view.z + cos(yaw) * cos(tilt) * far); cam.lookAt(view.x, view.y, view.z); cam.near = max(1, far - 16); cam.far = far + 22;
      const mx = view.mx + me.x, my = view.my + me.y; cam.setViewOffset(W, H, W / 2 - mx, H / 2 - my, W, H); cam.updateMatrixWorld();
      U.uView.value = atan2(cam.position.x - view.x, cam.position.z - view.z); U.uMid.value.set(mx * sharp, (H - my) * sharp);
    }

    /* ---------- names ---------- */
    const shownNow = [];
    function names() {
      if (stale) { stale = false; for (const w of crew) { w.spot.w = w.label.offsetWidth; w.spot.h = w.label.offsetHeight; } }
      const area = free(); shownNow.length = 0;
      for (const w of crew) {
        A.set(w.x, w.y + w.rise + NAME.y, w.z + NAME.z).project(cam); const s = w.spot; s.x = (A.x + 1) * W / 2; s.y = (1 - A.y) * H / 2;
        const seen = (!focused || focused === w) && w.rise > -.3 && s.x > area.left - 24 && s.x < area.right + 24 && s.y > area.top - 16 && s.y < area.bottom + 30;
        if (seen !== w.shown) { w.shown = seen; w.label.style.opacity = seen ? '' : '0'; w.label.style.visibility = seen ? '' : 'hidden'; }
        if (seen) shownNow.push(s), s.who = w;
      }
      arrange(shownNow, area, 3);
      for (const s of shownNow) { const w = s.who, x = s.x - s.w / 2, y = s.y - s.h / 2; if (abs(x - w.px) + abs(y - w.py) > .04) { w.px = x; w.py = y; w.label.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)`; } }
    }

    /* ---------- fingers, mouse and wheel ----------
       One finger sideways turns the page, and that is the browser's business (touch-action: pan-x). What is left for the
       office: a tap, a drag up or down, two fingers, and everything a mouse does. */
    const fingers = new Map(), ray = new T.Vector3(); let pinch = null, tapped = 0, tapAt = [0, 0], ignore = false;
    function whoAt(x, y) {
      const b = canvas.getBoundingClientRect(); ray.set((x - b.left) / W * 2 - 1, 1 - (y - b.top) / H * 2, .5).unproject(cam).sub(cam.position).normalize(); let best = null, near = 1e9;
      for (const w of crew) {      // one simple box per robot is all a finger needs
        let from = -1e9, to = 1e9; for (const [k, m, r] of [['x', w.x, .78], ['y', w.y + .82, .84], ['z', w.z + .16, .72]]) { const p = cam.position[k], d = ray[k] || 1e-9, a = (m - r - p) / d, c = (m + r - p) / d; from = max(from, min(a, c)); to = min(to, max(a, c)); }
        if (from < to && from < near) { near = from; best = w; }
      }
      return best;
    }
    const seconds = () => still ? 0 : now;
    function greet(w) { w.hiUntil = seconds() + 1.5; w.hopAt = seconds(); }
    function pick(w) { greet(w); ask(); onPick(w.id); }
    const middle = () => { let x = 0, y = 0; for (const f of fingers.values()) { x += f.x; y += f.y; } return [x / fingers.size, y / fingers.size]; };
    // Zooming keeps the point under the finger or the pointer where it is.
    function zoomTo(z, x, y) { const b = canvas.getBoundingClientRect(), px = x - b.left - view.mx, py = y - b.top - view.my, was = me.zoom; me.zoom = clamp(z, .9, SIDES.zoom[1] * 1.08); me.x = px - (px - me.x) / was * me.zoom; me.y = py - (py - me.y) / was * me.zoom; me.home = false; }
    function down(e) {
      if (e.button) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false, mouse: e.pointerType === 'mouse' }); me.vy = me.vt = 0; ignore = false;
      if (e.pointerType === 'mouse' && e.target === canvas) canvas.setPointerCapture?.(e.pointerId);
      if (fingers.size === 2) { const [a, b] = fingers.values(); a.moved = b.moved = true; pinch = { d: hypot(a.x - b.x, a.y - b.y) || 1, zoom: me.zoom, at: middle() }; }
    }
    function move(e) {
      const f = fingers.get(e.pointerId);
      if (!f) { if (e.pointerType === 'mouse' && e.target === canvas) { const w = whoAt(e.clientX, e.clientY); canvas.style.cursor = w ? 'pointer' : 'grab'; } return; }
      const dx = e.clientX - f.x, dy = e.clientY - f.y; if (!f.moved && hypot(e.clientX - f.x0, e.clientY - f.y0) < 8) return;
      f.moved = ignore = true; f.x = e.clientX; f.y = e.clientY;
      if (fingers.size === 2 && pinch) { const [a, b] = fingers.values(), m = middle(); zoomTo(pinch.zoom * hypot(a.x - b.x, a.y - b.y) / pinch.d, ...m); me.x += m[0] - pinch.at[0]; me.y += m[1] - pinch.at[1]; me.yaw = clamp(me.yaw - (m[0] - pinch.at[0]) * .002, SIDES.yaw[0] - .1, SIDES.yaw[1] + .1); pinch.at = m; }
      else if (fingers.size === 1) {
        me.home = false; const k = .0052, ms = max(1, e.timeStamp - (f.t || e.timeStamp - 16)); f.t = e.timeStamp;
        if (f.mouse) { me.yaw = clamp(me.yaw - dx * k, SIDES.yaw[0] - .12, SIDES.yaw[1] + .12); me.vy = mix(me.vy, -dx * k / ms * 1000, .5); }
        else if (me.zoom > 1.05) { me.x += dx; me.y += dy; ask(); return; }      // zoomed in: the finger moves the picture
        me.tilt = clamp(me.tilt + dy * k * .7, SIDES.tilt[0] - .08, SIDES.tilt[1] + .08); me.vt = mix(me.vt, dy * k * .7 / ms * 1000, .5);
      }
      ask();
    }
    function up(e) {
      const f = fingers.get(e.pointerId); if (!f) return; fingers.delete(e.pointerId); if (fingers.size < 2) pinch = null;
      if (e.type === 'pointercancel' || f.moved || fingers.size) { if (!fingers.size && !f.mouse && me.zoom <= 1.05) me.home = true; return ask(); }      // a finger only takes a peek; the picture goes back by itself
      if (e.target !== canvas) return;      // a tap on a name arrives as a click
      const w = whoAt(e.clientX, e.clientY), t = e.timeStamp; if (w) { tapped = 0; return pick(w); }
      if (t - tapped < 380 && hypot(e.clientX - tapAt[0], e.clientY - tapAt[1]) < 40) { me.home = true; tapped = 0; ask(); } else { tapped = t; tapAt = [e.clientX, e.clientY]; }
    }
    function wheel(e) {
      if (abs(e.deltaX) > abs(e.deltaY) && !e.ctrlKey) return;      // sideways turns the page
      e.preventDefault(); zoomTo(me.zoom * exp(-e.deltaY * (e.ctrlKey ? .010 : .0016) * (e.deltaMode === 1 ? 16 : 1)), e.clientX, e.clientY); ask();
    }
    const click = e => { const b = e.target.closest?.('.rlabel'), w = b && crew.find(w => w.label === b); if (!w || (ignore && e.detail)) { ignore = false; return; } pick(w); };      // the end of a drag is no tap; a keyboard click has no detail
    const off = []; const hear = (el, what, f, more) => { el.addEventListener(what, f, more); off.push(() => el.removeEventListener(what, f, more)); };
    for (const el of [canvas, labels]) { hear(el, 'pointerdown', down); hear(el, 'pointermove', move); hear(el, 'pointerup', up); hear(el, 'pointercancel', up); hear(el, 'wheel', wheel, { passive: false }); }
    hear(labels, 'click', click);
    canvas.style.touchAction = 'pan-x';
    // Phones take the graphics away from a page now and then. Three.js puts its own things back; the studio is ours.
    hear(canvas, 'webglcontextlost', e => { e.preventDefault(); lost = true; });
    hear(canvas, 'webglcontextrestored', () => {
      // Buffers and pictures of the lost graphics are gone already. Without this, three.js would delete them once more later on, and the browser would complain.
      for (const m of Object.values(it)) for (const x of [m, m.geometry, m.material, m.customDepthMaterial]) if (x) x._listeners = undefined;
      for (const x of [studio, studio?.texture, U.uSigns.value, key.shadow.map, key.shadow.map?.texture]) if (x) x._listeners = undefined;
      lost = false; stage(); R.info.autoReset = false; if (ready) reflections(); last = 0; ask();
    });
    document.fonts?.ready.then(() => { stale = true; ask(); });      // names are as wide as their letters

    /* ---------- every picture ---------- */
    let raf = 0, last = 0, now = 0, frames = 0, busy = 0, slow = 0, count = { fps: 0, at: 0, n: 0 }, drawn = { calls: 0, triangles: 0, lines: 0, points: 0 }, waits = 0, built = { ms: 0, longest: 0 };
    const MOVES = ['desk', 'body', 'head', 'antenna', 'lamp', ...WORN, 'left', 'right'], BENDS = ['from', 'over', 'to'], SPOT = ['x', 'y', 'z', 'yaw'];
    // While it is not shown, it still gets built and draws one picture nobody sees. That way the first swipe to it finds everything ready.
    const ask = () => { if (!raf && (on || !frames) && !dead && !lost) raf = requestAnimationFrame(tick); };
    function size() {
      const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return false;
      if (w === W && h === H) return true;
      W = w; H = h; zoom = H / 2 / Math.tan(LENS / 2); cam.aspect = W / H; stale = true; sharpen(dpr || min(devicePixelRatio || 1, 2)); return true;
    }
    function sharpen(d) { sharp = d; R.setPixelRatio(d); R.setSize(W, H, false); U.uDot.value = zoom * d; U.uSize.value.set(W * d, H * d); slow = 0; }
    function seatAll(fresh) {
      if (!ready || !crew.length || !size()) return;
      const a = free(), w = max(60, a.right - a.left), h = max(60, a.bottom - a.top), p = plan(crew.length, w, h);
      if (focused && room && !fresh) return aim();      // the panel over a robot in focus is not a new shape of page
      if (fresh || !room || !settled(room, p, w, h)) sit(p, fresh); else aim();
    }
    // The rest of the work after building: the graphics card prepares the shaders on the side while the page stays usable.
    const gate = gl.getExtension('KHR_parallel_shader_compile');
    const prepared = () => !gate || ++waits > 180 || R.info.programs.every(p => gl.getProgramParameter(p.program, gate.COMPLETION_STATUS_KHR));
    function build() {
      const t0 = clock(); while (steps.length && clock() - t0 < 6) steps.shift()();
      const ms = clock() - t0; built.ms += ms; built.longest = max(built.longest, ms); if (steps.length) return;
      ready = true; dress(); seatAll(true); if (!still) crew.forEach((w, i) => { w.rise = -1.7; w.up = .25 + (room ? room.seats[i].row * .12 : 0) + i * .045; });
      const t1 = clock(); if (room) { cam.position.set(0, 20, 30); R.compile(scene, cam); } built.ms += clock() - t0 - ms; built.longest = max(built.longest, clock() - t1);
    }
    function tick(ms) {
      raf = 0; if ((!on && frames) || dead || lost) return;
      if (!ready || (!frames && !prepared())) { if (!ready && crew.length) build(); return ready || crew.length ? ask() : undefined; }
      if (!room || !size()) return;
      const gap = last ? (ms - last) / 1000 : 1 / 60, dt = min(gap, .1), t0 = clock(); last = ms; if (!still) now += dt;
      try { draw(dt, now); } catch (e) { dead = true; return console.warn('The 3D office stopped.', e); }      // once is enough
      busy = busy ? mix(busy, clock() - t0, .08) : clock() - t0;
      count.n++; if (ms - count.at > 1000) { count.fps = round(count.n * 1000 / (ms - count.at)); count.at = ms; count.n = 0; }
      if (still || !on) return;
      // Too slow for a while: draw a little less sharp. Nobody notices that; everybody notices stutter.
      if (!dpr && gap < .3) { slow = ease(slow, gap > .0215 ? 1 : 0, 1.2, gap); if (slow > .8 && sharp > 1 && frames > 40) sharpen(max(1, sharp * .84)); }
      ask();
    }
    function draw(dt, t) {
      U.uTime.value = still ? 2.4 : t;
      if (flight < 1) {
        const was = flight; flight = min(1, flight + dt / 1.15); if (was < .42 && flight >= .42) ground(room);
        U.uFloor.value = abs(flight - .42) < .42 ? ramp(.05, .42, abs(flight - .42)) : 1;
        crew.forEach((w, i) => { const u = ramp(.08 + i * .012, .78 + i * .012, flight); for (const k of SPOT) w[k] = mix(w.from[k], w.to[k], u); w.y += sin(PI * u) * .5; });
      }
      look(t, dt); let lamps = false;
      for (let i = 0; i < crew.length; i++) {
        const w = crew[i]; if (w.up !== undefined) { const u = clamp((t - w.up) / .85, 0, 1), b = u - 1; w.rise = u < 1 ? -1.7 * (1 - (1 + 2.1 * b * b * b + 1.1 * b * b)) : 0; if (u === 1) w.up = undefined; if (still) { w.rise = 0; w.up = undefined; } }
        pose(w, i, t, dt); if (w.bea > .01) lamps = true;
      }
      for (const k of MOVES) it[k].instanceMatrix.needsUpdate = true;
      for (const k of BENDS) it.arm.geometry.attributes[k].needsUpdate = true;
      it.beam.visible = it.lamp.visible = lamps;
      if (still || frames % 2 === 0) R.shadowMap.needsUpdate = true;      // half as often is enough for shadows
      R.info.reset(); R.render(scene, cam); const r = R.info.render; if (r.calls >= drawn.calls || frames % 2 === 0) for (const k in drawn) drawn[k] = r[k];
      frames++; names();
    }

    return {
      set,
      focus(id) { const w = crew.find(w => w.id === id) || null; if (w === focused) return; focused = w; me.home = true; me.vy = me.vt = 0; if (w) greet(w); if (ready) { aim(); if (!w) seatAll(); } ask(); },
      talk(id, level = 0) { const w = crew.find(w => w.id === id) || null; if (talker && talker !== w) talker.voiceGoal = 0; talker = w; if (w) w.voiceGoal = clamp(+level || 0, 0, 1); ask(); },
      inset(i) { const next = { ...inset, ...i }; if (['top', 'right', 'bottom', 'left'].every(k => next[k] === inset[k])) return; inset = next; if (ready) seatAll(); ask(); },
      run(yes) { on = !!yes; last = 0; if (on || !frames) ask(); else { cancelAnimationFrame(raf); raf = 0; } },
      resize() { if (size() && ready) seatAll(); ask(); },
      stats: () => ({ fps: still ? 0 : count.fps, dpr: sharp, ...drawn, frames, ms: +busy.toFixed(2), build: round(built.ms), longest: round(built.longest), robots: crew.length, rows: room?.rows || [] }),
      dispose() {
        if (dead) return; dead = true; cancelAnimationFrame(raf); off.forEach(f => f()); crew.forEach(w => w.label.remove()); canvas.style.cursor = '';
        for (const m of Object.values(it)) { m.geometry.dispose(); m.material.dispose(); m.customDepthMaterial?.dispose(); } studio?.dispose(); U.uSigns.value?.dispose(); key.shadow.map?.dispose(); R.dispose();
      },
    };
  }

  const Office = { mount, plan, settled, outline, frame, arrange, acts, typing, blink, wave, NAME, MOST };
  if (typeof module === 'object' && module.exports) module.exports = Office; else root.Office = Office;
})(globalThis);
