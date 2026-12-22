// The Jarvis Core Orb: a small hot core inside a shell of linked points, with instrument rings around it.
// It is the face of voice mode, so each mood has its own shape, colour and direction, and you can tell them
// apart at a glance, without reading a word:
//   idle       breathes and turns slowly. Cyan with hints of violet.
//   listening  opens towards you like an iris, the rings turn face on, and sound runs inwards. Cyan to lime.
//   thinking   everything winds inwards while the rings tumble. Violet to magenta to white.
//   speaking   every syllable sends a wave outwards. Cyan core, orange and pink crests.
// It is plain WebGL without Three.js, so it is there before that big file has loaded. All the movement is worked out
// in the shaders: a frame is five draw calls and one short list of numbers.
(root => {
  const MOODS = ['idle', 'listening', 'thinking', 'speaking'];

  /* ---------- how the moods differ: one row per thing, one column per mood, in the order above ----------
     Lengths are in shell radii, speeds in radians per second. While the mood changes, every row is a mix of its columns. */
  const LOOK = {
    deep:   ['#4a3cff', '#0a7cff', '#5218ff', '#2458ff'],      // the far side of the shell
    main:   ['#25d5ff', '#2dffc4', '#b43bff', '#25d5ff'],      // the near side
    crest:  ['#9a62ff', '#a6ff3d', '#ff2bd6', '#ff7d1a'],      // what stands out: waves, sparks, signals
    crest2: ['#2ee6ff', '#38f5e0', '#c98bff', '#ff3d9a'],      // and its companion
    cool:   ['#4a3cff', '#12d98a', '#6a1fff', '#ff1f5a'],      // what light turns into while it fades: dim orange would be brown, dim lime olive
    hot:    ['#c9f7ff', '#e4ffd0', '#ffe0ff', '#c9f7ff'],      // the middle of the core
    size:   [1, 1.05, .95, 1],
    breath: [.03, .014, .01, .008],                            // how deep it breathes
    hills:  [.06, .03, .08, .055],                             // height of the slow swell on the shell
    flow:   [.3, .4, 1.4, .7],                                 // how fast that swell rolls
    open:   [0, .5, 0, .12],                                   // how far the shell opens towards you
    twist:  [0, 0, 1.5, 0],                                    // how far it is wound up
    turn:   [.14, .07, .8, .2],                                // how fast it turns
    points: [1, 1, 1.15, .95],                                 // brightness of the points,
    links:  [.75, .6, .75, .6],                                // of the lines between them,
    glow:   [1, .7, .9, .7],                                   // of the haze around them,
    rings:  [.8, 1.1, .95, .8],                                // and of the rings
    core:   [.066, .062, .078, .072],                          // radius of the core
    push:   [0, .06, 0, .14],                                  // how far a wave lifts the shell
    ticks:  [0, .3, 0, .12],                                   // how far the ticks rise with sound
    signal: [.14, .2, .5, .32],                                // how many of the lines carry a signal
    sparks: [.14, .3, 1, .5],                                  // how many of the sparks are out
    wind:   [.05, .11, .24, .2],                               // how fast they live
    spiral: [1.2, 1.2, 5.2, 1.2],                              // how fast the arms wind inwards
    radA:   [1.22, 1.2, 1.15, 1.25],                           // radius of each ring,
    radB:   [1.42, 1.57, 1.34, 1.44],
    radC:   [1.63, 1.71, 1.58, 1.64],
    spinA:  [.12, .06, 1.1, .2],                               // how fast it turns,
    spinB:  [-.09, -.05, -1.5, -.16],
    spinC:  [.06, .035, 1.9, .12],
    tiltAx: [1.7, .07, .5, .35], tiltAy: [.9, .05, .2, 2.1],   // and the way it faces: 0, 0 is towards you
    tiltBx: [-1.1, -.06, -.5, -1], tiltBy: [.8, .06, .5, .9],
    tiltCx: [.3, .03, .1, .22], tiltCy: [-.62, -.07, -.5, 1.05],
    tumble: [.1, .12, 1.5, .16],                               // how fast the rings sway,
    sway:   [.14, .04, 1.5, .12],                              // and how far
  };

  /* ---------- what the shaders are told ----------
     One list of vec4s with the same names on both sides, so a frame is one upload per program. */
  const WAVES = 8, RINGS = 4, HEARD = 32;
  const AT = {};
  let slots = 0, names = '';
  for (const [name, n] of Object.entries({ FIT: 1, TIME: 1, SHAPE: 1, MOOD: 1, LIGHT: 1, CORE: 1, MORE: 1, TURN: 3, INNER: 3, DEEP: 1, MAIN: 1, CREST: 1, CREST2: 1, COOL: 1, HOT: 1, WAVE: WAVES, RING: RINGS * 3 })) {
    AT[name] = slots * 4; names += n > 1 ? `#define ${name}(i) U[${slots} + (i)]\n` : `#define ${name} U[${slots}]\n`; slots += n;
  }

  /* ---------- shaders ----------
     Everything is light that is added up, so nothing needs sorting. alpha is the brightest channel, which makes the
     canvas a proper see-through picture: over black it is pure light, over anything else there is no box around it. */
  const HEAD = `#version 300 es
precision highp float;
uniform vec4 U[${slots}];
${names}
#define UNIT FIT.w                                               // one shell radius on the canvas, where 1 is half the short side
#define PX CORE.w                                                // one CSS pixel in real pixels, and less when the orb is very small
#define LEVEL LIGHT.w                                            // how loud it is
const float TAU = 6.2831853;
float bump(float x) { return exp(-x * x); }
// Nothing may be cut off by the edge of the canvas, so all light runs out before it gets there.
float edge(vec2 q) { return 1. - smoothstep(.8, .985, length(q)); }
`;
  const RIPPLES = `
// The waves at this distance from the middle. x: strength, y: strength times hue, z: which way they push.
vec3 waves(float rho) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < ${WAVES}; i++) {
    vec4 w = WAVE(i); float x = (rho - w.x) * w.z;               // it arrives all at once, and the light behind it trails off
    sum += w.y * (x > 0. ? bump(x * 16.) : exp(x * 7.5)) * vec3(1., w.w, w.z);
  }
  return sum;
}
// A passing wave takes over the colour of what it passes.
vec3 dye(vec3 c, vec3 wave) {
  float w = min(1., wave.x); vec3 hue = mix(CREST.rgb, CREST2.rgb, wave.y / max(wave.x, .001));
  return mix(c, mix(COOL.rgb, hue, smoothstep(.1, .55, w)), smoothstep(.06, .3, w));
}
// Two arms of light that wind inwards, for thinking.
float arms(vec2 p, float rho) { return .5 + .5 * cos(2. * atan(p.y, p.x) + 7. * log(rho + .12) + TIME.z); }
`;
  const SHELL = RIPPLES + `
// Rolling hills out of a few rounds of crossed sines, about -1 to 1.
float hills(vec3 p) {
  float h = 0., a = .5;
  for (int i = 0; i < 3; i++) { p += .7 * sin(p.yzx * 1.3 + TIME.x * (1. + .3 * float(i))); h += a * dot(sin(p), cos(p.zxy)); p = p.zxy * 1.7 + 2.1; a *= .5; }
  return h;
}
// Where a point of the shell is now. d: its direction on the resting sphere. layer: 1 is the shell, less is the cage inside it.
vec3 place(vec3 d, float layer, out float lift, out vec3 wave) {
  bool cage = layer < .9;
  vec3 v = cage ? mat3(INNER(0).xyz, INNER(1).xyz, INNER(2).xyz) * d : mat3(TURN(0).xyz, TURN(1).xyz, TURN(2).xyz) * d;
  lift = hills(d * 1.5 + (cage ? 4. : 0.));
  float rho = length(v.xy), hole = SHAPE.z * (cage ? .4 : 1.) * (1. + .22 * LEVEL);
  float wind = SHAPE.w * (1. - rho), c = cos(wind), s = sin(wind); vec2 u = mat2(c, s, -s, c) * v.xy / max(rho, 1e-4);
  rho = sqrt(hole * hole + (1. - hole * hole) * rho * rho);      // a disc becomes a ring of the same area: the iris opens
  v = vec3(u * rho, (v.z < 0. ? -1. : 1.) * sqrt(max(0., 1. - rho * rho)));
  float r = layer * SHAPE.x * (1. + lift * SHAPE.y + MOOD.y * LEVEL * .03 * sin(rho * 34. + TIME.w * 11.));      // and ripples with sound
  wave = waves(rho * r);
  return v * (r + wave.z * LIGHT.z * layer);
}
`;
  const VIEW = `
// From shell radii to the canvas, through a long lens. z: how much bigger things look there because they are nearer.
vec3 seen(vec3 p) { float s = 7. / (7. - p.z); return vec3(p.xy * s * UNIT, s); }
// A line is a ribbon that keeps its width in pixels, whatever the distance.
vec2 ribbon(vec2 at, vec2 along, float side, float wide) { vec2 n = vec2(-along.y, along.x); return at + n / max(length(n), 1e-6) * side * wide / FIT.z; }
// What is behind the shell shines through it faintly.
float veil(vec3 p) { return 1. - .78 * smoothstep(.1, -.25, p.z) * smoothstep(1.05, .9, length(p.xy)); }
`;
  const PAINT = `
out vec4 light;
void shine(vec3 c) { light = vec4(c, max(c.r, max(c.g, c.b))); }
// A hairline from the distance to its middle in pixels: crisp, with a faint glow.
float hair(float px) { float w = .33 * PX + .14; return bump(px / w) + .13 * bump(px / (w * 4.)); }
`;

  const SHADERS = {
    /* the core, the haze and the waves: one big triangle over the whole canvas */
    glow: [`
in vec2 corner; out vec2 q;
void main() { q = corner / FIT.xy; gl_Position = vec4(corner, 0., 1.); }
`, RIPPLES + `
in vec2 q;
float chance(float n) { return fract(sin(n * 127.1) * 43758.5453); }
// Soft random numbers around a circle in n steps. The end meets the beginning.
float around(float x, float n) { float i = floor(x), f = fract(x); return mix(chance(mod(i, n)), chance(mod(i + 1., n)), f * f * (3. - 2. * f)); }
void main() {
  float d = length(q); if (d >= 1.) { light = vec4(0.); return; }
  float rho = d / UNIT, a = atan(q.y, q.x);
  // the core: a white-hot point in a corona of fine fibres, like the iris of an eye
  float k = rho / CORE.x, at = a / TAU + .5, n = MORE.y;
  float reach = around(at * n + TIME.w * .7, n); reach = (.45 + 2.6 * reach * reach) * (1. + LEVEL * .8 + MOOD.z * .4);
  float corona = exp(-max(k - .8, 0.) / reach) * (.3 + around(at * n * 2. - TIME.w * 1.3, n * 2.)) * smoothstep(.2, 1.2, k);
  vec3 c = HOT.rgb * bump(k * 1.02) * 1.4 + mix(MAIN.rgb, HOT.rgb, .35) * corona * .5 * CORE.y;
  c += MAIN.rgb * CORE.y * (.34 / (1. + k * k * .4) + .03 / (1. + k * .3));
  // the shell: light that hugs its inside, and a soft halo outside
  float x = rho - SHAPE.x * 1.01, limb = .13 * exp(x < 0. ? x * 6. : x * -11.), halo = x < 0. ? 0. : .055 * exp(x * -2.4) * (1. - exp(x * -9.));
  c += (mix(DEEP.rgb, MAIN.rgb, .5 + .4 * sin(a + TIME.x * .3)) * limb + mix(DEEP.rgb, MAIN.rgb, .3) * halo) * CORE.z;
  // thinking
  float arm = arms(q, rho);
  c += mix(DEEP.rgb, CREST.rgb, arm) * arm * arm * arm * MOOD.z * .2 * smoothstep(1.2, .5, rho) * smoothstep(.05, .3, rho);
  // the waves: a hairline front, and light that cools down behind it
  for (int i = 0; i < ${WAVES}; i++) {
    vec4 w = WAVE(i); if (w.y < .002) continue;
    float s = (rho - w.x) * w.z, px = s * UNIT * FIT.z / PX, lobe = .72 + .28 * cos(a * 2. + w.x * 2.5 + w.w * 2.); vec3 hue = mix(CREST.rgb, CREST2.rgb, w.w);
    c += w.y * lobe * (COOL.rgb * (s > 0. ? 0. : .3 * exp(s * 8.)) + hue * .4 * bump(px / (s > 0. ? 2.5 : 8.)) + mix(hue, vec3(1.), .3) * 1.15 * bump(px / .75));
  }
  c *= pow(1. - d * d, 1.4);
  // A dark, wide glow shows steps in 8 bits; a little noise hides them.
  float grain = fract(sin(dot(gl_FragCoord.xy + fract(TIME.w) * 61., vec2(12.9898, 78.233))) * 43758.5453) - .5;
  shine(max(c + grain / 255. * min(1., max(c.r, max(c.g, c.b)) * 255.), 0.));
}
`],
    /* the points of the shell */
    points: [SHELL + VIEW + `
in vec4 spot; in vec4 trait;                                     // direction, layer | size, is a node, colour, random
out vec3 tone; out vec2 soft;
void main() {
  float lift; vec3 wave; vec3 p = place(spot.xyz, spot.w, lift, wave), c = seen(p);
  float near = smoothstep(-1.05, 1.05, p.z), rho = length(p.xy), w = min(1., wave.x), arm = arms(p.xy, rho);
  vec3 col = mix(DEEP.rgb, MAIN.rgb, smoothstep(-.75, .45, p.z + lift * .6 + p.y * .3));
  col = dye(mix(col, trait.z < .5 ? CREST.rgb : CREST2.rgb, step(.8, fract(trait.z * 2.)) * .8), wave);
  // currents run along the slopes of the hills, so even the fine dust shows the shape of the surface
  float stream = .35 + .5 * smoothstep(-.3, .9, lift) + .8 * bump((lift - .12) * 5.);
  float lit = mix(.2, 1., near * near) * (mix(stream, .9 + .4 * max(lift, 0.), trait.y) + .45 * pow(rho, 5.)) * mix(1., .25 + 1.5 * arm * arm, SHAPE.w / 1.5);
  lit *= .82 + .18 * sin(TIME.w * (1. + trait.w * 2.) + trait.w * 40.);
  lit = (lit * (1. - w * .5) + w * 1.1) * LIGHT.x * edge(c.xy);
  float node = trait.y, wide = trait.x * PX * c.z * c.z * (1. + w * .5);
  tone = (col + vec3(1.) * node * (.3 * near * (1. - w) + w * w * .3)) * lit * mix(.85, .95, node);
  // a speck is never drawn sharper than the pixels can show, or it would flicker while it moves
  soft = node > .5 ? vec2(0.) : vec2(max(.62, wide * .28), 0.); if (node < .5) wide = ceil(soft.x * 5.2); soft.y = wide;
  gl_PointSize = wide;
  gl_Position = vec4(c.xy * FIT.xy, 0., 1.);
}
`, `
in vec3 tone; in vec2 soft;                                      // how soft a speck is in pixels (0: it is a node), size of the square
void main() {
  float d = length(gl_PointCoord - .5) * 2.; if (d >= 1.) discard;
  shine(tone * (soft.x > 0. ? bump(d * .5 * soft.y / soft.x) : (bump(d * 4.6) + .2 * bump(d * 1.8)) * (1. - d * d)));
}
`],
    /* hairlines from node to node, with a signal running along some of them */
    links: [SHELL + VIEW + `
in vec2 corner; in vec4 from; in vec4 to; in vec2 trait;         // direction, layer (twice) | strength, random
out vec3 tone; out vec3 run; out vec3 dist;
void main() {
  float la, lb; vec3 wa, wb; vec3 A = place(from.xyz, from.w, la, wa), B = place(to.xyz, to.w, lb, wb), a = seen(A), b = seen(B);
  bool first = corner.x < .5; vec3 p = first ? A : B, c = first ? a : b, wave = first ? wa : wb;
  float near = smoothstep(-1.05, 1.05, p.z), w = min(1., wave.x), lit = LIGHT.y * edge(c.xy);
  if (from.w > .9) lit *= smoothstep(.62, .9, length(A.xy + B.xy) * .5 / max(SHAPE.z, .05));      // a line across the open iris would close it
  vec3 col = dye(mix(DEEP.rgb, MAIN.rgb, smoothstep(-.6, .7, p.z + (first ? la : lb) * .5 + p.y * .3)), wave);
  tone = col * (mix(.12, .8, near * near) * (.7 + .3 * length(p.xy)) + w * .9) * trait.x * lit;
  run = mix(CREST.rgb, vec3(1.), .35) * mix(.2, 1., near) * lit * smoothstep(-.02, .02, MORE.z - trait.y);
  float wide = 4. * PX; dist = vec3(corner.y * wide, corner.x, fract(trait.y * 17. + TIME.w * (.18 + .3 * fract(trait.y * 5.)) * (1. + MOOD.z * 2.)) * 3. - 1.);
  gl_Position = vec4(ribbon(c.xy, b.xy - a.xy, corner.y, wide) * FIT.xy, 0., 1.);
}
`, `
in vec3 tone; in vec3 run; in vec3 dist;                         // dist: pixels from the middle of the line, place along it, place of the signal
void main() { shine((tone + run * exp(-max(dist.z - dist.y, 0.) * 7.) * step(dist.y, dist.z) * 1.6) * hair(dist.x)); }
`],
    /* the instrument rings: circles, ticks and beads */
    rings: [RIPPLES + VIEW + `
uniform float heard[${HEARD}];                                   // how loud it was: now first, then further and further back
in vec2 corner; in vec4 span; in vec4 part;                      // angle and radius of both ends | ring, kind (0 line, 1 tick, 2 bead), weight, random
out vec3 tone; out vec4 dist;
float loud(float x) { float i = clamp(x, 0., 1.) * ${HEARD - 2}.; int j = int(i); return mix(heard[j], heard[j + 1], fract(i)); }
void main() {
  int n = int(part.x) * 3; vec4 X = RING(n), Y = RING(n + 1), C = RING(n + 2);
  float a = mix(span.x, span.y, corner.x), up = 0.;
  vec3 dir = X.xyz * cos(a) + Y.xyz * sin(a), wave = waves(length(dir.xy) * X.w);
  if (part.y == 1.) {                                            // a tick rises with the sound: what is heard now at the top, the last moments running down both sides
    float down = abs(atan(dir.x, dir.y)) / 3.14159265;
    up = min(1.1, pow(loud(down * .8), .8) * (.7 + .3 * sin(part.w * 40.)) + .1 + .1 * sin(down * 19. - TIME.w * 3.) + min(1., wave.x) * .4) * Y.w;
  }
  vec3 A = dir * (X.w + span.z), B = dir * (X.w + span.w + up * sign(span.w)), p = corner.x < .5 ? A : B, a2 = seen(A), b2 = seen(B);
  float glint = pow(.5 + .5 * cos(a - part.x * 2.1 - TIME.w * .35), 6.), wide = 5. * PX, len = length(b2.xy - a2.xy) * FIT.z;
  vec2 at;
  if (part.y == 0.) {                                            // a piece of a circle points the same way at its end as the next one at its start, so no seam shows
    at = ribbon(a2.xy, seen(A + (Y.xyz * cos(a) - X.xyz * sin(a)) * .01).xy - a2.xy, corner.y, wide); dist = vec4(corner.y * wide, 0., 0., 0.);
  } else {                                                       // a tick has round ends, and a bead is a tick without any length
    vec2 u = part.y == 2. ? vec2(1., 0.) : (b2.xy - a2.xy) / max(length(b2.xy - a2.xy), 1e-6); float end = corner.x * 2. - 1.;
    at = ribbon(mix(a2.xy, b2.xy, corner.x) + u * end * wide / FIT.z, u, corner.y, wide);
    dist = vec4(corner.y * wide, mix(-wide, len + wide, corner.x), len, part.y);
  }
  float lit = (mix(.3, 1., smoothstep(-1.4, 1.4, p.z)) * (.6 + .9 * glint) + min(1., wave.x) * .8) * veil(p) * part.z * C.w * edge(at);
  tone = mix(mix(dye(C.rgb, wave), CREST.rgb, clamp(up * corner.x * 4., 0., .85)), vec3(1.), .12 + .35 * glint) * lit;
  gl_Position = vec4(at * FIT.xy, 0., 1.);
}
`, `
in vec3 tone; in vec4 dist;                                      // pixels from the middle of the line, pixels along it, its length, kind
void main() {
  float d = length(vec2(dist.x, max(0., max(-dist.y, dist.y - dist.z)))) / PX;
  shine(tone * (dist.w > 1.5 ? 1.6 * bump(d / .95) + .3 * bump(d / 2.5) : hair(d * PX)));
}
`],
    /* sparks with a tail. In thought they circle the shell and then wind down into the core */
    sparks: [VIEW + `
in vec2 corner; in vec4 seed; in vec2 piece;                     // piece: where on the tail it begins and ends, from the head. 0, 0 is the head itself
out vec3 tone; out vec3 dist;
// u: its age, 0 to 1
vec3 path(float u, vec3 X, vec3 Y) {
  float fall = smoothstep(.4, 1., u), a = TAU * (seed.z + dot(MOOD, vec4(1.3, .5, 1.25, .3)) * u + MOOD.z * 1.5 * fall * fall);
  return (X * cos(a) + Y * sin(a)) * dot(MOOD, vec4(1.1, 1.8 - .95 * u, mix(1.05 + .4 * pow(1. - u, 7.), .1, fall * fall * (2. - fall)), .3 + 1.45 * u));
}
void main() {
  float u = fract(seed.x + TIME.y * (.75 + .125 * floor(seed.y * 5.))), k = mix(piece.x, piece.y, corner.x), s = u - dot(MOOD, vec4(.09, .07, .15, .1)) * k;
  vec3 n = normalize(mix(vec3(.16, .34, .93), vec3(sin(seed.y * 61.), cos(seed.y * 37.), sin(seed.y * 91.)), dot(MOOD, vec4(.62, 1., .3, 1.))) + 1e-3);
  vec3 X = normalize(cross(n, vec3(.31, .87, .38))), Y = cross(n, X), p = path(s, X, Y), c = seen(p);
  float on = smoothstep(seed.w - .06, seed.w + .02, MORE.x) * smoothstep(0., .12, u) * smoothstep(1., .93, u) * smoothstep(0., .03, s);
  float fade = pow(1. - k, 1.7), wide = mix(6., 3., k) * PX;
  vec3 hue = mix(COOL.rgb, seed.y < .5 ? CREST.rgb : CREST2.rgb, sqrt(fade) * on);
  tone = mix(hue, vec3(1.), .6 * fade * fade) * fade * on * mix(.35, 1., smoothstep(-1.2, 1.2, p.z)) * veil(p) * edge(c.xy);
  vec2 o = vec2(corner.x * 2. - 1., corner.y) * wide; bool head = piece.y == 0.;
  dist = head ? vec3(o, 0.) : vec3(corner.y * wide, 0., wide);
  gl_Position = vec4((head ? c.xy + o / FIT.z : ribbon(c.xy, seen(path(s + .004, X, Y)).xy - c.xy, corner.y, wide)) * FIT.xy, 0., 1.);
}
`, `
in vec3 tone; in vec3 dist;
void main() {
  float d = length(dist.xy) / PX;
  shine(tone * (dist.z == 0. ? .8 * bump(d / 1.1) + .35 * bump(d / 2.8) : 1.2 * bump(dist.x / (.5 * PX + .14)) + .14 * bump(dist.x / (dist.z * .5))));
}
`],
  };
  // What one item of each holds, and how many numbers that is.
  const HOLDS = {
    glow: [['corner', 2]], points: [['spot', 4], ['trait', 4]], links: [['from', 4], ['to', 4], ['trait', 2]], rings: [['span', 4], ['part', 4]], sparks: [['seed', 4], ['piece', 2]],
  };

  /* ---------- shapes ---------- */
  // Always the same "random" numbers, so the orb looks the same every time it is opened.
  const dice = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const unit = ([x, y, z]) => { const n = Math.hypot(x, y, z) || 1; return [x / n, y / n, z / n]; };
  const between = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const apart = (a, b) => { const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return Math.sqrt(x * x + y * y + z * z); };
  const pairs = (list, reach) => list.flatMap((a, i) => list.flatMap((b, j) => j > i && apart(a, b) < reach ? [[i, j]] : []));
  // n points spread evenly over a ball. nudge: how far from their even places, in steps between them.
  function ball(n, nudge, rand) {
    const off = () => (rand() - .5) * 3.5 / Math.sqrt(n) * nudge;
    return Array.from({ length: n }, (_, i) => { const y = 1 - (i + .5) / n * 2, r = Math.sqrt(1 - y * y), a = i * 2.3999632; return unit([Math.cos(a) * r + off(), y + off(), Math.sin(a) * r + off()]); });
  }
  // Two nodes are joined when no other is in between. That makes one web without crossings, long and short lines mixed.
  const web = nodes => pairs(nodes, 9 / Math.sqrt(nodes.length)).filter(([i, j]) => { const m = between(nodes[i], nodes[j]), r = apart(nodes[i], nodes[j]) / 2 - 1e-6; return !nodes.some((p, k) => k !== i && k !== j && apart(p, m) < r); });
  // The geodesic cage inside the shell: a twenty-sided die, with every edge halved when there is room for it.
  function cage(fine) {
    const g = 1.618034, die = [[0, 1, g], [0, 1, -g], [0, -1, g], [0, -1, -g], [1, g, 0], [1, -g, 0], [-1, g, 0], [-1, -g, 0], [g, 0, 1], [g, 0, -1], [-g, 0, 1], [-g, 0, -1]].map(unit), edges = pairs(die, 1.1);
    if (!fine) return [die, edges];
    const all = [...die, ...edges.map(([i, j]) => unit(between(die[i], die[j])))];
    return [all, pairs(all, .65)];
  }

  /* rich: 0 for the smallest orb (in a robot's sheet) to 1 for the full voice mode. The small one has fewer and
     bolder parts: at that size fine ones would only blur into a grey fog. */
  function shapes(rich) {
    const rand = dice(7), many = (a, b) => Math.round(a + (b - a) * rich), T = Math.PI * 2;
    const points = [], links = [], rings = [], sparks = [];
    const nodes = ball(many(54, 210), .55, rand), [inner, bars] = cage(rich > .4);
    for (const d of ball(many(400, 4800), .12, rand)) points.push(...d, 1, (1.5 - .3 * rich) * (.8 + rand() * .6), 0, rand(), rand());
    for (const d of nodes) { const big = rand(); points.push(...d, 1, 5 + (big > .86 ? 3 + 3 * rich : big * 2), 1, rand(), rand()); }
    for (const [i, j] of web(nodes)) links.push(...nodes[i], 1, ...nodes[j], 1, .14 + .96 * rand() ** 2, rand());
    if (rich > .2) {
      for (const d of inner) points.push(...d, .5, 4, 1, .2, rand());
      for (const [i, j] of bars) links.push(...inner[i], .5, ...inner[j], .5, .55, 2);
    }
    const circle = (ring, from, to, n, weight, soft = 0) => { for (let i = 0; i < n; i++) rings.push(from + (to - from) * i / n, from + (to - from) * (i + 1) / n, 0, 0, ring, 0, weight * (soft ? Math.min(1, (i + .5) / soft, (n - i - .5) / soft) : 1), 0); };
    const ticks = (ring, n, look) => { for (let i = 0; i < n; i++) { const [long, weight] = look(i); if (weight) rings.push(i / n * T, i / n * T, 0, long, ring, 1, weight, rand()); } };
    const bead = (ring, a, weight) => rings.push(a, a, 0, 0, ring, 2, weight, 0);
    circle(0, 0, T, many(72, 160), .8);
    ticks(0, many(36, 120), i => i % 10 === 0 ? [.075, 1] : i % 5 === 0 ? [.05, .8] : [.028, .5]);
    for (let i = 0; i < 3; i++) { const a = i * T / 3 + .12, b = (i + 1) * T / 3 - .12; circle(1, a, b, many(24, 52), .85); bead(1, a, 1); bead(1, b, 1); }
    ticks(1, many(24, 90), i => i % 3 === 0 ? [-.05, .7] : [-.025, rich > .5 ? .4 : 0]);
    if (rich > .3) {
      circle(2, 0, T, many(72, 160), .45); ticks(2, many(12, 60), i => i % 5 === 0 ? [.06, .9] : [.03, .5]);
      for (let i = 0; i < 3; i++) bead(2, i * 2.4 + .3, 1.3);
      ticks(3, 36, i => i % 9 === 0 ? [.05, 1] : [.02, .6]);
    }
    for (let i = 0; i < 2; i++) circle(3, i * Math.PI + .4, (i + 1) * Math.PI - .4, many(16, 36), 1, many(4, 9));
    const flock = many(12, 34), pieces = many(12, 26);
    for (let i = 0; i < flock; i++) {
      const seed = [rand(), rand(), rand(), i / flock]; sparks.push(...seed, 0, 0);
      for (let k = 0; k < pieces; k++) sparks.push(...seed, k / pieces, (k + 1) / pieces);
    }
    return { points, links, rings, sparks };
  }

  /* ---------- small helpers ---------- */
  const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
  // '#2ee6ff' as three numbers from 0 to 1, or null if it is no colour.
  function rgb(hex) {
    const m = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(String(hex ?? '').trim()); if (!m) return null;
    const s = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
    return [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16) / 255);
  }
  // How far a colour is from grey, 0 to 1.
  const vivid = (r, g, b) => { const top = Math.max(r, g, b); return top > 0 ? (top - Math.min(r, g, b)) / top : 0; };
  // A spring that never overshoots: it is there after about 400 ms, and starts and stops softly, also when it is interrupted.
  function ease(s, to, dt) { const w = 12, d = s.x - to, k = (s.v + w * d) * dt, e = Math.exp(-w * dt); s.x = to + (d + k) * e; s.v = (s.v - w * k) * e; }

  // LOOK as rows of four numbers. A colour takes four rows: red, green, blue and how vivid it is.
  const ROW = {}, TABLE = [];
  for (const [name, by] of Object.entries(LOOK)) {
    ROW[name] = TABLE.length;
    if (typeof by[0] === 'number') TABLE.push(by); else { const c = by.map(rgb); for (let i = 0; i < 3; i++) TABLE.push(c.map(x => x[i])); TABLE.push(c.map(x => vivid(...x))); }
  }
  // The rows of each ring. The fourth is the little one around the core, which copies the first but faces you more.
  const RING = [
    { rad: ROW.radA, spin: ROW.spinA, x: ROW.tiltAx, y: ROW.tiltAy, calm: 1, pace: 1, rise: 1, colour: AT.MAIN },
    { rad: ROW.radB, spin: ROW.spinB, x: ROW.tiltBx, y: ROW.tiltBy, calm: 1, pace: 1, rise: .35, colour: AT.CREST },
    { rad: ROW.radC, spin: ROW.spinC, x: ROW.tiltCx, y: ROW.tiltCy, calm: 1, pace: 1, rise: .5, colour: AT.CREST2 },
    { rad: -1, spin: ROW.spinA, x: ROW.tiltAx, y: ROW.tiltAy, calm: .3, pace: -2.5, rise: .1, colour: AT.HOT },
  ];
  const IDLE = 0, LISTENING = 1, THINKING = 2, SPEAKING = 3;
  const SPARE = new WeakMap();      // canvases that were given back, with what is needed to use them again

  function mount(canvas, opts) {
    try { return create(canvas, !!opts?.reduce); } catch (e) { console.warn('The orb can\u2019t be shown here: ' + e.message); return null; }
  }

  function create(canvas, reduce) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: reduce });
    if (!gl) throw new Error('this browser has no WebGL 2');
    let parts = [], rich = -1, css = 0, dpr = 1, on = true, raf = 0, last = 0, lost = gl.isContextLost(), gone = false, frames = 0, ms = 0, gap = 1000 / 60;

    /* ---------- WebGL ---------- */
    function setup() {
      const kinds = [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER];
      const made = Object.entries(SHADERS).map(([name, code]) => {
        const program = gl.createProgram(), stages = code.map((text, i) => { const s = gl.createShader(kinds[i]); gl.shaderSource(s, HEAD + (i ? PAINT : '') + text); gl.compileShader(s); gl.attachShader(program, s); return s; });
        gl.linkProgram(program); return { name, program, stages };
      });
      // Asked only now, so that the browser can compile all of them side by side.
      parts = made.map(({ name, program, stages }) => {
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(name + ' ' + (stages.map(s => gl.getShaderInfoLog(s)).join(' ').trim() || gl.getProgramInfoLog(program)));
        stages.forEach(s => gl.deleteShader(s));
        return { name, program, told: gl.getUniformLocation(program, 'U'), heard: gl.getUniformLocation(program, 'heard'), strips: name !== 'glow' && name !== 'points', array: gl.createVertexArray(), buffers: [], n: 0 };
      });
      rich = -1; fill('glow', [-1, -1, 3, -1, -1, 3]);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 0);
    }
    // Points and the big triangle are drawn as they are. Everything else is a ribbon with four corners, drawn once for each item.
    function fill(name, data) {
      const part = parts.find(p => p.name === name), stride = HOLDS[name].reduce((n, [, k]) => n + k, 0);
      part.buffers.forEach(b => gl.deleteBuffer(b)); part.buffers = []; part.n = data.length / stride;
      gl.bindVertexArray(part.array);
      const load = list => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list), gl.STATIC_DRAW); part.buffers.push(b); };
      const point = (label, n, stride, at, each) => { const l = gl.getAttribLocation(part.program, label); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, stride * 4, at * 4); gl.vertexAttribDivisor(l, each); };
      if (part.strips) { load([0, -1, 1, -1, 0, 1, 1, 1]); point('corner', 2, 2, 0, 0); }
      load(data); let at = 0;
      for (const [label, n] of HOLDS[name]) { point(label, n, stride, at, part.strips ? 1 : 0); at += n; }
      gl.bindVertexArray(null);
    }
    function fit() {
      const want = Math.round(clamp((css - 80) / 220) * 4) / 4; if (want === rich) return;
      rich = want; for (const [name, data] of Object.entries(shapes(rich))) fill(name, data);
    }

    /* ---------- mood, sound and colour ---------- */
    const U = new Float32Array(slots * 4), P = new Float32Array(TABLE.length), heard = new Float32Array(HEARD);
    let now = IDLE, tint = null, sound = 0, S;
    const spring = x => ({ x, v: 0 });
    // Everything that moves. It is changed in place, so a frame leaves no rubbish behind.
    function reset() {
      S = {
        mood: MOODS.map((_, i) => spring(i === now ? 1 : 0)), lean: spring(tint ? 1 : 0), paint: (tint || [1, 1, 1]).map(spring),
        time: 0, flow: 0, wind: 0, spiral: 0, turn: .6, inner: 0, breath: 0, spin: [0, 1, 2, 0], sway: [0, 2.1, 4.2, 1],
        level: 0, ear: 0, most: 0, dip: 0, peak: 0, rising: false, since: 0, beat: 0, tape: 0, wave: Array.from({ length: WAVES }, () => ({ at: 0, force: 0, way: 1, hue: 0 })),
      };
      heard.fill(0);
    }
    function send(force, way) {
      let w = S.wave[0]; for (let i = 1; i < WAVES; i++) if (S.wave[i].force < w.force) w = S.wave[i];      // a free one, or else the faintest
      w.at = way > 0 ? .16 : 1.26; w.force = force; w.way = way; w.hue = S.beat++ % 2; S.since = 0;
    }
    // A syllable is a rise after a dip, both measured against how loud it was lately, so a soft voice counts as much as a loud one. True once for each.
    function syllable(dt) {
      S.ear += (sound - S.ear) * (1 - Math.exp(-dt / .03)); S.most = Math.max(S.ear, S.most * Math.exp(-dt / 1.5));
      const enough = S.most * .12 + .022;
      if (S.rising) { S.peak = Math.max(S.peak, S.ear); if (S.ear < S.peak - enough) { S.rising = false; S.dip = S.ear; } return false; }
      S.dip = Math.min(S.dip, S.ear); if (S.ear < S.dip + enough || S.since < .1) return false;
      S.rising = true; S.peak = S.ear; return true;
    }
    function step(dt) {
      for (let i = 0; i < 4; i++) ease(S.mood[i], i === now ? 1 : 0, dt);
      ease(S.lean, tint ? 1 : 0, dt); if (tint) for (let i = 0; i < 3; i++) ease(S.paint[i], tint[i], dt);
      const a = S.mood[0].x, b = S.mood[1].x, c = S.mood[2].x, d = S.mood[3].x;
      for (let r = 0; r < TABLE.length; r++) { const t = TABLE[r]; P[r] = t[0] * a + t[1] * b + t[2] * c + t[3] * d; }
      // Up at once and down slowly, the way an eye wants to see sound.
      S.level += (sound - S.level) * (1 - Math.exp(-dt / (sound > S.level ? .028 : .17))); S.since += dt;
      for (S.tape += dt * 42; S.tape >= 1; S.tape--) heard.copyWithin(1, 0);
      heard[0] = S.level;
      // Each syllable sends a wave: out of the core when Jarvis speaks, into it when he listens. Without sound a faint one now and then shows that he is awake.
      const way = d > .5 ? 1 : b > .5 ? -1 : 0, hit = syllable(dt), noisy = S.level > .12;
      if (way && hit) send(clamp(.3 + sound * .9), way);
      else if (way && S.since > (noisy ? .45 : way > 0 ? 1.1 : 1.4)) send(noisy ? .3 + S.level * .5 : .3, way);
      for (let i = 0; i < WAVES; i++) { const w = S.wave[i]; if (!w.force) continue; w.at += w.way * dt * (2.7 - w.at); if (w.at > 1.95 || w.at < .1) w.force = 0; }
      // Shaders count in coarse numbers: a clock that ran for days would make everything stutter. So it starts again every four hours, and the angles after whole turns.
      S.time = (S.time + dt) % 14361.6; S.flow = (S.flow + dt * P[ROW.flow]) % (Math.PI * 20); S.wind = (S.wind + dt * P[ROW.wind]) % 8; S.spiral = (S.spiral + dt * P[ROW.spiral]) % (Math.PI * 2);
      S.turn += dt * P[ROW.turn]; S.inner -= dt * (P[ROW.turn] * 1.7 + .05); S.breath += dt * 1.35;
      for (let i = 0; i < RINGS; i++) { S.spin[i] += dt * P[RING[i].spin] * RING[i].pace; S.sway[i] += dt * P[ROW.tumble] * (1 + i * .23); }
      tell();
    }

    /* ---------- telling the shaders ---------- */
    function put(at, x, y, z, w) { U[at] = x; U[at + 1] = y; U[at + 2] = z; U[at + 3] = w; }
    function turned(at, yaw, tip) { const a = Math.cos(yaw), b = Math.sin(yaw), c = Math.cos(tip), d = Math.sin(tip); put(at, a, b * d, -b * c, 0); put(at + 4, 0, c, d, 0); put(at + 8, b, -a * d, a * c, 0); }
    // lean: how much of the robot's own colour goes in. light: that colour made lighter (above 0) or darker.
    // Mixing makes a colour grey, so what it lost in strength is given back.
    function colour(at, row, lean, light) {
      lean *= clamp(S.lean.x); let top = 0, low = 1, strong = P[row + 3];
      for (let i = 0; i < 3; i++) { const t = S.paint[i].x, c = P[row + i], to = light < 0 ? t * (1 + light) : t + (1 - t) * light, x = clamp(c + (to - c) * lean); U[at + i] = x; if (x > top) top = x; if (x < low) low = x; }
      if (lean) strong += (vivid(S.paint[0].x, S.paint[1].x, S.paint[2].x) * (1 - Math.max(0, light)) - strong) * lean;
      const more = top > low ? clamp(strong * top / (top - low), 1, 2.6) : 1;
      for (let i = 0; i < 3; i++) U[at + i] = Math.max(0, top - (top - U[at + i]) * more);
    }
    // A ring is two directions across it. They come from the way it faces by the shortest turn, so it never flips while it sways.
    function ring(i) {
      const R = RING[i], at = AT.RING + i * 12, far = P[ROW.sway], x = (P[R.x] + far * Math.cos(S.sway[i])) * R.calm, y = (P[R.y] + far * Math.sin(S.sway[i])) * R.calm;
      const n = Math.sqrt(x * x + y * y + 1), a = x / n, b = y / n, k = n / (n + 1), X = 1 - a * a * k, M = -a * b * k, Y = 1 - b * b * k, c = Math.cos(S.spin[i]), s = Math.sin(S.spin[i]);
      put(at, X * c + M * s, M * c + Y * s, -a * c - b * s, R.rad < 0 ? .27 * (1 + S.level * .25) : P[R.rad]);
      put(at + 4, M * c - X * s, Y * c - M * s, a * s - b * c, P[ROW.ticks] * R.rise);
      put(at + 8, U[R.colour], U[R.colour + 1], U[R.colour + 2], P[ROW.rings] * (1 + S.level * .4));
    }
    function tell() {
      const w = canvas.width || 1, h = canvas.height || 1, short = Math.min(w, h), breath = Math.sin(S.breath), v = S.level, tiny = 1 - clamp((css - 80) / 220);
      put(AT.FIT, short / w, short / h, short / 2, .5 + .06 * tiny);
      put(AT.TIME, S.flow, S.wind, S.spiral, S.time);
      put(AT.SHAPE, P[ROW.size] * (1 + breath * P[ROW.breath] + v * .05), P[ROW.hills], P[ROW.open], P[ROW.twist]);
      put(AT.MOOD, S.mood[0].x, S.mood[1].x, S.mood[2].x, S.mood[3].x);
      put(AT.LIGHT, P[ROW.points], P[ROW.links] * (1 - tiny * .25), P[ROW.push], v);
      put(AT.CORE, P[ROW.core] * (1 + breath * .05 + v * .55) * (1 + tiny * .5), 1 + v * .9, P[ROW.glow] * (1 + breath * .1 + v * .5), dpr * Math.min(1, css / 80));
      put(AT.MORE, P[ROW.sparks], 17 + Math.round(44 * Math.max(0, rich)), P[ROW.signal], 0);
      turned(AT.TURN, S.turn, .42 + .1 * Math.sin(S.turn * .7)); turned(AT.INNER, S.inner, -.5);
      // One of the two bright colours goes with the robot and the other hardly moves: halfway, a colour and its opposite would meet in grey.
      colour(AT.DEEP, ROW.deep, .7, -.45); colour(AT.MAIN, ROW.main, .85, 0); colour(AT.CREST, ROW.crest, .25, .1); colour(AT.CREST2, ROW.crest2, .85, .1); colour(AT.COOL, ROW.cool, .7, -.35); colour(AT.HOT, ROW.hot, .5, .7);
      // A wave comes up and fades out softly at both ends of its way.
      for (let i = 0; i < WAVES; i++) { const x = S.wave[i]; put(AT.WAVE + i * 4, x.at, x.force * (x.way > 0 ? clamp((x.at - .14) * 9) * clamp((1.95 - x.at) * 1.5) : clamp((1.27 - x.at) * 12) * clamp(x.at * 3)), x.way, x.hue); }
      for (let i = 0; i < RINGS; i++) ring(i);
    }

    /* ---------- drawing ---------- */
    function draw() {
      if (lost || !css) return;
      gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT);
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i]; gl.useProgram(part.program); gl.uniform4fv(part.told, U); if (part.heard) gl.uniform1fv(part.heard, heard);
        gl.bindVertexArray(part.array);
        if (part.strips) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, part.n); else gl.drawArrays(part.name === 'points' ? gl.POINTS : gl.TRIANGLES, 0, part.n);
      }
      frames++;
    }
    function frame(t) {
      raf = requestAnimationFrame(frame);
      const from = performance.now(), dt = last ? t - last : 1000 / 60; last = t;
      step(clamp(dt / 1000, 0, .05)); draw();                    // after a pause it goes on where it was
      ms += (performance.now() - from - ms) * .1; gap += (Math.min(dt, 250) - gap) * .1;
      pace(dt);
    }
    /* Slow frames: draw fewer pixels. When that doesn't make them faster the pixels were not the reason (a phone that saves
       its battery draws 30 frames a second whatever it has to do), so then the sharp picture comes back and stays. */
    const took = new Float32Array(24);
    let sharp = 1, count = 0, before = 0, cut = 1, calm = 0, tries = 2, settled = false;
    const warm = () => { count = -20; before = calm = 0; };      // the first frames say nothing: the browser is still busy starting
    function pace(dt) {
      if (settled || ++count <= 0) return;
      took[count - 1] = dt; if (count < took.length) return;
      took.sort(); let mean = count = 0; for (let i = 0; i < 20; i++) mean += took[i] / 20;      // without the four longest: a hiccup says nothing about the drawing
      if (before && mean > before * .92) { sharp /= cut; settled = true; resize(); }
      else if (mean > 21 && dpr > 1) { before = mean; cut = mean > 60 ? .5 : .8; sharp *= cut; calm = 0; count = -6; resize(); }
      else { before = 0; if (sharp < 1 && tries && ++calm > 25) { tries--; calm = 0; sharp = Math.min(1, sharp / .8); count = -6; resize(); } }      // perhaps it was only busy for a moment, so ten seconds later it tries again
    }
    function wake() {
      const go = on && !reduce && !lost && !gone && css > 0;
      if (go && !raf) { last = 0; warm(); raf = requestAnimationFrame(frame); }
      if (!go && raf) { cancelAnimationFrame(raf); raf = 0; }
    }
    function resize() {
      if (gone) return;
      const w = canvas.clientWidth, h = canvas.clientHeight; css = Math.min(w, h);
      if (css && !lost) {
        const top = Math.min(root.devicePixelRatio || 1, 2); dpr = Math.max(Math.min(1, top), top * sharp);
        const W = Math.round(w * dpr), H = Math.round(h * dpr);
        if (canvas.width !== W || canvas.height !== H) {
          canvas.width = W; canvas.height = H;
          if (canvas.clientWidth !== w || canvas.clientHeight !== h) { canvas.style.width = w + 'px'; canvas.style.height = h + 'px'; }      // without a size in the CSS it would grow each time
        }
        fit(); if (reduce) still(); else tell();
        draw();
      }
      wake();
    }

    /* ---------- reduced motion ----------
       No loop. Each mood has one picture: the same orb, moved on by itself to a good moment. It is drawn again only when something changes. */
    const MOMENT = [70, 62, 96, 64];
    let asked = 0, drawn = 0, loud = 0;
    function still() {
      const real = sound; reset();
      for (let i = 0; i < MOMENT[now]; i++) { sound = now === SPEAKING ? .9 * Math.sin(i * .21) ** 2 : now === LISTENING ? (.3 + .7 * loud) * Math.sin(i * .21) ** 2 : 0; step(1 / 60); }
      sound = real; drawn = performance.now();
    }
    function change(wait = 0) {
      if (!reduce || gone) return;
      clearTimeout(asked); asked = setTimeout(() => { asked = 0; if (on && css && !lost) { still(); draw(); } }, wait);
    }
    // Hearing you is worth showing, so the ticks still go up and down with your voice, in a few steps and a few times a second.
    function hear() {
      const to = Math.round(sound * 3) / 3; if (!reduce || now !== LISTENING || to === loud) return;
      loud = to; change(Math.max(0, drawn + 250 - performance.now()));
    }

    /* ---------- from here on it lives ---------- */
    // This canvas had an orb before. It can be used again as soon as the browser has noticed that it was given back, which can take a moment.
    function revive(tries) { if (gone || !tries || !gl.isContextLost()) return; (SPARE.get(canvas) || gl.getExtension('WEBGL_lose_context'))?.restoreContext(); setTimeout(revive, 300, tries - 1); }
    const onLost = e => { e.preventDefault(); lost = true; wake(); };
    const onBack = () => { lost = false; try { setup(); resize(); } catch (e) { lost = true; wake(); console.warn('The orb didn\u2019t come back: ' + e.message); } };
    canvas.addEventListener('webglcontextlost', onLost); canvas.addEventListener('webglcontextrestored', onBack);
    reset(); step(0);
    if (!lost) setup(); else setTimeout(revive, 0, 5);
    const watch = new ResizeObserver(resize); watch.observe(canvas);
    resize();
    return {
      mood(name) { const to = Math.max(0, MOODS.indexOf(name)); if (to === now) return; now = to; if (to === IDLE || to === THINKING) sound = loud = 0; change(); },
      level(x) { sound = clamp(+x || 0); hear(); },
      tint(c) { const to = rgb(c); if (String(to) === String(tint)) return; if (to && S.lean.x < .01) for (let i = 0; i < 3; i++) { S.paint[i].x = to[i]; S.paint[i].v = 0; } tint = to; change(); },
      run(go) { if (!!go === on) return; on = !!go; if (on && !settled) sharp = Math.min(1, sharp / .8); if (on) resize(); else wake(); },
      resize,
      stats() {
        const n = name => parts.find(p => p.name === name)?.n || 0, strips = n('links') + n('rings') + n('sparks');
        return { fps: raf ? Math.round(1000 / gap) : 0, dpr: Math.round(dpr * 100) / 100, calls: parts.length, triangles: strips * 2 + 1, lines: strips, points: n('points'), frames, ms: Math.round(ms * 1000) / 1000 };
      },
      dispose() {
        if (gone) return;
        gone = true; wake(); clearTimeout(asked); watch.disconnect();
        canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onBack);
        // A phone allows only a few WebGL canvases at a time and drops the oldest, so this one is given back at once. The same canvas can still be used again.
        const back = gl.getExtension('WEBGL_lose_context'); if (!back || lost) return;
        SPARE.set(canvas, back); canvas.addEventListener('webglcontextlost', e => e.preventDefault(), { once: true }); back.loseContext();
      },
    };
  }

  const Orb = { MOODS, mount };
  if (typeof module === 'object' && module.exports) module.exports = Orb; else root.Orb = Orb;
})(globalThis);
