// The front screen: a constellation of light that turns slowly in deep space. Its six brightest hubs are Timothy's domains (see Crew.domains),
// and Jarvis lives in the web of small nodes between them: the whole mesh answers when he listens, thinks and speaks.
// Every place is worked out once and stays in the graphics chip. All movement happens in the shaders, so a frame is a handful of numbers
// and a dozen draw calls, and a phone stays cool.
// One finger turns the whole thing, two zoom and move it, and a quick flick to the side leads to the next page.
// The labels are real buttons on top of the picture, so they are always sharp, can be tapped, and a screen reader finds them.
(root => {
  const TAU = Math.PI * 2, AMBER = '#ffc24a', WAVES = 6;
  const TURN = .07, TILT = .09, FAR = 4.2;      // radians a second (one turn takes about 90 seconds), looking down a little, and how far away the camera is
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), mix = (a, b, k) => a + (b - a) * k;
  const soft = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  // The same numbers every time, so the mesh looks the same every time it opens.
  const random = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  /* ---------- colour ---------- */
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  function hue([r, g, b]) { const hi = Math.max(r, g, b), d = hi - Math.min(r, g, b) || 1; return ((hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d) + 6) % 6; }
  // All the colours on one wheel in the order of the rainbow. A line between any two of them follows the wheel the short way round,
  // so it runs through clean neon in between and never through grey.
  function wheel(colors) {
    const list = colors.map(rgb), n = list.length, order = list.map((_, i) => i).sort((a, b) => hue(list[a]) - hue(list[b])), at = [];
    order.forEach((c, i) => { at[c] = i; });
    return {
      at,
      way: (from, to) => ((to - from) % n + n * 1.5) % n - n / 2,
      paint(tone, out, o, scale = 1) {
        const t = (tone % n + n) % n, a = list[order[Math.floor(t) % n]], b = list[order[(Math.floor(t) + 1) % n]], k = t % 1;
        for (let i = 0; i < 3; i++) out[o + i] = Math.sqrt(mix(a[i] * a[i], b[i] * b[i], k)) * scale;      // mixed as light, so the middle stays bright
      },
    };
  }

  /* ---------- the shape of the mesh ----------
     Hubs from top to bottom. All at different heights, and neighbours in height on opposite sides: however far the mesh has turned,
     no hub is ever right on top of another one, and there is always one near, one far, one left and one right. */
  const REACH = [.74, .98, 1, .94, 1, .8];
  const spots = n => Array.from({ length: n }, (_, i) => {
    const a = (i % 2 * 180 + Math.floor(i / 2) * 360 / n) / 360 * TAU, r = REACH[i % REACH.length];
    return [Math.sin(a) * r, n > 1 ? 1 - 2 * i / (n - 1) : 0, Math.cos(a) * r];
  });
  const curve = (p, t, i) => { const u = 1 - t; return u * u * u * p[0][i] + 3 * u * u * t * p[1][i] + 3 * u * t * t * p[2][i] + t * t * t * p[3][i]; };
  // Small wire shapes, one for each hub. The edges of all of these are simply the shortest distances between their corners.
  const PHI = (1 + Math.sqrt(5)) / 2, both = (a, b, c) => { const out = []; for (const x of a ? [-a, a] : [0]) for (const y of b ? [-b, b] : [0]) for (const z of c ? [-c, c] : [0]) out.push([x, y, z]); return out; };
  const round3 = (a, b, c) => [...both(a, b, c), ...both(b, c, a), ...both(c, a, b)];
  const SOLIDS = [round3(0, 1, PHI), both(1, 1, 1), round3(1, 0, 0), [...both(1, 1, 1), ...round3(0, 1 / PHI, PHI)], round3(1, 1, 0), round3(0, 1, PHI)];
  function edges(points) {
    const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), all = [], size = Math.hypot(...points[0]);
    for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) all.push([far(points[i], points[j]), points[i], points[j]]);
    const least = Math.min(...all.map(e => e[0]));
    return all.filter(e => e[0] < least * 1.01).map(e => [e[1].map(v => v / size), e[2].map(v => v / size)]);
  }

  // Everything that is in the mesh. A place is kept as two parts, because the whole is stretched to fit the screen and a cluster must stay round:
  // b is where in the whole it belongs (-1..1), o is where it is from there (1 is the size of a cluster).
  // form and size are only used here to know who is near whom.
  function weave({ colors, nodes: N, links: L, form: [fx, fy], size, seed = 20 }) {
    const rnd = random(seed), bell = () => (rnd() + rnd() + rnd()) / 1.5 - 1, hubs = spots(colors.length), n = hubs.length, tones = wheel(colors);
    const dots = [], ties = [], add = (b, o, tone, hub, r, light, at) => dots.push({ b, o, tone, hub, r, light, at }) - 1;
    const tie = (i, j, light, wide) => ties.push({ i, j, light, wide });
    const little = () => .66 + 2.2 * rnd() ** 6, dim = () => .3 + .7 * rnd() ** 2;      // many small faint ones, a few large bright ones
    hubs.forEach((h, i) => add(h, [0, 0, 0], tones.at[i], i, 1.4, 1, 0));

    // Long nerves between the hubs. They bend around the middle instead of all crossing in it.
    const nerves = [];
    for (let step = 1; step <= 2; step++) for (let i = 0; i + step < n; i++) {
      const a = hubs[i], b = hubs[i + step], mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2, far = Math.hypot(mx, mz), dx = b[0] - a[0], dz = b[2] - a[2], d = Math.hypot(dx, dz) || 1, side = i % 2 ? 1 : -1;
      const ox = far > .3 ? mx / far : -dz / d * side, oz = far > .3 ? mz / far : dx / d * side, bow = .5 + .3 * rnd(), lift = bell() * .16;
      const p = [a, [mix(a[0], b[0], .26) + ox * bow, mix(a[1], b[1], .22) + lift, mix(a[2], b[2], .26) + oz * bow], [mix(a[0], b[0], .74) + ox * bow, mix(a[1], b[1], .78) + lift, mix(a[2], b[2], .74) + oz * bow], b];
      nerves.push({ a: i, b: i + step, p, tone: tones.at[i], way: tones.way(tones.at[i], tones.at[i + step]) });
    }

    // A cluster grows the way a nerve cell does: branches reach out from the hub, bend, and split.
    const each = Math.floor(N * .62 / n);
    hubs.forEach((h, i) => {
      const shade = (o, out) => tones.at[i] + out * (1.15 * Math.sin(o[0] * 2.6 + i * 1.9) + .85 * Math.sin(o[1] * 3.1 + o[2] * 2.2 + i)) + bell() * .5;
      const mine = [i], end = dots.length + each, arms = nerves.filter(v => v.a === i || v.b === i).length + 5;
      const grow = (from, dir, steps, r, power) => {
        let prev = from, d = dir.slice();
        for (let s = 0; s < steps && dots.length < end; s++) {
          d = d.map(v => v + bell() * .42); const len = Math.hypot(...d) || 1, stride = r * (1 + s * .22) * (.8 + rnd() * .5);
          const o = dots[prev].o.map((v, k) => v + d[k] / len * stride), out = Math.hypot(...o);
          const k = add(h, o, shade(o, out), i, little() * (1 - s * .05), dim() * (1.1 - out * .4), out * .5);
          tie(prev, k, power * (1 - s / steps * .6), 1.1 - s / steps * .5); mine.push(k);
          if (s > 0 && rnd() < .42) grow(k, d.map(v => v / len + bell() * 1.3), 2 + Math.floor(rnd() * 2), r * .8, power * .6);
          prev = k;
        }
      };
      for (let k = 0; k < arms; k++) { const y = 1 - 2 * (k + .5) / arms, a = k * 2.39996 + i * 1.7, q = Math.sqrt(1 - y * y); grow(i, [Math.cos(a) * q + bell() * .3, y + bell() * .3, Math.sin(a) * q + bell() * .3], 4 + Math.floor(rnd() * 3), .15, 1); }
      // Loose ones in between, never too close together: that is what turns into a white blob.
      for (let tries = 0; dots.length < end && tries < each * 30; tries++) {
        const r = .16 + .8 * rnd() ** .85, u = rnd() * 2 - 1, a = rnd() * TAU, q = Math.sqrt(1 - u * u), o = [Math.cos(a) * q * r, u * r, Math.sin(a) * q * r];
        if (mine.some(k => { const p = dots[k].o; return (p[0] - o[0]) ** 2 + (p[1] - o[1]) ** 2 + (p[2] - o[2]) ** 2 < .1 ** 2; })) continue;
        mine.push(add(h, o, shade(o, r), i, little(), dim() * (1 - r * .45), r * .5));
      }
    });
    // Loose tissue along the nerves, and some anywhere.
    const tissue = Math.floor(N * .25);
    for (let k = 0; k < tissue; k++) {
      if (k % 5 === 4) { const a = rnd() * TAU, u = rnd() * 2 - 1, r = Math.cbrt(rnd()) * 1.05, q = Math.sqrt(1 - u * u); add([Math.cos(a) * q * r, u * r, Math.sin(a) * q * r], [0, 0, 0], rnd() * n, n, little(), dim() * .8, .6 + rnd() * .3); continue; }
      const v = nerves[k % nerves.length], t = .1 + .8 * rnd();
      add([curve(v.p, t, 0), curve(v.p, t, 1), curve(v.p, t, 2)], [bell() * .5, bell() * .5, bell() * .5], v.tone + v.way * t + bell() * 1.1, n, little(), dim() * .85, .45 + rnd() * .35);
    }
    // A faint halo far around it.
    const inner = dots.length;
    while (dots.length < N) { const a = rnd() * TAU, u = rnd() * 2 - 1, r = 1.2 + rnd() ** 1.6 * 1.1, q = Math.sqrt(1 - u * u); add([Math.cos(a) * q * r, u * r * .95, Math.sin(a) * q * r], [0, 0, 0], rnd() * n, n, little() * .9, dim() * .6, .8 + rnd() * .2); }

    // Who is near whom, with the shape it really has on this screen.
    const count = dots.length, K = 9, X = new Float32Array(count), Y = new Float32Array(count), Z = new Float32Array(count), near = [], reach = new Float32Array(count), far = new Float32Array(K);
    dots.forEach((d, i) => { X[i] = d.b[0] * fx + d.o[0] * size; Y[i] = d.b[1] * fy + d.o[1] * size; Z[i] = d.b[2] * fx + d.o[2] * size; });
    const gap = (i, j) => { const x = X[i] - X[j], y = Y[i] - Y[j], z = Z[i] - Z[j]; return Math.sqrt(x * x + y * y + z * z); };
    for (let i = 0; i < count; i++) {
      const best = new Int32Array(K).fill(-1), px = X[i], py = Y[i], pz = Z[i]; far.fill(1e9);
      for (let j = 0; j < count; j++) {
        const x = X[j] - px, y = Y[j] - py, z = Z[j] - pz, d = x * x + y * y + z * z;
        if (d >= far[K - 1] || j === i) continue;
        let k = K - 1; while (k > 0 && far[k - 1] > d) { best[k] = best[k - 1]; far[k] = far[k - 1]; k--; }
        best[k] = j; far[k] = d;
      }
      near.push(best); reach[i] = Math.sqrt(far[4]);
    }
    // A line is drawn first where nothing sits between its two ends. That gives the open triangles of a star chart instead of a hairball.
    const taken = new Set(ties.map(t => t.i < t.j ? t.i * count + t.j : t.j * count + t.i)), degree = new Uint8Array(count), room = Uint8Array.from(dots, (_, i) => i < n ? 0 : 3 + Math.floor(rnd() * 4.5)), found = [];
    ties.forEach(t => { degree[t.i]++; degree[t.j]++; });
    for (let i = 0; i < count; i++) for (const j of near[i]) {
      if (i > j && near[j].includes(i)) continue;
      const d = gap(i, j); let grade = 0;
      for (let q = 0; q < K * 2 && grade < 2; q++) { const k = q < K ? near[i][q] : near[j][q - K]; if (k === i || k === j) continue; const a = gap(i, k), b = gap(j, k); if (a < d && b < d) grade = 2; else if (a * a + b * b < d * d) grade = 1; }
      found.push({ i, j, d, grade, score: grade * 3 + d / (reach[i] + reach[j]) });
    }
    found.sort((a, b) => a.score - b.score);
    for (const f of found) {
      if (ties.length >= L) break; const key = Math.min(f.i, f.j) * count + Math.max(f.i, f.j);
      if (taken.has(key) || degree[f.i] >= room[f.i] || degree[f.j] >= room[f.j] || f.d > size * (f.i >= inner || f.j >= inner ? .62 : .66)) continue;
      taken.add(key); degree[f.i]++; degree[f.j]++;
      tie(f.i, f.j, (dots[f.i].hub < n && dots[f.j].hub < n ? 1 : f.i >= inner || f.j >= inner ? .4 : .7) * [.95, .6, .36][f.grade] * (.4 + .6 * rnd()) * clamp(1.25 - f.d / size * 1.1, .25, 1), rnd() < .06 ? 1.2 : .7);
    }
    // Here and there three lines that meet hold a pane of faint light, like a cut stone.
    const joined = Array.from({ length: count }, () => new Set()), panes = [];
    for (const t of ties) { joined[t.i].add(t.j); joined[t.j].add(t.i); }
    for (const t of ties) for (const k of joined[t.i]) if (k > t.i && k > t.j && t.i >= n && t.j >= n && joined[t.j].has(k) && rnd() < .42 && gap(t.i, t.j) + gap(t.i, k) + gap(t.j, k) < size * 1.15) panes.push([t.i, t.j, k]);
    return { hubs, tones, nerves, dots, ties, panes };
  }

  /* ---------- keeping the labels apart ----------
     Labels next to each other may be at any height. The closer two of them come sideways, the more height there has to be between them, and by
     the time they could touch it is a whole label. Which of the two is the upper one can only change while they are well apart sideways.
     With that, everything is pushed just far enough down, in a second try just far enough up, and the middle of the two is used. Both tries
     keep all the distances, so their middle does too. And as it is all made of sums, largest and smallest, a label glides and never jumps.
     row: the labels from top to bottom, { x, w, h, want, lane } in pixels. Sets their y, between lo and hi. The order in row is kept for the next time.
     aside: from this far apart sideways they no longer care about each other. */
  function need(a, b, gap, aside) {
    if (a.lane !== b.lane) return -1e6;
    const k = Math.max(b.x - a.x - a.w, a.x - b.x - b.w) / aside;
    return k <= 0 ? a.h + gap : k < .5 ? (a.h + gap) * (1 - soft(0, .5, k)) : k < 1 ? -4000 * (k - .5) ** 2 : -1e6;
  }
  function settle(row, gap, lo, hi, aside = 120) {
    const n = row.length;
    for (let i = 1; i < n; i++) { const a = row[i - 1], b = row[i]; if (a.want > b.want + 6 && need(a, b, gap, aside) < b.want - a.want - 1) { row[i - 1] = b; row[i] = a; } }
    for (let i = 0; i < n; i++) { let y = Math.max(lo, row[i].want); for (let j = 0; j < i; j++) y = Math.max(y, row[j].down + need(row[j], row[i], gap, aside)); row[i].down = y; }
    for (let i = n - 1; i >= 0; i--) { let y = Math.min(hi - row[i].h, row[i].down); for (let j = i + 1; j < n; j++) y = Math.min(y, row[j].down - need(row[i], row[j], gap, aside)); row[i].down = y; }
    for (let i = n - 1; i >= 0; i--) { let y = Math.min(hi - row[i].h, row[i].want); for (let j = i + 1; j < n; j++) y = Math.min(y, row[j].up - need(row[i], row[j], gap, aside)); row[i].up = y; }
    for (let i = 0; i < n; i++) { let y = Math.max(lo, row[i].up); for (let j = 0; j < i; j++) y = Math.max(y, row[j].up + need(row[j], row[i], gap, aside)); row[i].up = y; row[i].y = (row[i].down + y) / 2; }
  }

  /* ---------- shaders ----------
     Light is laid over light softly (source + what is left of the background), so a crowded spot glows in colour instead of burning out to white.
     All speeds fit a whole number of times into one round of the clock: nothing jumps when it starts over. */
  const ROUND = 4096, beat = w => (Math.round(w * ROUND / TAU) * TAU / ROUND).toFixed(7), often = w => (Math.round(w * ROUND) / ROUND).toFixed(7);
  const SWELL = .024, SWAY = [.41, .33, .37].map(beat);
  const COMMON = `
uniform float uTime, uFlow, uSize, uLens, uDpr, uFocus, uDeep, uBorn, uThink, uGlow;
uniform vec2 uForm, uHalf;
uniform vec4 uWave[WAVES];
uniform float uPower[WAVES], uHeat[HUBS + 1], uAsk[HUBS + 1], uSpin[HUBS + 1];
// Where something is: its part of the whole, stretched to fit the screen, plus where it is from there, plus a slow swell through everything.
vec3 place(vec3 b, vec3 o) {
  vec3 p = b * uForm.xyx + o * uSize;
  return p + ${SWELL} * vec3(sin(p.y * 2.3 + uTime * ${SWAY[0]}), sin(p.z * 1.9 + p.x * 1.3 + uTime * ${SWAY[1]}), sin(p.x * 2.1 + uTime * ${SWAY[2]}));
}
// Rings of light on their way out through the mesh light up what they pass.
float waves(vec3 p) { float s = 0.; for (int i = 0; i < WAVES; i++) { float d = (distance(p, uWave[i].xyz) - uWave[i].w) * 5.; s += uPower[i] * exp(-d * d); } return s; }
// Bright in front, nearly nothing far behind, and gone before it can touch the lens.
float shade(float d) { return mix(1.45, .1, smoothstep(-1.1, 1.25, (d - uFocus) / uDeep)) * smoothstep(.3, .9, d); }
// When the page opens, everything appears from the hubs outward.
float born(float at) { return smoothstep(at, at + .25, uBorn); }
// While Jarvis thinks, the colours shimmer from violet to white.
vec3 mind(vec3 c, vec3 p) { float s = .5 + .5 * sin(dot(p, vec3(5.1, 3.7, 4.3)) + uFlow * ${beat(2.2)}); return mix(c, mix(vec3(.5, .3, 1.), vec3(1.), s * s * s * s), uThink * (.4 + .35 * s)); }
`;
  const SKY = [`
void main() { gl_Position = vec4(position.xy, 0., 1.); }`, `
uniform sampler2D uMist; uniform vec2 uHalf, uStray; uniform vec3 uHaze[HUBS], uTint[HUBS]; uniform float uBorn;
void main() {
  vec2 p = gl_FragCoord.xy, q = (p - uHalf) / max(uHalf.x, uHalf.y);
  float a = texture2D(uMist, q * .2 + uStray * .06 + .13).r, b = texture2D(uMist, q * .43 - uStray * .05 + .61).g, m = smoothstep(.42, 1.05, a * .75 + b * .45);
  vec3 c = vec3(.0078, .0137, .0353) + m * mix(vec3(.085, .022, .16), vec3(0., .075, .125), smoothstep(.3, .7, b));
  for (int i = 0; i < HUBS; i++) { vec2 d = (p - uHaze[i].xy) / uHaze[i].z; c += uTint[i] * exp(-dot(d, d) * 2.2) * (.35 + 1.3 * a * (.5 + b)); }
  c *= 1. - .45 * dot(q, q);
  // A grain finer than one step of brightness, so the slow gradients show no bands.
  float n = fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))), k = fract(52.9829189 * fract(dot(p + 31.7, vec2(.00583715, .06711056))));
  gl_FragColor = vec4(c + (n + k - 1.) / 255., 1.);
}`];
  // Stars in three layers that move at different speeds. What leaves on one side comes back in on the other, so space never ends.
  const STARS = [`
uniform vec2 uStray, uHalf; uniform float uRoll, uDpr, uTime; attribute vec4 aC, aX;      // aX: radius, softness, speed and start of its twinkle
varying vec3 vCol; varying float vSoft;
void main() {
  vec2 s = (fract(position.xy + uStray * position.z) * 2.3 - 1.15) * uHalf; float c = cos(uRoll), n = sin(uRoll), r = max(aX.x * uDpr, .5);
  vCol = aC.rgb * aC.a * (.74 + .26 * sin(uTime * aX.z + aX.w)); vSoft = aX.y;
  gl_Position = vec4(vec2(s.x * c - s.y * n, s.x * n + s.y * c) / uHalf, 0., 1.); gl_PointSize = r * 2. * 2.4;
}`, `
varying vec3 vCol; varying float vSoft;
void main() {
  float d = length(gl_PointCoord * 2. - 1.); if (d > 1.) discard;
  float h = 1. - d; gl_FragColor = vec4(vCol * mix(smoothstep(.55, .25, d) + h * h * h * .5, smoothstep(1., .2, d) * (.8 + .4 * smoothstep(.2, .7, d)), vSoft), 1.);
}`];
  const DOTS = [`
attribute vec3 aO; attribute vec4 aC, aX;      // aX: radius in pixels, hub, a number of its own, when it appears
varying vec3 vCol; varying float vLight, vCore;
void main() {
  vec3 p = place(position, aO); vec4 mv = modelViewMatrix * vec4(p, 1.);
  float d = max(-mv.z, .05), near = uFocus / d, w = waves(p), heat = uHeat[int(aX.y + .5)];
  // Out of focus it gets larger and fainter, like through a real lens.
  float r = aX.x * uDpr * near * (1. + .35 * min(w, 1.)), blur = uDpr * (max(near - 1.12, 0.) * 2.6 + max(.86 - near, 0.) * 1.1), wide = max(r + blur, .62);
  float twinkle = .82 + .18 * sin(uTime * (.5 + aX.z * 1.6) + aX.z * 60.);
  vLight = (aC.a * twinkle * (1. + heat * .45) * uGlow + w * .8) * shade(d) * born(aX.w) * pow(r / wide, 1.5);
  vCol = mind(aC.rgb, p); vCore = 1. / 3.4;
  gl_Position = projectionMatrix * mv; gl_PointSize = wide * 2. * 3.4;
}`, `
varying vec3 vCol; varying float vLight, vCore;
void main() {
  float d = length(gl_PointCoord * 2. - 1.); if (d > 1.) discard;
  float core = smoothstep(vCore * 1.3, vCore * .6, d), halo = 1. - d; halo *= halo * halo * .4;
  gl_FragColor = vec4((mix(vCol, vec3(1.), .5 * core) * core + vCol * halo) * vLight, 1.);
}`];
  // Lines are thin strips that always face the camera. Lines from the graphics chip itself are one pixel wide, jagged, and different on every phone.
  const LINES = [`
attribute vec3 aB0, aO0, aB1, aO1; attribute vec4 aC0, aC1, aX, aY;      // aX: hub at each end, width, kind (0 web, 1 nerve, 2 wire shape). aY: when each end appears, how far along its nerve each end is
varying vec3 vCol; varying vec4 vLine; varying vec2 vRun;
vec3 spin(vec3 o, float a) { float c = cos(a), s = sin(a), k = cos(a + 1.), q = sin(a + 1.); o = vec3(o.x * c - o.z * s, o.y, o.x * s + o.z * c); return vec3(o.x, o.y * k - o.z * q, o.y * q + o.z * k); }
void main() {
  float a = uTime * ${beat(.26)} + aX.x * 1.3, end = position.x; vec3 o0 = aO0, o1 = aO1; if (aX.w > 1.5) { o0 = spin(o0, a); o1 = spin(o1, a); }
  vec3 p = place(aB0, o0), q = place(aB1, o1); float b0 = born(aY.x), b1 = born(aY.y); q = mix(p, q, b1);      // a new line grows out of its first end
  vec4 mp = modelViewMatrix * vec4(p, 1.), mq = modelViewMatrix * vec4(q, 1.);
  if (mp.z > -.2 || mq.z > -.2) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec4 cp = projectionMatrix * mp, cq = projectionMatrix * mq; vec2 way = cq.xy / cq.w * uHalf - cp.xy / cp.w * uHalf; float len = length(way); way = len > .001 ? way / len : vec2(1., 0.);
  vec4 c = mix(cp, cq, end); float d = -mix(mp.z, mq.z, end), near = uFocus / d;
  vec3 here = mix(p, q, end); float w = waves(here), heat = mix(uHeat[int(aX.x + .5)], uHeat[int(aX.y + .5)], end), nerve = aX.w > .5 && aX.w < 1.5 ? 1. : 0.;
  float wide = aX.z * .5 * uDpr * clamp(near, .6, 1.7), blur = uDpr * max(near - 1.35, 0.) * .9, skirt = nerve * uDpr * 4. * clamp(near, .6, 1.6), reach = wide + blur + skirt + 1.;
  float light = mix(aC0.a, aC1.a, end) * (1. + heat * .5) * uGlow + w * (aX.w > 1.5 ? .3 : .55);
  vLine = vec4(position.y * reach, wide, blur, skirt); vRun = vec2(end, nerve > 0. ? mix(aY.z, aY.w, end) : -1.);
  vCol = mind(mix(aC0.rgb, aC1.rgb, end), here) * light * shade(d) * b0 * min(1., b1 * 4.) * wide / (wide + blur);
  c.xy += vec2(-way.y, way.x) * position.y * reach / uHalf * c.w; gl_Position = c;
}`, `
uniform float uFlow; varying vec3 vCol; varying vec4 vLine; varying vec2 vRun;
void main() {
  float d = abs(vLine.x), w = vLine.y, line = min(clamp((w + .5 + vLine.z - d) / (1. + vLine.z), 0., 1.), 2. * w), run;
  if (vRun.y >= 0.) {      // light runs along the nerves
    float f = fract(vRun.y * 1.6 - uFlow * ${often(.13)}), f2 = f * f; run = .55 + 2.5 * f2 * f2 * f2 * f2 * smoothstep(1., .97, f);
    line += .2 * exp(-d * d / (vLine.w * vLine.w * .16)) * run;
  } else run = 1. - .62 * sin(3.14159 * vRun.x) * sin(3.14159 * vRun.x);      // and gathers at the ends of all the others
  gl_FragColor = vec4(vCol * line * run, 1.);
}`];
  const PANES = [`
attribute vec3 aO; attribute vec4 aC, aX; varying vec3 vCol;      // aX: hub, a number of its own, when it appears
void main() {
  vec3 p = place(position, aO); vec4 mv = modelViewMatrix * vec4(p, 1.); float d = -mv.z;
  vCol = mind(aC.rgb, p) * (aC.a * (.7 + .3 * sin(uTime * (.3 + aX.y * .5) + aX.y * 40.)) * (1. + uHeat[int(aX.x + .5)] * .6) * uGlow + waves(p) * .16) * shade(d) * smoothstep(.9, 2.2, d) * born(aX.z); gl_Position = projectionMatrix * mv;
}`, `
varying vec3 vCol; void main() { gl_FragColor = vec4(vCol, 1.); }`];
  // Sparks on their way from hub to hub: a point of light that draws a short tail behind it.
  const SPARKS = [`
attribute vec3 aP0, aP1, aP2, aP3, aO0, aO1; attribute vec4 aC0, aC1, aX, aY;      // aX: speed, start, how busy it must be before this one runs, radius. aY: hub at each end, how long its tail is
varying vec3 vCol; varying vec3 vAt;
vec4 path(float t) { float u = 1. - t; return modelViewMatrix * vec4(place(u * u * u * aP0 + 3. * u * u * t * aP1 + 3. * u * t * t * aP2 + t * t * t * aP3, mix(aO0, aO1, t)), 1.); }
void main() {
  float t = fract(uFlow * aX.x + aX.y), end = position.x; vec4 mp = path(max(0., t - aY.z)), mq = path(t); float d = max(-mq.z, .05);
  float busy = .34 + .66 * mix(uHeat[int(aY.x + .5)], uHeat[int(aY.y + .5)], t) + uThink * .5, light = smoothstep(0., .06, t) * smoothstep(1., .94, t) * smoothstep(aX.z - .04, aX.z + .04, busy) * min(shade(d) * 1.4, 1.35) * step(.9, uBorn);
  if (mp.z > -.2 || mq.z > -.2 || light < .004) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec4 cp = projectionMatrix * mp, cq = projectionMatrix * mq; vec2 p = cp.xy / cp.w * uHalf, q = cq.xy / cq.w * uHalf, way = q - p; float len = length(way), r = max(aX.w * uDpr * clamp(uFocus / d, .5, 2.2), .7); way = len > .01 ? way / len : vec2(1., 0.);
  vec2 at = mix(p, q, end) + way * (end * 2. - 1.) * r * 3.6 + vec2(-way.y, way.x) * position.y * r * 3.6;
  vAt = vec3(dot(at - q, way), dot(at - q, vec2(-way.y, way.x)), len) / r; vCol = mind(mix(aC0.rgb, aC1.rgb, t), mq.xyz) * light; gl_Position = vec4(at / uHalf, 0., 1.);
}`, `
varying vec3 vCol; varying vec3 vAt;
void main() {
  float e = dot(vAt.xy, vAt.xy), k = clamp(1. + vAt.x / max(vAt.z, .01), 0., 1.) * step(vAt.x, 0.), tail = k * k * exp(-vAt.y * vAt.y * mix(9., 2.2, k)), head = exp(-e * 1.5);
  gl_FragColor = vec4(vCol * (tail * .8 + head * .8 + exp(-e * .42) * .22) + (head * .75 + tail * k * .3) * dot(vCol, vec3(.4)), 1.);
}`];
  // The hubs: a small white-hot core, a glow in the domain's colour, and a hint of the streak a film lens makes.
  const GLOWS = [`
attribute vec3 aB; attribute vec4 aC; attribute float aHub; varying vec2 vP; varying vec3 vCol; varying float vLight, vHeat;
void main() {
  vec3 p = place(aB, vec3(0.)); vec4 mv = modelViewMatrix * vec4(p, 1.), c = projectionMatrix * mv; float d = max(-mv.z, .2);
  vHeat = uHeat[int(aHub + .5)]; vP = position.xy; vCol = mind(aC.rgb, p);
  vLight = mix(1.1, .56, smoothstep(-1., 1.1, (d - uFocus) / uDeep)) * (.8 + .3 * vHeat + min(waves(p), 1.) * .5) * mix(1., uGlow, .7) * smoothstep(0., .3, uBorn) * smoothstep(.3, .9, d);
  c.xy += position.xy * uSize * (1. + .12 * vHeat) * uLens / uHalf; gl_Position = c;
}`, `
varying vec2 vP; varying vec3 vCol; varying float vLight, vHeat;
void main() {
  float r = length(vP), rim = max(0., 1. - r), core = exp(-r * r * 900.), inner = exp(-r * 13.) * (.85 + .3 * vHeat), halo = rim * rim * rim * .16;
  float streak = exp(-abs(vP.y) * 95.) * exp(-abs(vP.x) * 5.5) * .4 * rim;
  gl_FragColor = vec4((vCol * (inner + halo + streak) + core * 1.1) * vLight, 1.);
}`];
  // Hairline rings: two around every hub, and the ripples that go out while Jarvis listens.
  const RINGS = [`
attribute vec3 aB, aU, aV; attribute vec4 aC, aX;      // aX: radius, kind (0 orbit, 1 arcs, 2 ripple), hub or wave, a number of its own
varying vec2 vP; varying vec3 vCol; varying vec3 vX;
void main() {
  int i = int(aX.z + .5); vec3 at; float r, light;
  if (aX.y > 1.5) { at = uWave[i].xyz; r = uWave[i].w; light = min(uPower[i], 1.) * smoothstep(.05, .4, r); vX = vec3(2., 0., 0.); vCol = aC.rgb; }
  else {
    float ask = aX.y > .5 ? uAsk[i] : 0.; at = place(aB, vec3(0.)); r = aX.x * uSize * (1. + .05 * sin(uTime * ${beat(1.6)} + aX.w * 6.) * uHeat[i]) * smoothstep(0., .5, uBorn);
    light = aC.a * (.75 + .55 * uHeat[i]) * (1. + .5 * ask); vCol = mix(aC.rgb, vec3(1., .7, .2), ask);      // amber: something here waits for him
    vX = vec3(aX.y, (aX.y > .5 ? -.45 : 1.) * uSpin[i] + aX.w, aX.y > .5 ? ask : uHeat[i]);
  }
  vP = position.xy * 1.35; vec4 mv = aX.y > 1.5 ? modelViewMatrix * vec4(at, 1.) + vec4(vP.x, vP.y * .4, vP.y * .917, 0.) * r : modelViewMatrix * vec4(at + (aU * vP.x + aV * vP.y) * r, 1.);
  float flat_ = aX.y > 1.5 ? 1. : abs(dot(normalize(cross(mat3(modelViewMatrix) * aU, mat3(modelViewMatrix) * aV)), normalize(mv.xyz)));      // seen exactly from the side there is nothing left to draw
  vCol *= min(light * mix(1.3, .3, smoothstep(-1.1, 1.1, (-mv.z - uFocus) / uDeep)), .95) * smoothstep(.3, .9, -mv.z) * smoothstep(.05, .2, flat_); gl_Position = projectionMatrix * mv;
}`, `
uniform float uDpr; varying vec2 vP; varying vec3 vCol; varying vec3 vX;
void main() {
  // How many pixels it is to the line, however much the ring is tilted.
  float r = length(vP), px = max(length(vec2(dFdx(r), dFdy(r))), 1e-5), d = abs(r - 1.) / px, w = .45 * uDpr, line = min(clamp(w + .5 - d, 0., 1.), 2. * w) + exp(-d * d / (9. * uDpr * uDpr)) * .1, mote = 0.;
  if (vX.x < 1.5) {
    float a = atan(vP.y, vP.x) / 6.2831853, f = fract(a - vX.y), at = vX.y * 6.2831853; vec2 q = (vP - vec2(cos(at), sin(at))) / px; float e = dot(q, q) / (uDpr * uDpr);
    if (vX.x < .5) { line *= .2 + .8 * f * f * f; mote = exp(-e / 3.4) * (.35 + .65 * vX.z); }
    else { f = fract(f * 3.); line *= smoothstep(0., .03, f) * smoothstep(.72, .69, f) * (.5 + .5 * vX.z); mote = exp(-e / 5.) * vX.z * 1.6; }
  }
  gl_FragColor = vec4(vCol * (line + mote), 1.);
}`];
  // Stars that are really there, near and far on all sides, so that space turns along with the mesh.
  const DEEP = [`
uniform float uFocus, uDpr, uTime, uBorn; attribute vec4 aC, aX; varying vec3 vCol;      // aX: size, speed and start of its twinkle
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.); float d = -mv.z;
  vCol = aC.rgb * aC.a * (.7 + .3 * sin(uTime * aX.y + aX.z)) * smoothstep(1.2, 2.6, d) * smoothstep(16., 7., d) * smoothstep(0., .8, uBorn);
  gl_Position = d < .3 ? vec4(2., 2., 2., 1.) : projectionMatrix * mv; gl_PointSize = clamp(aX.x * uDpr * uFocus / max(d, .3), 1.2, 9. * uDpr);
}`, `
varying vec3 vCol;
void main() { float d = length(gl_PointCoord * 2. - 1.); if (d > 1.) discard; float h = 1. - d; gl_FragColor = vec4(vCol * (smoothstep(.5, .12, d) + h * h * .45), 1.); }`];
  // The floor: a grid of light far below, with rings that run outward over it. It ends in the dark on all sides.
  const FLOOR = [`
uniform vec2 uForm; varying vec2 vP;
void main() { vP = position.xy * 7.; gl_Position = projectionMatrix * modelViewMatrix * vec4(vP.x, -1.34 * uForm.y, vP.y, 1.); }`, `
uniform float uFlow, uBorn, uThink, uGlow; varying vec2 vP;
float mesh(vec2 p, float wide) { vec2 px = max(fwidth(p), 1e-5), d = abs(fract(p - .5) - .5) / px, l = clamp(wide + .5 - d, 0., 1.) * clamp(1.4 - px * 2.2, 0., 1.); return max(l.x, l.y); }
void main() {
  float r = length(vP), dim = exp(-r * .52) * smoothstep(0., 1.2, uBorn); if (dim < .012) discard;
  float f = fract(r * .34 - uFlow * ${often(.11)}), run = pow(f, 9.) * smoothstep(1., .98, f), fine = mesh(vP * 2.5, .1), wide = mesh(vP * .5, .35);
  vec3 c = mix(vec3(.12, .62, 1.), vec3(.62, .25, 1.), smoothstep(1., 5., r) + uThink * .4);
  gl_FragColor = vec4(c * dim * uGlow * (fine * (.2 + 1.3 * run) + wide * (.42 + 1.1 * run) + run * .05), 1.);
}`];
  // Holograms: large rings in several layers around the whole mesh and around every hub, each slowly turning on an axis of its own.
  // A ring is a thin band, not a card with a circle on it, so it costs next to nothing to draw.
  const HALOS = [`
attribute vec3 aB, aU, aV; attribute vec4 aC, aX, aY;      // aX: radius, how wide the band is, pattern (0 marks, 1 dashes, 2 sweep), turns a second. aY: hub (or none), how fast its axis turns, a number of its own, how much of it follows the shape of the screen
varying vec2 vP; varying vec3 vCol; varying float vKind;
void main() {
  float a = position.x * 6.2831853, t = uTime * aY.y + aY.z * 6.2831853, c = cos(t), s = sin(t), hub = step(aY.x, float(HUBS) - .5), heat = uHeat[int(min(aY.x, float(HUBS)) + .5)];
  vec3 u = vec3(aU.x * c - aU.z * s, aU.y, aU.x * s + aU.z * c), v = vec3(aV.x * c - aV.z * s, aV.y, aV.x * s + aV.z * c);
  float r = aX.x * mix(uForm.x, uSize, hub) * mix(.6, 1., smoothstep(.1, 1.1, uBorn)) + position.y * aX.y * .5; vec3 way = u * cos(a) + v * sin(a); way.y *= mix(1., uForm.y / uForm.x, aY.w);
  vec4 mv = modelViewMatrix * vec4(place(aB, vec3(0.)) + way * r, 1.); float d = -mv.z;
  vP = vec2(position.x - uTime * aX.w, position.y); vKind = aX.z;
  vCol = mind(aC.rgb, way) * aC.a * mix(1.5, .28, smoothstep(-1.2, 1.2, (d - uFocus) / uDeep)) * (1. + heat * .7 * hub) * uGlow * smoothstep(.5, 1.3, d) * smoothstep(.1, 1., uBorn); gl_Position = projectionMatrix * mv;
}`, `
varying vec2 vP; varying vec3 vCol; varying float vKind;
void main() {
  float y = abs(vP.y), px = max(fwidth(vP.y), 1e-4), line = clamp(1.2 - (1. - y) / px, 0., 1.), x = fract(vP.x), l;
  if (vKind < .5) { float t = fract(x * 120.), big = step(fract(x * 24.), .2); l = line * step(0., vP.y) * .9 + step(t, .3) * step(vP.y, mix(-.1, .75, big)) * (.35 + .5 * big) + .05; }
  else if (vKind < 1.5) { float t = fract(x * 18.); l = (smoothstep(0., .04, t) * smoothstep(.66, .62, t)) * (.32 + line * .6) * (.35 + .65 * step(.42, fract(x * 3.))); }
  else { float f = fract(x * 2.), g = f * f * f; l = line * .3 + g * (.35 + line * .8) + smoothstep(.985, 1., f) * 1.6; }
  gl_FragColor = vec4(vCol * l, 1.);
}`];
  // From a hub to its label, when the label had to make room.
  const LEADS = [`
uniform vec4 uLead[HUBS]; uniform float uLeadLight[HUBS], uDpr; uniform vec2 uHalf; attribute vec4 aC; attribute float aHub; varying vec3 vCol; varying float vX;
void main() {
  int i = int(aHub + .5); vec4 l = uLead[i] * uDpr; vec2 way = l.zw - l.xy; float len = max(length(way), .001); vec2 p = mix(l.xy, l.zw, position.x) + vec2(-way.y, way.x) / len * position.y * (1. + uDpr);
  vCol = aC.rgb * uLeadLight[i] * mix(.25, 1., position.x); vX = position.y * (1. + uDpr); gl_Position = vec4(p.x / uHalf.x - 1., 1. - p.y / uHalf.y, 0., 1.);
}`, `
uniform float uDpr; varying vec3 vCol; varying float vX;
void main() { gl_FragColor = vec4(vCol * clamp(.4 * uDpr + .5 - abs(vX), 0., 1.), 1.); }`];

  /* ---------- on the page ---------- */
  const SIZE = .5, SPAN = [.72, 3], RISE = 1.05;      // how large a cluster is, how far you can zoom, and how far up or down you can look
  const NEON = ['#ff6fb5', '#ff2bf0', '#ff8a1f', '#2ee6ff', '#a6ff3d', '#9d6bff'];      // until set() brings the real ones
  const OPENING = .35;      // which way the mesh faces when the page opens
  // Which height the first, second, third domain gets: warm and cool colours take turns from top to bottom.
  const slotOf = (i, n) => { const half = Math.ceil(n / 2); return i < half ? i * 2 : (i - half) * 2 + 1; };

  function start(canvas, { labels, onOpen, onFlick, onChange, reduce = false } = {}) {
    const THREE = root.THREE, kind = { alpha: false, antialias: false, depth: false, stencil: false };
    const gl = THREE && (canvas.getContext('webgl2', kind) || canvas.getContext('webgl', kind)); if (!gl) return null;
    const R = new THREE.WebGLRenderer({ canvas, context: gl, ...kind }), scene = new THREE.Scene(), camera = new THREE.Camera(), M = new THREE.Matrix4();
    const off = new AbortController(), hear = (el, types, fn, more) => types.split(' ').forEach(t => el.addEventListener(t, fn, { signal: off.signal, ...more }));
    R.setClearColor(0x02040a, 1); R.sortObjects = false; scene.autoUpdate = false;
    const big = (canvas.clientWidth || root.innerWidth) * (canvas.clientHeight || root.innerHeight) > 6e5, rnd = random(31), spring = x => ({ x, v: 0 });

    const still = reduce;
    let n = NEON.length, tones = [], tags = [], row = [], columns = 1, spare = 0, aside = 120, mesh = null, made = [], links = 0, hubs = [], U = null;
    let W = 0, H = 0, dpr = Math.min(root.devicePixelRatio || 1, 2), drawnAt = 0, raf = 0, last = 0, on = true, lost = false, calm = 0, told = '';
    let autoPan = !reduce, paused = !!reduce, dir = 1, rest = 0, mood = 'idle', loud = 0, loudTo = 0;      // rest: how long auto-pan still waits after a drag
    let focused = -1, looking = -1, lookFor = 0, lookAt = 0, over = -1, shuffle = false;      // which hub has its sheet open, has the keyboard, is the last one that had either, is under the mouse
    let home = false, swipe = false, homeX = 0, homeY = 0, flat = false, side = 1, phase = 0;
    const free = { top: 0, right: 0, bottom: 0, left: 0 }, edge = { top: spring(0), right: spring(0), bottom: spring(0), left: spring(0) };
    const goal = { unit: 100, fx: 1, fy: 1, cx: 0, cy: 0, near: 1.5 }, view = { unit: spring(100), fx: spring(1), fy: spring(1), cx: spring(0), cy: spring(0), near: spring(1.5) };
    const play = spring(reduce ? 0 : 1), rate = spring(reduce ? 0 : 1), drift = spring(reduce ? 0 : 1), turn = spring(OPENING), panX = spring(0), panY = spring(0), zoom = spring(1), close = spring(0), spin = spring(0), lift = spring(0), eyeX = spring(0), eyeY = spring(0), ear = spring(0), brain = spring(0), mouth = spring(0);
    let whirl = 0, owed = 0, liftHome = 0;      // how fast it still turns after a finger let go, and what a flick to the next page has to give back
    let zoomTo = 1, glide = 0, time = 0, flow = 0, bornAt = reduce ? 1.4 : 0, nextThought = 1.2, nextRing = 0, sent = 0;
    const rings = Array.from({ length: WAVES }, () => ({ age: 9, life: 1, power: 0, speed: 1, x: 0, y: 0, z: 0 }));
    const hx = new Float64Array(16), hy = new Float64Array(16), hd = new Float64Array(16), warm = new Float64Array(16), warmTo = new Float64Array(16), asks = new Float64Array(16);      // for every hub: where on the screen, how far away, how busy, whether something waits

    /* ---------- building ---------- */
    const slab = (from, count, parts) => {      // one strip or card, drawn `count` times
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([from, -1, 0, from, 1, 0, 1, -1, 0, 1, 1, 0]), 3)); g.setIndex([0, 2, 1, 1, 2, 3]); g.instanceCount = count;
      for (const [name, data, size] of parts) g.setAttribute(name, new THREE.InstancedBufferAttribute(data, size, data instanceof Uint8Array));
      return g;
    };
    const cloud = parts => { const g = new THREE.BufferGeometry(); for (const [name, data, size] of parts) g.setAttribute(name, new THREE.BufferAttribute(data, size, data instanceof Uint8Array)); return g; };
    function show(geometry, [vertexShader, fragmentShader], points) {
      const sky = vertexShader === SKY[0];
      const material = new THREE.ShaderMaterial({
        uniforms: U, vertexShader: /place\(|mind\(/.test(vertexShader) ? COMMON + vertexShader : vertexShader, fragmentShader, defines: { WAVES, HUBS: n }, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: !sky, extensions: { derivatives: true },
        ...(sky ? { blending: THREE.NoBlending } : { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor }),
      });
      const o = points ? new THREE.Points(geometry, material) : new THREE.Mesh(geometry, material);
      o.frustumCulled = false; o.matrixAutoUpdate = false; o.matrixWorld = M; scene.add(o); made.push(geometry, material);
    }
    // Soft noise that fits together at its edges, for the clouds far behind everything.
    function mist() {
      const size = 128, out = new Uint8Array(size * size * 4), noise = random(9);
      for (let c = 0; c < 2; c++) for (const [cells, weight] of [[3, .5], [7, .27], [15, .15], [31, .08]]) {
        const v = Float32Array.from({ length: cells * cells }, noise);
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
          const fx = x / size * cells, fy = y / size * cells, i = Math.floor(fx), j = Math.floor(fy), a = soft(0, 1, fx - i), b = soft(0, 1, fy - j), i1 = (i + 1) % cells, j1 = (j + 1) % cells;
          out[(y * size + x) * 4 + c] += 255 * weight * mix(mix(v[j * cells + i], v[j * cells + i1], a), mix(v[j1 * cells + i], v[j1 * cells + i1], a), b);
        }
      }
      const t = new THREE.DataTexture(out, size, size, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; made.push(t); return t;
    }

    function clear() { made.forEach(x => x.dispose()); made = []; scene.clear(); mesh = null; }
    function build() {
      clear(); const m = mesh = weave({ colors: tones, nodes: big ? 1360 : 830, links: big ? 2440 : 1800, form: [goal.fx, goal.fy], size: SIZE }), { dots, ties, nerves } = m, tone = m.tones; hubs = m.hubs;
      const v2 = () => ({ value: new THREE.Vector2() }), num = x => ({ value: x }), list = k => ({ value: new Float32Array(k) });
      U = {
        uTime: num(0), uFlow: num(0), uSize: num(SIZE), uLens: num(1), uDpr: num(dpr), uFocus: num(FAR), uDeep: num(1), uBorn: num(0), uThink: num(0), uGlow: num(1), uRoll: num(0), uForm: v2(), uHalf: v2(), uStray: v2(), uMist: num(mist()),
        uWave: list(WAVES * 4), uPower: list(WAVES), uHeat: list(n + 1), uAsk: list(n + 1), uSpin: list(n + 1), uHaze: list(n * 3), uTint: list(n * 3), uLead: list(n * 4), uLeadLight: list(n),
      };
      const ink = (out, i, t, light) => { tone.paint(t, out, i * 4, 255); out[i * 4 + 3] = clamp(light, 0, 1) * 255; };

      show(cloud([['position', new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3]]), SKY);

      const far = big ? 1000 : 420, dust = big ? 20 : 11, sp = new Float32Array((far + dust) * 3), sc = new Uint8Array((far + dust) * 4), sx = new Float32Array((far + dust) * 4), star = random(3);
      for (let i = 0; i < far + dust; i++) {
        const near = i >= far, layer = near ? 3 : i % 10 < 6 ? 0 : i % 10 < 9 ? 1 : 2, u = star();
        sp.set([star(), star(), [.05, .11, .22, .8][layer] * (.85 + .3 * star())], i * 3);
        tone.paint(star() * n, sc, i * 4, 255); for (let k = 0; k < 3; k++) sc[i * 4 + k] = mix(sc[i * 4 + k], [205, 222, 255][k], near ? .25 : .3 + .7 * star());
        sc[i * 4 + 3] = 255 * (near ? .014 + .022 * star() : [.24, .42, .6][layer] * (.35 + .65 * u * u) + (u > .985 ? .35 : 0));
        sx.set([near ? 5 + 9 * star() : [.45, .6, .8][layer] * (.8 + .5 * u ** 6), near ? 1 : 0, .4 + star() * 1.3, star() * TAU], i * 4);
      }
      show(cloud([['position', sp, 3], ['aC', sc, 4], ['aX', sx, 4]]), STARS, true);
      const D = big ? 1500 : 760, dp = new Float32Array(D * 3), dc = new Uint8Array(D * 4), dx = new Float32Array(D * 4);
      for (let i = 0; i < D; i++) {
        const u = star() * 2 - 1, a = star() * TAU, r = 1.9 + 9 * star() ** 1.3, q = Math.sqrt(1 - u * u), bright = star(); dp.set([Math.cos(a) * q * r, u * r * .8, Math.sin(a) * q * r], i * 3);
        tone.paint(star() * n, dc, i * 4, 255); for (let k = 0; k < 3; k++) dc[i * 4 + k] = mix(dc[i * 4 + k], [190, 220, 255][k], .35 + .5 * star()); dc[i * 4 + 3] = 255 * (.22 + .5 * bright * bright + (bright > .97 ? .28 : 0)); dx.set([1.5 + 1.6 * star() + (bright > .97 ? 2.6 : 0), .4 + star() * 1.5, star() * TAU, 0], i * 4);
      }
      show(cloud([['position', dp, 3], ['aC', dc, 4], ['aX', dx, 4]]), DEEP, true);
      show(cloud([['position', new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3]]), FLOOR);

      const halo = [], lean = (x, z) => [new THREE.Vector3(1, x, 0).normalize(), new THREE.Vector3(0, z, 1).normalize()];
      const ring = (b, r, wide, kind, spin, [u, v], t, l, hub = n, axis = 0, own = 0, tall = 0) => halo.push({ b, u: u.toArray(), v: v.toArray(), x: [r, wide, kind, Math.round(spin * ROUND) / ROUND], y: [hub, Math.round(axis * ROUND / TAU) * TAU / ROUND, own, tall], t, l });
      ring([0, 0, 0], 1.3, .055, 0, .008, lean(.1, .06), tone.at[3 % n], .5, n, .02); ring([0, 0, 0], 1.42, .03, 2, -.05, lean(-.16, .12), tone.at[1 % n], .75, n, -.03, .3); ring([0, 0, 0], 1.54, .07, 1, .02, lean(.06, -.14), tone.at[5 % n], .34, n, .025, .6);
      ring([0, .8, 0], .74, .035, 1, -.03, lean(.12, 0), tone.at[0], .42, n, .05, .1); ring([0, -.8, 0], .82, .035, 0, .02, lean(-.1, .05), tone.at[4 % n], .42, n, -.04, .5);
      ring([0, 0, 0], 1.12, .02, 2, .07, [new THREE.Vector3(.5, 0, .87).normalize(), new THREE.Vector3(0, 1, 0)], tone.at[2 % n], .5, n, .045, .2, 1);      // one that stands upright, as tall as the mesh
      hubs.forEach((h, k) => { const a = k * 1.7; ring(h, .37, .022, 2, .11 + k * .01, lean(Math.sin(a) * .9, Math.cos(a) * .7), tone.at[k], .8, k, .16, k * .17); ring(h, .46, .03, 1, -.05, lean(Math.cos(a) * .7, -Math.sin(a) * .8), tone.at[k] + .3, .42, k, -.11, k * .31); });
      const seg = 144, strip = new THREE.InstancedBufferGeometry(), at = new Float32Array((seg + 1) * 6), tri = []; for (let j = 0; j <= seg; j++) { at.set([j / seg, -1, 0, j / seg, 1, 0], j * 6); if (j < seg) tri.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2); }
      strip.setAttribute('position', new THREE.BufferAttribute(at, 3)); strip.setIndex(tri); strip.instanceCount = halo.length; const hk = new Uint8Array(halo.length * 4); halo.forEach((o, k) => ink(hk, k, o.t, o.l));
      for (const [name, key, k] of [['aB', 'b', 3], ['aU', 'u', 3], ['aV', 'v', 3], ['aX', 'x', 4], ['aY', 'y', 4]]) strip.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(halo.flatMap(o => o[key])), k)); strip.setAttribute('aC', new THREE.InstancedBufferAttribute(hk, 4, true));
      show(strip, HALOS);

      // All lines in one go: the web, the nerves (a straight strand with others winding around it) and the wire shapes.
      const bits = big ? 30 : 24, strands = 3, shapes = hubs.map((_, i) => edges(SOLIDS[[0, 3, 1, 4, 2, 5][i % 6]])), beams = hubs.length, total = beams + ties.length + nerves.length * bits * strands + shapes.reduce((s, e) => s + e.length, 0);
      const b0 = new Float32Array(total * 3), o0 = new Float32Array(total * 3), b1 = new Float32Array(total * 3), o1 = new Float32Array(total * 3), c0 = new Uint8Array(total * 4), c1 = new Uint8Array(total * 4), x = new Float32Array(total * 4), y = new Float32Array(total * 4); let i = 0;
      for (const t of ties) {
        const p = dots[t.i], q = dots[t.j], split = p.tone < q.tone ? -.3 : .3;      // the two ends always differ a little
        b0.set(p.b, i * 3); o0.set(p.o, i * 3); b1.set(q.b, i * 3); o1.set(q.o, i * 3); ink(c0, i, p.tone + split, t.light * (.45 + .55 * p.light)); ink(c1, i, q.tone - split, t.light * (.45 + .55 * q.light));
        x.set([p.hub, q.hub, t.wide, 0], i * 4); y.set([Math.min(p.at, q.at), Math.max(p.at, q.at), 0, 0], i * 4); i++;
      }
      hubs.forEach((h, k) => {      // a faint beam from every hub down to the floor shows how far away it is
        b0.set(h, i * 3); b1.set([h[0], -1.34, h[2]], i * 3); ink(c0, i, tone.at[k], .34); ink(c1, i, tone.at[k], .2); x.set([k, k, .8, 0], i * 4); y.set([.2, .8, 0, 0], i * 4); i++;
      });
      nerves.forEach((v, k) => {
        const [A, , , B] = v.p, d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], q = Math.hypot(d[0], d[2]) || 1, side = [-d[2] / q, 0, d[0] / q], up = [0, 1, 0];
        const wind = (s, t) => { if (!s) return [0, 0, 0]; const r = .1 * Math.sin(Math.PI * t) ** .8, a = t * TAU * (1.4 + k % 3 * .4) + s * Math.PI + k; return side.map((e, j) => (e * Math.cos(a) + up[j] * Math.sin(a)) * r); };
        const spot = t => [curve(v.p, t, 0), curve(v.p, t, 1), curve(v.p, t, 2)], light = (s, t) => (s ? .3 : .62) * (.42 + .58 * Math.abs(2 * t - 1) ** 1.4);
        for (let s = 0; s < strands; s++) for (let j = 0; j < bits; j++) {
          const t = j / bits, u = (j + 1) / bits;
          b0.set(spot(t), i * 3); o0.set(wind(s, t), i * 3); b1.set(spot(u), i * 3); o1.set(wind(s, u), i * 3); ink(c0, i, v.tone + v.way * t, light(s, t)); ink(c1, i, v.tone + v.way * u, light(s, u));
          x.set([t < .5 ? v.a : v.b, u < .5 ? v.a : v.b, s ? .6 : .9, 1], i * 4); y.set([.25 + .5 * Math.min(t, 1 - t), .25 + .5 * Math.min(u, 1 - u), t + k * .37 + s * .21, u + k * .37 + s * .21], i * 4); i++;
        }
      });
      shapes.forEach((e, h) => e.forEach(([a, b]) => {
        b0.set(hubs[h], i * 3); o0.set(a.map(v => v * .125), i * 3); b1.set(hubs[h], i * 3); o1.set(b.map(v => v * .125), i * 3); ink(c0, i, tone.at[h], .62); ink(c1, i, tone.at[h] + .5, .62); x.set([h, h, .7, 2], i * 4); y.set([.1, .15, 0, 0], i * 4); i++;
      }));
      links = total;
      show(slab(0, total, [['aB0', b0, 3], ['aO0', o0, 3], ['aB1', b1, 3], ['aO1', o1, 3], ['aC0', c0, 4], ['aC1', c1, 4], ['aX', x, 4], ['aY', y, 4]]), LINES);

      const pb = new Float32Array(m.panes.length * 9), po = new Float32Array(m.panes.length * 9), pc = new Uint8Array(m.panes.length * 12), px = new Float32Array(m.panes.length * 12);
      m.panes.forEach((pane, k) => { const own = rnd(), late = Math.max(...pane.map(j => dots[j].at)); pane.forEach((j, q) => { const at = k * 3 + q, d = dots[j]; pb.set(d.b, at * 3); po.set(d.o, at * 3); ink(pc, at, d.tone, [.085, .04, .012][(q + k) % 3] * (.4 + own)); px.set([d.hub, own, Math.min(1, late + .1), 0], at * 4); }); });
      show(cloud([['position', pb, 3], ['aO', po, 3], ['aC', pc, 4], ['aX', px, 4]]), PANES);

      const N = dots.length, p = new Float32Array(N * 3), o = new Float32Array(N * 3), c = new Uint8Array(N * 4), e = new Float32Array(N * 4);
      dots.forEach((d, k) => { p.set(d.b, k * 3); o.set(d.o, k * 3); ink(c, k, d.tone, d.light); e.set([d.r, d.hub, rnd(), d.at], k * 4); });
      show(cloud([['position', p, 3], ['aO', o, 3], ['aC', c, 4], ['aX', e, 4]]), DOTS, true);

      // Sparks: most run along the nerves, some hop along the lines inside a cluster.
      const runs = [], spark = random(77), hops = ties.filter(t => dots[t.i].hub < n && dots[t.i].hub === dots[t.j].hub);
      nerves.forEach((v, k) => { for (let j = 0; j < (big ? 9 : 7); j++) { const back = (j + k) % 2; runs.push({ p: back ? [...v.p].reverse() : v.p, o0: [0, 0, 0], o1: [0, 0, 0], t0: back ? v.tone + v.way : v.tone, t1: back ? v.tone : v.tone + v.way, a: back ? v.b : v.a, b: back ? v.a : v.b, speed: .055 + spark() * .05, gate: j < 3 ? .1 : .3 + .7 * spark(), r: 1.1 + spark() * .7, tail: .035 + spark() * .05 }); } });
      // The packets: larger, always under way, evenly spaced, and with a long tail. Both ways on every nerve.
      nerves.forEach((v, k) => { const lanes = big ? 6 : 5; for (let j = 0; j < lanes; j++) { const back = j % 2, speed = .075 + (k % 3) * .012; runs.push({ p: back ? [...v.p].reverse() : v.p, o0: [0, 0, 0], o1: [0, 0, 0], t0: back ? v.tone + v.way : v.tone, t1: back ? v.tone : v.tone + v.way, a: back ? v.b : v.a, b: back ? v.a : v.b, speed, start: j / lanes + k * .13, gate: -1, r: 2.1 + (j % 3) * .45, tail: .1 + (j % 2) * .05 }); } });
      for (let k = 0; k < (big ? 110 : 70) && hops.length; k++) { const t = hops[Math.floor(spark() * hops.length)], a = dots[t.i], b = dots[t.j]; runs.push({ p: [a.b, a.b, a.b, b.b], o0: a.o, o1: b.o, t0: a.tone, t1: b.tone, a: a.hub, b: b.hub, speed: .22 + spark() * .3, gate: .2 + .8 * spark(), r: .75 + spark() * .5, tail: .4 }); }
      const S = runs.length, part = k => new Float32Array(S * k), P = [part(3), part(3), part(3), part(3)], Q0 = part(3), Q1 = part(3), K0 = new Uint8Array(S * 4), K1 = new Uint8Array(S * 4), X = part(4), Y = part(4);
      runs.forEach((r, k) => { P.forEach((a, q) => a.set(r.p[q], k * 3)); Q0.set(r.o0, k * 3); Q1.set(r.o1, k * 3); ink(K0, k, r.t0, 1); ink(K1, k, r.t1, 1); X.set([Math.round(r.speed * ROUND) / ROUND, r.start ?? spark(), r.gate, r.r], k * 4); Y.set([r.a, r.b, r.tail, 0], k * 4); });
      show(slab(0, S, [...P.map((a, q) => ['aP' + q, a, 3]), ['aO0', Q0, 3], ['aO1', Q1, 3], ['aC0', K0, 4], ['aC1', K1, 4], ['aX', X, 4], ['aY', Y, 4]]), SPARKS);

      const hb = new Float32Array(hubs.flat()), hc = new Uint8Array(n * 4), hi = Float32Array.from({ length: n }, (_, k) => k); hubs.forEach((_, k) => ink(hc, k, tone.at[k], 1));
      show(slab(-1, n, [['aB', hb, 3], ['aC', hc, 4], ['aHub', hi, 1]]), GLOWS);

      const ringed = []; hubs.forEach((h, k) => { const a = k * 2.1; ringed.push({ h, u: [Math.cos(a), .25, Math.sin(a)], r: .2, kind: 0, i: k, t: tone.at[k], l: .85 }, { h, u: [Math.cos(a + 1.9), -.5, Math.sin(a + 1.9)], r: .275, kind: 1, i: k, t: tone.at[k] + .25, l: .5 }); });
      for (let k = 0; k < 3; k++) ringed.push({ h: [0, 0, 0], u: [1, 0, 0], r: 1, kind: 2, i: k, t: tone.at[1 % n], l: 1 });
      const rb = new Float32Array(ringed.length * 3), ru = new Float32Array(ringed.length * 3), rv = new Float32Array(ringed.length * 3), rc = new Uint8Array(ringed.length * 4), rx = new Float32Array(ringed.length * 4);
      ringed.forEach((r, k) => {
        const u = new THREE.Vector3(...r.u).normalize(), side = r.kind === 2 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0).cross(u).normalize().multiplyScalar(r.kind ? .8 : .55).add(new THREE.Vector3(0, r.kind ? .6 : .8, 0)); side.addScaledVector(u, -side.dot(u)).normalize();
        rb.set(r.h, k * 3); ru.set(u.toArray(), k * 3); rv.set(side.toArray(), k * 3); ink(rc, k, r.t, r.l); rx.set([r.r, r.kind, r.i, k * .37 % 1], k * 4);
      });
      show(slab(-1, ringed.length, [['aB', rb, 3], ['aU', ru, 3], ['aV', rv, 3], ['aC', rc, 4], ['aX', rx, 4]]), RINGS);
      show(slab(0, n, [['aC', hc.slice(), 4], ['aHub', hi.slice(), 1]]), LEADS);
      for (let k = 0; k < n; k++) tone.paint(tone.at[k], U.uTint.value, k * 3);
      mesh.paint = Float32Array.from(U.uTint.value); mesh.ratio = goal.fx / goal.fy;
    }

    /* ---------- size and shape ---------- */
    // On a very low screen the mesh sways instead of turning round, so that its labels can stand side by side.
    const swayed = () => { const at = side * Math.PI / 2 + .36 * Math.sin(phase); return at + TAU * Math.round((turn.x - at) / TAU); };
    // How large and in what shape: the hubs fill the free area at every angle the mesh can turn to, each with room for its label below it.
    function fit(snap) {
      const w = Math.max(60, W - free.left - free.right), h = Math.max(60, H - free.top - free.bottom), tall = tags.length ? Math.max(...tags.map(t => t.h)) : 44, wide = tags.length ? Math.max(...tags.map(t => t.w)) : 160;
      const rows = Math.max(1, Math.floor((h - 2) / (tall + 2))); let cols = 1; while (cols < 3 && cols * rows < n && w / (cols + 1) >= wide + 4) cols++;
      if (cols > 1 && !flat) side = Math.sin(turn.x) < 0 ? -1 : 1;
      flat = cols > 1; if (flat && snap) turn.x = swayed();
      const X = clamp(w * (w > 700 ? .335 : .36), 40, Math.max(40, h * .8)); let Y = h * .36, up = 0;
      for (let k = 0; k < 4; k++) {
        const unit = Math.sqrt(X * Y), fx = X / unit, fy = Y / unit, ring = SIZE * .21 * unit, S = Math.sin(TILT), C = Math.cos(TILT); let lo = 0, hi = 0;
        for (const b of hubs) for (let j = 0; j < 24; j++) {
          const a = flat ? side * Math.PI / 2 + .36 * (j / 11.5 - 1) : j / 24 * TAU, z = (b[2] * Math.cos(a) - b[0] * Math.sin(a)) * fx, y = b[1] * fy, s = -unit * FAR * (y * C - z * S) / (FAR - y * S - z * C); lo = Math.min(lo, s); hi = Math.max(hi, s);
        }
        const want = Math.max(40, h - ring * 2 - tall - 6); Y = Math.max(24, Y * want / (hi - lo)); up = -lo * want / (hi - lo) + ring + 4;
        Object.assign(goal, { unit, fx, fy, cx: free.left + w / 2, cy: free.top + up });
      }
      // With one hub in the middle of attention, it and its label are in the middle too, and its cluster fills what is free.
      if (focused >= 0) goal.cy = free.top + Math.max(24, (h - tall) * .46);
      goal.near = clamp(.4 * Math.min(w, h) / (SIZE * goal.unit), 1.35, 1.9);
      if (snap || still) { for (const k in view) { view[k].x = goal[k]; view[k].v = 0; } for (const k in edge) { edge[k].x = free[k]; edge[k].v = 0; } }
      // Which labels are there: normally all of them, but next to an open sheet perhaps only its own. When there is no room below each other they share the width.
      const all = rows * cols >= n && (focused < 0 || !flat), shown = tags.map((_, i) => i).sort((a, b) => (b === focused) - (a === focused) || (tags[b].ask > 0) - (tags[a].ask > 0) || tags[b].live - tags[a].live || a - b).slice(0, all ? n : focused < 0 ? rows * cols : 1);
      const cut = shown.length > rows ? cols : 1, per = Math.ceil(shown.length / cut);
      if (cut !== columns) { columns = cut; for (const t of tags) t.o = 0; }
      shown.slice().sort((a, b) => (hubs[a][2] - hubs[b][2]) * side).forEach((slot, k) => { tags[slot].lane = Math.floor(k / per); });
      tags.forEach((t, i) => { t.off = !shown.includes(i); });
      row = tags.filter(t => !t.off).sort((a, b) => row.indexOf(a) - row.indexOf(b) || tags.indexOf(a) - tags.indexOf(b));
      spare = clamp((h - 2 - per * tall) / Math.max(1, per - 1) * .3, 0, 6); aside = clamp(60 + X * .4, 90, 220);
    }
    function size() {
      const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return false;
      const other = w !== W || h !== H;
      if (other || dpr !== drawnAt) { W = w; H = h; drawnAt = dpr; R.setPixelRatio(dpr); R.setSize(W, H, false); }      // this wipes the canvas, so only when it has to be
      if (other) { measure(); fit(true); }
      if (!mesh || Math.abs(Math.log(goal.fx / goal.fy / mesh.ratio)) > .7) build();
      return true;
    }

    /* ---------- the labels ---------- */
    function measure() { for (const t of tags) { const w = t.el.offsetWidth, h = t.el.offsetHeight; if (w && h) { t.w = w; t.h = h; } } }
    const text = (el, v) => { if (el.textContent !== v) el.textContent = v; };
    function set(domains) {
      const list = (domains || []).slice(0, 12); if (!list.length) return;
      const colors = []; list.forEach((d, i) => { colors[slotOf(i, list.length)] = /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : NEON[i % NEON.length]; });
      const fresh = list.length !== tags.length || list.some((d, i) => tags[slotOf(i, list.length)]?.id !== d.id);
      if (fresh) {
        tags.forEach(t => t.el.remove()); tags = []; row = []; n = list.length; focused = looking = over = -1; lookAt = 0;
        list.forEach((d, i) => {
          const el = document.createElement('button'), name = document.createElement('b'), sub = document.createElement('small'), marks = document.createElement('span'), live = document.createElement('i'), ask = document.createElement('i');
          el.type = 'button'; el.className = 'dlabel'; el.dataset.domain = d.id; marks.className = 'marks'; live.className = 'live'; ask.className = 'ask'; marks.setAttribute('aria-hidden', 'true'); marks.append(live, ask); el.append(name, marks, sub); el.style.opacity = 0;
          tags[slotOf(i, n)] = { id: d.id, el, name, sub, liveMark: live, askMark: ask, live: 0, ask: 0, w: 160, h: 44, x: 0, y: 0, want: 0, up: 0, down: 0, lane: 0, px: NaN, py: NaN, o: 0, to: 0, po: 0, off: false, gone: false };
        });
        if (labels) tags.forEach(t => labels.append(t.el));      // from top to bottom, so the Tab key follows the eye
      }
      list.forEach((d, i) => {
        const slot = slotOf(i, n), t = tags[slot], own = rgb(colors[slot]).map(v => Math.round(v * 255)), name = String(d.label || d.id), about = String(d.sub || '');
        t.live = +d.live || 0; t.ask = (+d.review || 0) + (+d.waiting || 0);
        text(t.name, name); text(t.sub, about); text(t.liveMark, t.live ? String(t.live) : ''); text(t.askMark, t.ask ? String(t.ask) : '');
        t.el.style.setProperty('--c', colors[slot]); t.el.style.setProperty('--g', `rgba(${own.join()},.6)`); t.el.style.setProperty('--t', `rgb(${own.map(v => Math.round(mix(v, 255, .16))).join()})`);
        const says = [name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()), about.replace(/\s*\u00b7\s*/g, ', '), t.live ? t.live + ' running now' : '', t.ask ? t.ask + ' waiting for you' : ''].filter(Boolean).join('. ');
        if (t.says !== says) t.el.setAttribute('aria-label', t.says = says);
      });
      if (colors.join() !== tones.join()) { tones = colors; hubs = spots(n); mesh = null; }
      measure(); if (W) { fit(!bornAt || fresh); size(); } wake();
    }
    const rank = t => Math.sign(tags.indexOf(t) - lookAt) * 1e5 + t.want, byRank = (a, b) => rank(a) - rank(b), faded = t => t.o < .04 || t === tags[lookAt];
    function place(dt) {
      const top = edge.top.x + 1, bottom = H - edge.bottom.x - 1, left = edge.left.x, wide = W - left - edge.right.x, sharp = Math.max(1, root.devicePixelRatio || 1), lens = SIZE * U.uLens.value / dpr, fade = still ? 1 : 1 - Math.exp(-dt * 6);
      for (let i = 0; i < tags.length; i++) {
        const t = tags[i], from = left + wide * t.lane / columns + 4, to = left + wide * (t.lane + 1) / columns - 4;
        t.x = Math.max(from, Math.min(to - t.w, hx[i] - t.w / 2)); t.want = hy[i] + lens * (.16 / hd[i] + .06 / FAR);
      }
      // Close to one hub nothing may come between it and its label: the others go above the one or below the other. While they change places they are not seen.
      const own = tags[lookAt], near = own && !own.off ? soft(0, .5, close.x) : 0;
      if (near > 0) for (let i = 0; i < tags.length; i++) {
        const t = tags[i]; if (i === lookAt) continue;
        t.want = mix(t.want, i < lookAt ? Math.min(t.want, hy[lookAt] - lens * .2 / hd[lookAt] - t.h) : Math.max(t.want, own.want + own.h + spare), near * (1 - soft(0, 60, Math.max(t.x - own.x - own.w, own.x - t.x - t.w))));
      }
      if (shuffle && (still || row.every(faded))) { row.sort(byRank); shuffle = false; }
      settle(row, spare, top, bottom, aside);
      const lead = U.uLead.value;
      for (let i = 0; i < tags.length; i++) {
        const t = tags[i], far = soft(-.5, 1, (hd[i] - U.uFocus.value) / (view.fx.x || 1)), away = hx[i] < left - 30 || hx[i] > left + wide + 30 || hy[i] < top - 50 || hy[i] > bottom + 30, behind = focused >= 0 && i !== lookAt ? 1 - .6 * close.x : 1;
        t.to = t.off || shuffle && i !== lookAt ? 0 : (away ? .62 : 1 - .4 * far) * behind; t.o += (t.to - t.o) * fade;
        const o = Math.round(t.o * soft(.25 + i * .07, .6 + i * .07, bornAt) * 50) / 50, x = Math.round(t.x * sharp) / sharp, y = Math.round(t.y * sharp) / sharp;
        if (x !== t.px || y !== t.py) { t.px = x; t.py = y; t.el.style.transform = `translate3d(${x}px,${y}px,0)`; }
        if (o !== t.po) { t.po = o; t.el.style.opacity = o; }
        if (t.off !== t.gone && (!t.off || o < .03)) { t.gone = t.off; t.el.toggleAttribute('data-off', t.off); }
        // The thread from the hub to its label, only when the label had to move away.
        const bx = clamp(hx[i], t.x + 14, t.x + t.w - 14), by = clamp(hy[i], t.y + 7, t.y + t.h - 7), dx = bx - hx[i], dy = by - hy[i], d = Math.sqrt(dx * dx + dy * dy) || 1, r = lens * .3 / hd[i];
        lead[i * 4] = hx[i] + dx / d * r; lead[i * 4 + 1] = hy[i] + dy / d * r; lead[i * 4 + 2] = bx; lead[i * 4 + 3] = by; U.uLeadLight.value[i] = .5 * soft(r + 4, r + 18, d) * o * behind;
      }
    }

    /* ---------- moving ---------- */
    // A spring without any wobble: gets there in about `time` seconds, and starts as gently as it ends.
    function ease(s, to, time, dt) {
      if (still) { s.x = to; s.v = 0; return s.x; }
      const w = 2 / time, k = w * dt, e = 1 / (1 + k + .48 * k * k + .235 * k * k * k), d = s.x - to, q = (s.v + w * d) * dt;
      s.v = (s.v - w * q) * e; return s.x = to + (d + q) * e;
    }
    function coast(s, limit, dt) {
      if (Math.abs(s.x) > limit) { ease(s, Math.sign(s.x) * limit, .5, dt); return; }
      s.x += s.v * dt; s.v *= Math.exp(-dt / .32); if (Math.abs(s.v) < .0005) s.v = 0;
    }
    // Turns the whole mesh. On a very low screen it only sways, so there the finger's part is kept apart, and goes back by itself.
    const nudge = by => { if (flat) spin.x += by; else turn.x += by; };
    function send(slot, power, speed, life, from) { const r = rings[slot]; r.x = r.y = r.z = r.age = 0; r.power = power; r.speed = speed; r.life = life; if (from) { r.x = from[0]; r.y = from[1]; r.z = from[2]; } }
    // Where a hub is right now, with the same slow swell as in the shader. Into at3, because a frame should leave nothing behind to clean up.
    const at3 = [0, 0, 0], facing = { yaw: OPENING, pitch: TILT, scale: 1 };
    function swell(i) {
      const b = hubs[i], x = b[0] * view.fx.x, y = b[1] * view.fy.x, z = b[2] * view.fx.x;
      at3[0] = x + SWELL * Math.sin(y * 2.3 + time * SWAY[0]); at3[1] = y + SWELL * Math.sin(z * 1.9 + x * 1.3 + time * SWAY[1]); at3[2] = z + SWELL * Math.sin(x * 2.1 + time * SWAY[2]);
    }

    function advance(dt) {
      const going = !paused && !reduce, held = fingers.size > 0, u = U, said = mood === 'listening' || mood === 'speaking' ? loudTo : 0;
      if (looking >= 0 && !still && (lookFor -= dt) < 0) looking = -1;
      const hub = focused >= 0 ? focused : looking;
      ease(play, going ? 1 : 0, .8, dt); if (!going && play.x < .002) play.x = play.v = 0;
      time = (time + dt * play.x) % ROUND; bornAt = Math.min(1.4, bornAt + dt * .5);
      ease(ear, mood === 'listening' ? 1 : 0, .5, dt); ease(brain, mood === 'thinking' ? 1 : 0, .7, dt); ease(mouth, mood === 'speaking' ? 1 : 0, .35, dt);
      loud += (said - loud) * (1 - Math.exp(-dt / (said > loud ? .045 : .2)));
      flow = (flow + dt * Math.max(play.x, brain.x) * (1 + 1.9 * brain.x + .5 * mouth.x)) % ROUND;
      if (rest > 0 && !held && going) { rest -= dt; if (rest <= 0) { rest = 0; tell(); } }
      for (const k in view) ease(view[k], goal[k], .7, dt); for (const k in edge) ease(edge[k], free[k], .5, dt);

      ease(rate, going && hub < 0 ? dir : 0, 1.3, dt); ease(drift, going && autoPan && !rest && !held && hub < 0 ? dir : 0, 1.9, dt); glide += drift.x * dt;
      if (hub >= 0) { lookAt = hub; const at = -Math.atan2(hubs[hub][0], hubs[hub][2]); ease(turn, at + TAU * Math.round((turn.x - at) / TAU), 1.3, dt); if (!flat) rate.x = turn.v / TURN; }
      else if (flat) { phase += TURN * 2 * rate.x * dt; ease(turn, swayed(), 1.3, dt); }
      else { turn.x += TURN * rate.x * dt; turn.v = TURN * rate.x; }
      if (spin.x && !flat) { turn.x += spin.x; spin.x = 0; }
      if (!held) {
        if (Math.abs(whirl) > 1e-3) { nudge(whirl * dt); whirl *= Math.exp(-dt / .55); } else whirl = 0;
        if (owed) { const part = Math.abs(owed) < .002 ? owed : owed * (1 - Math.exp(-dt * 8)); nudge(-part); owed -= part; ease(lift, liftHome, .35, dt); }
        else if (home || (autoPan && going && !rest)) { ease(lift, 0, home ? .8 : 6, dt); if (flat) ease(spin, 0, home ? .8 : 4, dt); }
        else if (Math.abs(lift.x) > RISE) ease(lift, Math.sign(lift.x) * RISE, .4, dt); else { lift.x += lift.v * dt; lift.v *= Math.exp(-dt / .4); }
        const back = home ? .8 : autoPan && going && !rest ? 5 : 0;
        if (swipe) { ease(panX, homeX, .45, dt); ease(panY, homeY, .45, dt); if (Math.abs(panX.x - homeX) + Math.abs(panY.x - homeY) < .002) swipe = false; }      // that was for the next page: back to where it was
        else if (back) { ease(panX, 0, back, dt); ease(panY, 0, back, dt); if (home && Math.abs(panX.x) + Math.abs(panY.x) + Math.abs(lift.x) < .001) home = false; }
        else { coast(panX, view.fx.x * .8, dt); coast(panY, view.fy.x * .75, dt); }
        ease(zoom, zoomTo, .28, dt);
      }
      ease(close, hub < 0 ? 0 : focused >= 0 ? 1 : .55, 1.1, dt);

      // The camera: a long smooth path that does not repeat for a very long time, plus where the finger pushed it, or right up to a hub.
      const f = close.x, g = 1 - f, s = glide, fx = view.fx.x, fy = view.fy.x, open = soft(0, 1.35, bornAt), low = clamp((H - edge.top.x - edge.bottom.x) / 480, .4, 1);
      const gx = (.62 * Math.sin(s * .19) + .38 * Math.sin(s * .083)) * .17 * fx, gy = (.6 * Math.sin(s * .131) + .4 * Math.sin(s * .071)) * .1 * fy * low, push = .06 - .06 * Math.cos(s * .097);
      const yaw = turn.x + g * (.16 * Math.sin(s * .117) + spin.x), pitch = TILT + g * (.05 * Math.sin(s * .089) * low + lift.x), roll = g * .035 * Math.sin(s * .073);
      const scale = mix(zoom.x * (1 + push), view.near.x, f) * (.7 + .3 * open), far = FAR / Math.sqrt(scale), lens = view.unit.x * FAR * Math.sqrt(scale);
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
      swell(lookAt);
      const zz = at3[2] * cy - at3[0] * sy, ex = at3[0] * cy + at3[2] * sy, ey = at3[1] * cp - zz * sp;
      if (f < .02 && close.v <= .02) { eyeX.x = ex; eyeY.x = ey; eyeX.v = eyeY.v = 0; } else { ease(eyeX, ex, .5, dt); ease(eyeY, ey, .5, dt); }
      const ox = g * (gx + panX.x) - f * eyeX.x, oy = g * (gy + panY.x) - f * eyeY.x;
      M.set(cr * cy - sr * sp * sy, -sr * cp, cr * sy + sr * sp * cy, cr * ox - sr * oy, sr * cy + cr * sp * sy, cr * cp, sr * sy - cr * sp * cy, sr * ox + cr * oy, -cp * sy, sp, cp * cy, -far, 0, 0, 0, 1);
      const nx = 2 * view.cx.x / W - 1, ny = 1 - 2 * view.cy.x / H, near = .05, end = 40;
      camera.projectionMatrix.set(2 * lens / W, 0, -nx, 0, 0, 2 * lens / H, -ny, 0, 0, 0, (end + near) / (near - end), 2 * end * near / (near - end), 0, 0, -1, 0);

      // Rings of light. A thought: every few seconds one hub lights up what is around it, more often one that is at work.
      // While Jarvis listens they come from the middle, calmly, as strong as the voice.
      if (going && bornAt >= 1.3 && (nextThought -= dt) <= 0) {
        nextThought = 1.8 + 2.6 * rnd(); let k = Math.floor(rnd() * n); for (let j = 0; j < 4 && !tags[k]?.live; j++) k = Math.floor(rnd() * n);
        swell(k); send(3 + sent++ % 3, .5, .75, 2.1, at3);
      }
      nextRing -= dt;
      if (ear.x > .3 && mood === 'listening' && nextRing <= 0) { nextRing = 1.1; send(sent++ % 3, .62, .62, 3.4); }
      if (mouth.x > .3 && mood === 'speaking' && nextRing <= 0 && loud > .3) { nextRing = .5; send(sent++ % 3, .35, 1.25, 1.8); }
      const wave = u.uWave.value, power = u.uPower.value;
      for (let i = 0; i < WAVES; i++) {
        const r = rings[i], k = (r.age += dt) / r.life;
        wave[i * 4] = r.x; wave[i * 4 + 1] = r.y; wave[i * 4 + 2] = r.z; wave[i * 4 + 3] = r.speed * r.age;
        power[i] = k >= 1 ? 0 : r.power * Math.min(1, r.age * 4) * (1 - k) * (i < 3 ? .55 + 1.6 * loud : 1);
        if (still && i < 3) { wave[i * 4] = wave[i * 4 + 1] = wave[i * 4 + 2] = 0; wave[i * 4 + 3] = .45 + .5 * i; power[i] = ear.x * (.6 - .15 * i); }      // nothing may move: three rings that stand still
      }

      const m = M.elements, haze = u.uHaze.value, tint = u.uTint.value, k = still ? 1 : 1 - Math.exp(-dt * 3);
      for (let i = 0; i < n; i++) {
        const t = tags[i]; warmTo[i] = (t?.live ? .55 + .1 * Math.min(3, t.live) : .08) + (over === i || hub === i ? .35 : 0);
        warm[i] += (warmTo[i] - warm[i]) * k; asks[i] += ((t?.ask ? 1 : 0) - asks[i]) * k;
        u.uHeat.value[i] = warm[i] * (1 + .22 * Math.sin(time * 1.9 + i * 1.3)); u.uAsk.value[i] = asks[i]; u.uSpin.value[i] = (u.uSpin.value[i] + dt * play.x * (.07 + .16 * warm[i])) % 1;
        swell(i); const d = Math.max(.2, -(m[2] * at3[0] + m[6] * at3[1] + m[10] * at3[2] + m[14]));
        hx[i] = view.cx.x + lens * (m[0] * at3[0] + m[4] * at3[1] + m[8] * at3[2] + m[12]) / d; hy[i] = view.cy.x - lens * (m[1] * at3[0] + m[5] * at3[1] + m[9] * at3[2] + m[13]) / d; hd[i] = d;
        haze[i * 3] = hx[i] * dpr; haze[i * 3 + 1] = (H - hy[i]) * dpr; haze[i * 3 + 2] = SIZE * 1.9 * lens / d * dpr;
        const mist = .058 * soft(0, .8, bornAt) * mix(1.2, .5, soft(-1, 1, (d - far) / fx)) * (1 + .5 * u.uHeat.value[i]) * (1 + .8 * loud * mouth.x); for (let c = 0; c < 3; c++) tint[i * 3 + c] = mesh.paint[i * 3 + c] * mist;
      }
      facing.yaw = yaw; facing.pitch = pitch; facing.scale = scale;
      u.uTime.value = time; u.uFlow.value = flow; u.uLens.value = lens * dpr; u.uDpr.value = dpr; u.uFocus.value = far; u.uDeep.value = fx + .3; u.uBorn.value = bornAt; u.uThink.value = brain.x; u.uGlow.value = 1 + (still ? .4 : .1 + 1.2 * loud) * mouth.x - .22 * ear.x; u.uRoll.value = -roll;
      u.uForm.value.set(fx, fy); u.uHalf.value.set(W * dpr / 2, H * dpr / 2); u.uStray.value.set(ox * .35 - yaw * .06, oy * .35);
      place(dt);
    }

    /* ---------- the loop ---------- */
    let frames = 0, cost = 0, span = 16.7, sum = 0, count = 0, slow = 0, skip = 20, first = null, sure = false, enough = false;
    function draw() { if (lost || !mesh) return; R.render(scene, camera); frames++; }
    // Only sharpness is given up when frames stay slow, step by step and never back and forth. When the first step makes no difference, the
    // graphics chip was not what was slow (a phone that saves its battery shows 30 frames a second whatever you do), and all the sharpness comes back.
    function watch(gap) {
      if (skip > 0 || gap > 400) { skip = Math.max(0, skip - 1); sum = count = 0; return; }
      span += (gap - span) * .05; sum += gap; if (++count < 60 || enough) return;
      const mean = sum / count; sum = count = 0; let to = dpr;
      if (first && !sure) { sure = true; if (mean > first.mean * .88) { enough = true; to = first.dpr; } }
      if (!enough) { slow = mean > 23 ? slow + 1 : 0; if (slow > 1) { slow = 0; if (dpr <= 1) enough = true; else { to = Math.max(1, dpr * (first ? .8 : .7)); first = first || { dpr, mean }; } } }
      if (to !== dpr) { dpr = to; skip = 12; size(); }
    }
    // Paused, and everything has come to rest: then there is no need to draw the same picture again.
    const turning = [turn, spin, lift, panX, panY, zoom, close, eyeX, eyeY, ear, brain, mouth, view.fx, view.fy, view.near], sliding = [view.unit, view.cx, view.cy, edge.top, edge.right, edge.bottom, edge.left];
    function settled() {
      if (!paused || mood !== 'idle' || fingers.size || bornAt < 1.4 || play.x || whirl || owed || loud > .002 || shuffle || Math.abs(rate.x) + Math.abs(drift.x) > .008 || Math.abs(zoom.x - zoomTo) > 1e-3) return false;
      for (const r of rings) if (r.age < r.life) return false;
      for (const s of turning) if (Math.abs(s.v) > 5e-4) return false;
      for (const s of sliding) if (Math.abs(s.v) > .1) return false;
      for (const t of tags) if (Math.abs(t.o - t.to) > 2e-3) return false;
      for (let i = 0; i < n; i++) if (Math.abs(warm[i] - warmTo[i]) > 2e-3 || Math.abs(asks[i] - (tags[i]?.ask ? 1 : 0)) > 2e-3) return false;
      return true;
    }
    function tick(now) {
      raf = 0; if (!W && !size()) return;
      const gap = Math.max(0, now - last), t0 = performance.now(); last = now;
      if (!reduce) watch(gap);      // before anything is drawn, because another size wipes the canvas
      advance(Math.min(gap, 80) / 1000); draw(); cost += (performance.now() - t0 - cost) * .05;
      if (reduce) return;
      calm = settled() ? calm + 1 : 0; if (calm < 10) raf = requestAnimationFrame(tick); else rate.x = rate.v = drift.x = drift.v = 0;
    }
    function wake() { calm = 0; if (raf || !on || lost || off.signal.aborted) return; last = performance.now(); raf = requestAnimationFrame(tick); }

    /* ---------- fingers, mouse, keyboard ---------- */
    const fingers = new Map(); let hold = null, tapped = null, touchedAt = -1e9, lastTap = { t: -1e9, x: 0, y: 0 };
    const slotAt = e => { const el = e.target.closest?.('.dlabel'); return el ? tags.findIndex(t => t.el === el) : -1; };
    const nearest = (x, y) => { let best = -1, least = 36; for (let i = 0; i < tags.length; i++) { const d = Math.hypot(hx[i] - x, hy[i] - y); if (d < least && !tags[i].off) { least = d; best = i; } } return best; };
    const spread = () => { const [a, b] = [...fingers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) }; };
    // How far the camera can be pushed. Past that it follows less and less, like pulling a rubber band. loose is the way back: where the finger is when the camera is there.
    const farX = () => view.fx.x * .8, farY = () => view.fy.x * .75;
    const band = (v, limit) => { const past = Math.abs(v) - limit; return past <= 0 ? v : Math.sign(v) * (limit + (1 - 1 / (past * .9 / limit + 1)) * limit * .6); };
    const loose = (v, limit) => { const past = Math.abs(v) - limit; return past <= 0 ? v : Math.sign(v) * (limit + (1 / (1 - Math.min(past / limit / .6, .98)) - 1) * limit / .9); };
    const grab = e => Object.assign(hold, { sx: e.x, sy: e.y, ox: e.x, oy: e.y, px: loose(panX.x, farX()), py: loose(panY.x, farY()), trail: [] });
    const SWING = () => 3.4 / clamp(Math.min(W, H), 320, 760) / Math.sqrt(Math.max(1, zoom.x));      // radians for every pixel: once across a phone is a little more than half a turn
    const stir = () => { home = swipe = false; if (!paused && !reduce) rest = 4; };
    function down(e) {
      if (e.pointerType === 'mouse' && e.button || fingers.size > 1 || !mesh) return;
      const box = canvas.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top; touchedAt = performance.now(); whirl = 0; if (owed) { nudge(-owed); owed = 0; lift.x = liftHome; } lift.v = 0;
      if (!fingers.size) hold = { box, turned: 0, lift: lift.x, drag: e.pointerType === 'mouse' && e.shiftKey, on: slotAt(e), x0: x, y0: y, t0: e.timeStamp, moved: false, pinched: false, mouse: e.pointerType === 'mouse', homeX: panX.x, homeY: panY.x, rest, said: false };
      fingers.set(e.pointerId, { x, y }); try { (e.target.closest('.dlabel') || e.target).setPointerCapture(e.pointerId); } catch (err) { /* it has already gone up */ }
      if (fingers.size === 2) { hold.pinched = hold.moved = true; stir(); const s = spread(); hold.gap = s.d; hold.zoom = zoom.x; grab(s); } else grab({ x, y });
      hold.trail.push({ x, y, t: e.timeStamp }); wake();
    }
    function move(e) {
      const f = fingers.get(e.pointerId); if (!f) { hover(e); return; }
      f.x = e.clientX - hold.box.left; f.y = e.clientY - hold.box.top;
      if (!hold.moved) { if (Math.hypot(f.x - hold.x0, f.y - hold.y0) <= 8) return; hold.moved = true; stir(); grab(f); }
      if (!hold.said && e.timeStamp - hold.t0 > 200) { hold.said = true; tell(); }      // a flick to the next page is over by now
      const at = fingers.size === 2 ? spread() : f;
      if (fingers.size === 2) { const z = hold.zoom * at.d / hold.gap; zoom.x = zoomTo = z < SPAN[0] ? SPAN[0] * (z / SPAN[0]) ** .35 : z > SPAN[1] ? SPAN[1] * (z / SPAN[1]) ** .35 : z; zoom.v = 0; }
      if (fingers.size < 2 && !hold.drag) {      // one finger turns it, as if it were a globe in your hand
        const by = (at.x - hold.ox) * SWING(); nudge(by); hold.turned += by; lift.x = clamp(lift.x + (at.y - hold.oy) * SWING() * .8, -RISE * 1.15, RISE * 1.15); lift.v = 0; hold.ox = at.x; hold.oy = at.y;
        hold.trail.push({ x: at.x, y: at.y, t: e.timeStamp }); if (hold.trail.length > 12) hold.trail.shift(); wake(); return;
      }
      const per = 1 / (view.unit.x * zoom.x); hold.wantX = hold.px + (at.x - hold.sx) * per; hold.wantY = hold.py - (at.y - hold.sy) * per;
      panX.x = band(hold.wantX, farX()); panY.x = band(hold.wantY, farY()); panX.v = panY.v = 0;
      hold.trail.push({ x: at.x, y: at.y, t: e.timeStamp }); if (hold.trail.length > 12) hold.trail.shift(); wake();
    }
    function up(e, cancelled) {
      const f = fingers.get(e.pointerId); if (!f) return; fingers.delete(e.pointerId); touchedAt = performance.now(); wake();
      if (fingers.size) { const left = [...fingers.values()][0]; grab(left); hold.trail.push({ x: left.x, y: left.y, t: e.timeStamp }); return; }      // one of two fingers is still down
      const g = hold; hold = null; zoomTo = clamp(zoomTo, ...SPAN);
      if (!g.moved) { if (!cancelled) tap(g, f, e.timeStamp); return; }
      if (!cancelled) {
        const dx = f.x - g.x0, dy = f.y - g.y0, now = e.timeStamp, from = g.trail[Math.max(0, Math.min(g.trail.length - 2, g.trail.findIndex(p => now - p.t < 100)))], ms = Math.max(8, now - from.t), vx = (f.x - from.x) / ms, vy = (f.y - from.y) / ms, per = 1000 / (view.unit.x * zoom.x);
        // Only a short, quick flick to the side is for the next page. Whoever turns the mesh takes longer than that.
        if (!g.mouse && !g.pinched && Math.abs(dx) >= 48 && Math.abs(dx) > 1.6 * Math.abs(dy) && now - g.t0 < 300) { owed = g.turned; liftHome = g.lift; swipe = true; homeX = g.homeX; homeY = g.homeY; rest = g.rest; tell(); onFlick?.(dx < 0 ? 1 : -1); return; }
        if (!reduce && now - g.trail[g.trail.length - 1].t < 60) {
          if (g.pinched || g.drag) { panX.v = clamp(vx * per, -4, 4); panY.v = clamp(-vy * per, -4, 4); } else { whirl = clamp(vx * 1000 * SWING(), -6, 6); lift.v = clamp(vy * 1000 * SWING() * .8, -3, 3); }
        }
      }
      tell();
    }
    function tap(g, f, now) {
      const slot = g.on >= 0 ? g.on : nearest(f.x, f.y);
      if (slot >= 0) { const t = tapped = { slot }; setTimeout(() => { if (tapped === t) open(slot); }, 90); return; }      // the click that follows opens it. Opening it now would let that click land on whatever has just opened
      if (now - lastTap.t < 340 && Math.hypot(f.x - lastTap.x, f.y - lastTap.y) < 40) { lastTap.t = -1e9; recentre(); } else lastTap = { t: now, x: f.x, y: f.y };
    }
    function open(slot) { tapped = null; if (tags[slot] && !off.signal.aborted) onOpen?.(tags[slot].id); }
    function click(e) {
      if (tapped) { open(tapped.slot); return; }
      const slot = slotAt(e); if (slot >= 0 && performance.now() - touchedAt > 700) open(slot);      // from the keyboard or a screen reader. After a finger, the tap has already done it
    }
    function recentre() { home = true; swipe = false; whirl = owed = 0; zoomTo = 1; panX.v = panY.v = 0; wake(); }
    function hover(e) { if (e.pointerType !== 'mouse') return; const box = canvas.getBoundingClientRect(), was = over; over = slotAt(e); if (over < 0) over = nearest(e.clientX - box.left, e.clientY - box.top); if (over !== was) { canvas.style.cursor = over >= 0 ? 'pointer' : 'grab'; wake(); } }
    function wheel(e) {
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;      // sideways on a trackpad turns the page
      e.preventDefault(); if (!mesh) return; const box = canvas.getBoundingClientRect(), by = Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -120, 120) * (e.ctrlKey ? .01 : .0016)), to = clamp(zoomTo * by, ...SPAN);
      const x = (e.clientX - box.left - view.cx.x) / view.unit.x, y = -(e.clientY - box.top - view.cy.x) / view.unit.x, k = 1 / to - 1 / zoomTo; stir(); tell();
      panX.x = clamp(panX.x + x * k, -farX(), farX()); panY.x = clamp(panY.x + y * k, -farY(), farY()); zoomTo = to; wake();      // what is under the pointer stays there
    }
    for (const el of labels ? [canvas, labels] : [canvas]) {
      hear(el, 'pointerdown', down); hear(el, 'pointermove', move); hear(el, 'pointerup', e => up(e)); hear(el, 'pointercancel lostpointercapture', e => up(e, true));
      hear(el, 'pointerleave', () => { if (over >= 0) { over = -1; wake(); } }); hear(el, 'wheel', wheel, { passive: false }); hear(el, 'click', click);
    }
    if (labels) {      // from the keyboard: the camera comes closer for a while, then everything moves on
      hear(labels, 'focusin', e => { const slot = slotAt(e); if (slot >= 0 && e.target.matches(':focus-visible')) { looking = slot; lookFor = 9; shuffle = true; wake(); } });
      hear(labels, 'focusout', () => { looking = -1; wake(); });
    }
    canvas.style.touchAction = 'none'; canvas.style.cursor = 'grab';
    // The phone can take the graphics chip away from a page in the background. Everything on it is gone then, so it is built again.
    hear(canvas, 'webglcontextlost', e => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); raf = 0; clear(); });
    hear(canvas, 'webglcontextrestored', () => { lost = false; size(); wake(); });
    document.fonts?.ready.then(() => { if (off.signal.aborted || !W) return; measure(); fit(bornAt < .3); wake(); });

    /* ---------- what the page can do with it ---------- */
    const state = () => ({ pan: autoPan && !rest, paused, dir });
    function tell() { const s = state(), as = `${s.pan} ${s.paused} ${s.dir}`; if (as !== told) { told = as; onChange?.(s); } }
    told = `${state().pan} ${paused} ${dir}`;
    // With reduced motion nothing moves by itself, so the buttons turn the mesh one step instead.
    function step(way) { turn.x += way * .5; phase += way * .9; wake(); }
    const api = {
      set, state,
      pan(v) { if (reduce) { step(dir); return; } autoPan = !!v; rest = 0; tell(); wake(); },
      pause(v) { if (reduce) { step(dir); return; } paused = !!v; tell(); wake(); },
      reverse() { dir = -dir; if (reduce) step(dir); tell(); wake(); },
      inset(v) { let other = false; for (const k in free) { const x = +v?.[k] || 0; if (x !== free[k]) { free[k] = x; other = true; } } if (other && W) { fit(!frames); wake(); } },
      focus(id) { const slot = id ? tags.findIndex(t => t.id === id) : -1; if (slot === focused) return; focused = slot; shuffle = slot >= 0; if (W) fit(); wake(); },
      mood(v) { mood = ['listening', 'thinking', 'speaking'].includes(v) ? v : 'idle'; nextRing = Math.min(nextRing, .15); wake(); },
      level(v) { loudTo = clamp(+v || 0, 0, 1); if (!reduce) wake(); },
      run(v) { on = !!v; if (on) { skip = 20; if (W) size(); wake(); } else { cancelAnimationFrame(raf); raf = 0; } },
      resize() { if (!size()) return; if (on && !lost) { advance(0); draw(); } wake(); },      // at once, or the page would show an empty canvas for a moment
      // What the instruments around it show: which way it faces and from how far up, how close it is, and how fast it is drawn.
      gauges: () => ({ az: ((Math.round(facing.yaw * 360 / TAU) % 360) + 360) % 360, el: Math.round(facing.pitch * 360 / TAU), zoom: facing.scale, fps: Math.min(120, Math.round(1000 / span)), nodes: mesh ? mesh.dots.length : 0, running: !!raf }),
      stats: () => ({ fps: Math.round(1000 / span), dpr, calls: R.info.render.calls, triangles: R.info.render.triangles, points: R.info.render.points, lines: links, nodes: mesh ? mesh.dots.length : 0, frames, ms: +cost.toFixed(3), running: !!raf }),
      dispose() { off.abort(); cancelAnimationFrame(raf); raf = 0; tags.forEach(t => t.el.remove()); tags = []; clear(); R.dispose(); },
      // For tests: moves the clock by hand, one frame at a time, draws the last one unless told not to, and says where the hubs and their labels are.
      _step(ms, paint = true) {
        if (!W && !size()) return []; for (let left = ms; left > .01; left -= 1000 / 60) advance(Math.min(left, 1000 / 60) / 1000); if (paint) draw();
        return tags.map((t, i) => ({ id: t.id, x: hx[i], y: hy[i], depth: hd[i], label: { x: t.px, y: t.py, w: t.w, h: t.h, opacity: t.po, shown: !t.gone } }));
      },
    };
    tones = NEON.map((_, i) => NEON[NEON.findIndex((_, k) => slotOf(k, n) === i)]); hubs = spots(n);
    if (size()) wake();
    return api;
  }
  function mount(canvas, opts) {
    try { return start(canvas, opts); } catch (e) { console.warn('The constellation can\u2019t be shown on this device:', e.message); return null; }
  }

  const Neural = { mount, weave, settle, spots };
  if (typeof module === 'object' && module.exports) module.exports = Neural; else root.Neural = Neural;
})(globalThis);
