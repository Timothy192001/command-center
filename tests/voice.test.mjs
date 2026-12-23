// Tests Jarvis's ears and voice: voice.js. Run with: node --test tests/voice.test.mjs
// No browser and no waiting: speech, microphone, storage and the clock are stand-ins, and each can be told to misbehave
// the way real devices do. The clock only moves when a test says so.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const Voice = createRequire(import.meta.url)('../voice.js');
const { ok, equal, deepEqual, match, doesNotMatch } = assert;
const settled = () => new Promise(r => setImmediate(r));

/* ---------- stand-ins ---------- */
const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  android: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  electron: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) command-center/3.0.0 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36',
};
const voice = (name, lang = 'en-GB', more) => ({ name, lang, voiceURI: name, localService: true, default: false, ...more });
const apple = (name, lang = 'en-GB', kind = 'voice.compact') => voice(name, lang, { voiceURI: `com.apple.${kind}.${lang}.${name.replace(/ .*/, '')}` });
const online = (name, lang) => voice(name, lang, { localService: false });
const JOKERS = ['Eddy', 'Flo', 'Grandma', 'Grandpa', 'Reed', 'Rocko', 'Sandy', 'Shelley'];
const eloquence = (lang, place) => JOKERS.map(n => voice(`${n} (English (${place}))`, lang, { voiceURI: `com.apple.eloquence.${lang}.${n}` }));
const VOICES = {
  iphone: [apple('Thomas', 'fr-FR'), apple('Anna', 'de-DE'), ...eloquence('en-US', 'US'), ...eloquence('en-GB', 'UK'), apple('Samantha', 'en-US'), apple('Fred', 'en-US', 'speech.synthesis.voice'),
    voice('Aaron', 'en-US', { voiceURI: 'com.apple.ttsbundle.siri_Aaron_en-US_compact' }), voice('Martha', 'en-GB', { voiceURI: 'com.apple.ttsbundle.siri_Martha_en-GB_compact' }), voice('Arthur', 'en-GB', { voiceURI: 'com.apple.ttsbundle.siri_Arthur_en-GB_compact' }),
    apple('Karen', 'en-AU'), apple('Rishi', 'en-IN'), apple('Moira', 'en-IE'), apple('Daniel')],
  mac: [...['Albert', 'Bad News', 'Bahh', 'Bells', 'Boing', 'Bubbles', 'Cellos', 'Jester', 'Organ', 'Superstar', 'Trinoids', 'Whisper', 'Wobble', 'Zarvox', 'Good News', 'Fred', 'Junior', 'Kathy', 'Ralph'].map(n => apple(n, 'en-US', 'speech.synthesis.voice')),
    ...eloquence('en-GB', 'UK'), apple('Kate'), apple('Serena'), apple('Stephanie'), apple('Alex', 'en-US'), apple('Daniel'), apple('Oliver (Enhanced)', 'en-GB', 'voice.enhanced'), apple('Fiona', 'en-GB-u-sd-gbsct')],
  edge: [voice('Microsoft David - English (United States)', 'en-US'), voice('Microsoft George - English (United Kingdom)'), voice('Microsoft Hazel - English (United Kingdom)'), voice('Microsoft Susan - English (United Kingdom)'),
    online('Microsoft Guy Online (Natural) - English (United States)', 'en-US'), online('Microsoft Libby Online (Natural) - English (United Kingdom)', 'en-GB'), online('Microsoft Maisie Online (Natural) - English (United Kingdom)', 'en-GB'),
    online('Microsoft Sonia Online (Natural) - English (United Kingdom)', 'en-GB'), online('Microsoft Thomas Online (Natural) - English (United Kingdom)', 'en-GB'), online('Microsoft Ryan Online (Natural) - English (United Kingdom)', 'en-GB'), online('Microsoft Denise Online (Natural) - French (France)', 'fr-FR')],
  chrome: [voice('Microsoft David - English (United States)', 'en-US', { default: true }), voice('Microsoft Mark - English (United States)', 'en-US'), voice('Microsoft Zira - English (United States)', 'en-US'), online('Google Deutsch', 'de-DE'),
    online('Google US English', 'en-US'), online('Google UK English Female', 'en-GB'), online('Google UK English Male', 'en-GB'), online('Google espa\u00f1ol', 'es-ES')],
  android: [voice('German Germany', 'de_DE'), voice('English Australia', 'en_AU'), voice('English United Kingdom', 'en_GB'), voice('English United Kingdom', 'en_GB'), voice('English United States', 'en_US', { default: true })],
};

function clock() {
  let now = 1000, id = 0; const due = new Map();
  return {
    now: () => now, setTimeout: (f, ms = 0, his) => { due.set(++id, { id, f, his, at: now + Math.max(0, ms) }); return id; }, clearTimeout: n => { due.delete(n); },
    waiting: () => [...due.values()].filter(t => t.his).length,      // his own timers, not those of the browser that is played here
    // Lets the time pass: everything that is due happens in order, with room in between for promises.
    async tick(ms) {
      const end = now + ms; await settled();
      for (;;) {
        let next = null; for (const t of due.values()) if (t.at <= end && (!next || t.at < next.at || (t.at === next.at && t.id < next.id))) next = t;
        if (!next) break;
        due.delete(next.id); now = Math.max(now, next.at); next.f(); await settled();
      }
      now = end;
    },
  };
}
const events = () => { const on = {}; return { addEventListener(t, f) { (on[t] ||= new Set()).add(f); }, removeEventListener(t, f) { on[t]?.delete(f); }, fire(t) { for (const f of [...on[t] || []]) f({ type: t }); }, wired: () => Object.values(on).reduce((n, s) => n + s.size, 0) }; };
const storage = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, m }; };

// A device with a browser. Everything a test wants to look at or break is on the object that comes back.
function device(kind = 'chrome', { home = false, voices = VOICES[kind] || VOICES.mac, late = 0, silentList = false, ears = 'works', tape = true, mic = 'yes', store = storage(), touch = kind === 'iphone' || kind === 'ipad' ? 5 : 0, activation = true, quirks = {} } = {}) {
  const c = clock(), box = { c, store, spoken: [], heard: [], quirks, mic: { open: 0, asked: 0, loud: () => 0, answer: mic, after: 20 }, session: [], ears, recognisers: [], tapes: [] };
  /* the voices */
  let now = null, queue = [], cutAt = -1e9;
  const began = c.now(), all = () => c.now() - began >= late ? voices : [], report = (u, type, more) => c.setTimeout(() => u['on' + type]?.({ type, ...more }), 1);
  const play = () => {
    if (now || !queue.length) return;
    const u = now = queue.shift(), q = box.quirks, dead = q.dead?.test(u.voice?.name || 'default'), long = q.long ?? Math.max(60, u.text.trim().length * 60 / (u.rate || 1));
    if (q.locked && !box.unlocked) { now = null; return report(u, 'error', { error: 'not-allowed' }); }
    if (q.refuses?.test(u.voice?.name || 'default')) { now = null; report(u, 'error', { error: 'synthesis-failed' }); return c.setTimeout(play, 2); }
    if (dead) return;
    c.setTimeout(() => {
      if (now !== u) return;
      u.began = true; if (!q.noStart) u.onstart?.({ type: 'start' });
      if (q.bounds) for (const m of u.text.matchAll(/\S+/g)) c.setTimeout(() => { if (now === u) u.onboundary?.({ type: 'boundary', charIndex: m.index }); }, long * m.index / u.text.length + 1);
      c.setTimeout(() => { if (now !== u || q.never) return; now = null; u.ended = true; if (!q.noEnd) u.onend?.({ type: 'end' }); play(); }, long);
    }, q.slow ?? 30);
  };
  const synth = Object.defineProperties(events(), Object.getOwnPropertyDescriptors({      // not Object.assign: that copies what speaking was at the start
    get speaking() { return !!now; }, get pending() { return queue.length > 0; }, paused: false, getVoices: all, resume() { this.paused = false; }, pause() { this.paused = true; },
    speak(u) {
      if (box.tapping) box.unlocked = true;
      if (box.quirks.drops && c.now() - cutAt < 60) return;      // what an iPhone does with what is said right after a cancel
      if (u.volume > 0) box.spoken.push(u); else (box.blanks ||= []).push(u);
      queue.push(u); play();
    },
    cancel() { const gone = [now, ...queue].filter(Boolean); now = null; queue = []; cutAt = c.now(); for (const u of gone) report(u, 'error', { error: 'canceled' }); },
  }));
  if (late && !silentList) c.setTimeout(() => synth.fire('voiceschanged'), late);
  /* the recogniser */
  class Recogniser {
    constructor() { box.recognisers.push(this); }
    start() {
      if (this.on) throw Object.assign(new Error('already started'), { name: 'InvalidStateError' });
      this.on = true; this.at = c.now(); const how = typeof box.ears === 'function' ? box.ears(box.recognisers.length) : box.ears;
      if (how === 'inert') return;
      if (how === 'throws') throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
      if (how === 'works' || how === 'late') c.setTimeout(() => { if (this.on) { this.onstart?.({}); this.onaudiostart?.({}); } }, how === 'late' ? 9000 : 40);
      else c.setTimeout(() => { if (!this.on) return; this.on = false; this.onerror?.({ error: how }); this.onend?.({}); }, 25);
    }
    stop() { this.stopped = true; if (!this.on) return; c.setTimeout(() => { if (!this.on) return; if (this.final) this.hears(this.final, true); this.on = false; this.onend?.({}); }, 50); }
    abort() { this.aborted = true; if (this.on) c.setTimeout(() => this.onend?.({}), 30); this.on = false; }
    // Tells the page what it heard. Several lines at once are several results.
    hears(lines, final = false, confidence = final ? .9 : 0, from = 0) { this.onresult?.({ resultIndex: from, results: [].concat(lines).map(l => Object.assign([{ transcript: l, confidence }], { isFinal: final })) }); }
    ends(error) { this.on = false; if (error) this.onerror?.({ error }); this.onend?.({}); }
  }
  Object.defineProperty(box, 'rec', { get: () => box.recognisers[box.recognisers.length - 1] });
  /* the microphone and what records it */
  class Tape {
    static isTypeSupported(t) { return kind === 'iphone' || kind === 'ipad' ? /mp4/.test(t) : /webm/.test(t); }
    constructor(stream, options = {}) { this.state = 'inactive'; this.mimeType = options.mimeType || ''; box.tapes.push(this); }
    start() { this.state = 'recording'; }
    stop() {
      if (this.state === 'inactive') throw new Error('not recording'); this.state = 'inactive'; if (box.quirks.tapeStuck) { this.ondataavailable?.({ data: new Blob(['sound'], { type: this.mimeType }) }); return; }
      c.setTimeout(() => { this.ondataavailable?.({ data: new Blob(box.quirks.emptyTape ? [] : ['sound'], { type: this.mimeType }) }); this.onstop?.({}); }, 10);
    }
  }
  class Sound {
    constructor() { this.state = 'suspended'; box.sounds = (box.sounds || 0) + 1; box.sound = this; }
    async resume() { if (box.quirks.asleep) return; this.state = 'running'; } async suspend() { this.state = 'suspended'; } async close() { this.state = 'closed'; }
    get currentTime() { return c.now() / 1e3; } createGain() { return { connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
    createOscillator() { const o = { frequency: {}, connect() {}, start() { (box.notes ||= []).push(o.frequency.value); }, stop() {} }; return o; }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createAnalyser() { return { fftSize: 2048, getFloatTimeDomainData(a) { const x = box.mic.loud(c.now()); for (let i = 0; i < a.length; i++) a[i] = i % 2 ? x : -x; } }; }
  }
  const navigator = {
    userAgent: UA[kind], maxTouchPoints: touch, onLine: true, ...(kind === 'iphone' && { standalone: home }), userActivation: { isActive: activation, hasBeenActive: activation },
    mediaDevices: { getUserMedia: async what => {
      box.mic.asked++; box.mic.what = what; await new Promise(r => c.setTimeout(r, box.mic.after));
      if (box.mic.answer !== 'yes') throw Object.assign(new Error('no'), { name: box.mic.answer });
      box.mic.open++; let on = true; const track = { stop() { if (on) { on = false; box.mic.open--; } } }; return { getTracks: () => [track] };
    } },
    ...(kind === 'iphone' && { audioSession: { is: 'auto', get type() { return this.is; }, set type(t) { this.is = t; box.session.push(t); } } }),
  };
  const document = Object.assign(events(), { visibilityState: 'visible' });
  box.env = Object.assign(events(), {
    setTimeout: (f, ms) => c.setTimeout(f, ms, true), clearTimeout: c.clearTimeout, performance: { now: c.now }, Date: { now: () => (box.day || 0) * 864e5 + c.now() }, navigator, document, localStorage: store, Blob, console: { warn: e => (box.warned ||= []).push(e) },
    matchMedia: q => ({ matches: /standalone/.test(q) && home }), speechSynthesis: synth, SpeechSynthesisUtterance: class { constructor(text) { Object.assign(this, { text, volume: 1, rate: 1, pitch: 1, voice: null, lang: '' }); } },
    ...(ears && { webkitSpeechRecognition: Recogniser }), ...(tape && { MediaRecorder: Tape, AudioContext: Sound }),
  });
  box.show = on => { document.visibilityState = on ? 'visible' : 'hidden'; document.fire('visibilitychange'); };
  box.tap = f => { box.tapping = true; try { return f(); } finally { box.tapping = false; } };
  // Jarvis on this device, and everything he reports.
  box.jarvis = options => {
    const log = []; let v;
    v = Voice.create({ env: box.env, on: e => { log.push(e); options?.watch?.(e, v); }, ...options });
    return Object.assign(v, { log, states: () => log.filter(e => e.type === 'state').map(e => e.state), of: type => log.filter(e => e.type === type), problems: () => log.filter(e => e.type === 'problem').map(e => e.kind) });
  };
  box.said = () => box.spoken.filter(u => u.began).map(u => u.text);
  return box;
}
// What came of a promise, without waiting for it.
const outcome = p => { const o = { done: false }; p.then(v => { o.done = true; o.value = v; }, e => { o.done = true; o.error = e; }); return o; };
const talk = (from, to, level = .12) => t => t >= from && t < to ? level : .002;
const tape = async blob => 'what needs my review';

/* ---------- the pure parts ---------- */
describe('which voice he takes', () => {
  const best = list => Voice.rank(list)[0], names = list => Voice.rank(list).map(v => v.name);
  test('iPhone: Daniel, and never a joke voice before a real one', () => {
    equal(best(VOICES.iphone).name, 'Daniel');
    const order = names(VOICES.iphone), firstJoke = order.findIndex(n => JOKERS.some(j => n.startsWith(j)));
    deepEqual(order.slice(0, 3), ['Daniel', 'Arthur', 'Martha']);
    for (const real of ['Samantha', 'Aaron', 'Karen', 'Rishi', 'Moira']) ok(order.indexOf(real) < firstJoke, real);
    ok(!order.includes('Thomas') && !order.includes('Anna'), 'only English');
  });
  test('a downloaded better voice goes first', () => {
    const more = [...VOICES.iphone, apple('Daniel (Enhanced)', 'en-GB', 'voice.enhanced')];
    equal(best(more).name, 'Daniel (Enhanced)');
    equal(best([...more, apple('Jamie (Premium)', 'en-GB', 'voice.premium')]).name, 'Jamie (Premium)');
    equal(best([...VOICES.iphone, apple('Serena (Premium)', 'en-GB', 'voice.premium')]).name, 'Daniel', 'but it has to be a man');
  });
  test('Mac, Edge, Chrome and Android', () => {
    equal(best(VOICES.mac).name, 'Oliver (Enhanced)');
    match(best(VOICES.edge).name, /Ryan Online/);
    deepEqual(names(VOICES.edge).slice(0, 3).map(n => n.split(' ')[1]), ['Ryan', 'Thomas', 'George']);
    equal(best(VOICES.chrome).name, 'Google UK English Male');
    equal(names(VOICES.chrome)[1], 'Google UK English Female', 'British before male');
    const android = Voice.rank(VOICES.android);
    deepEqual([android[0].name, android[0].lang, android[0].british, android[0].male], ['English United Kingdom', 'en-GB', true, false]);
    equal(android.length, 3, 'the same voice is in the list only once');
    equal(best([...VOICES.chrome, voice('Daniel')]).name, 'Daniel', 'one on the device itself before one from the internet');
  });
  test('says what each voice is', () => {
    const list = Voice.rank(VOICES.iphone), daniel = list[0], samantha = list.find(v => v.name === 'Samantha');
    deepEqual(daniel, { uri: 'com.apple.voice.compact.en-GB.Daniel', name: 'Daniel', lang: 'en-GB', british: true, male: true, best: true, local: true });
    deepEqual([samantha.british, samantha.male, samantha.best], [false, false, false]);
    equal(list.filter(v => v.best).length, 1);
    for (const v of Voice.rank([...VOICES.mac, ...VOICES.edge, ...VOICES.chrome])) if (/Kate|Serena|Martha|Stephanie|Female|Hazel|Susan|Sonia|Libby|Maisie|Fiona/.test(v.name)) ok(!v.male, v.name);
  });
  test('makes do with what there is', () => {
    match(best(VOICES.chrome.slice(0, 3)).name, /David/);
    equal(best([voice('Zarvox', 'en-US'), voice('Eddy (English (UK))')]).name, 'Eddy (English (UK))');
    equal(best([voice('Anna', 'de-DE')]).name, 'Anna');
    deepEqual(Voice.rank([]), []); deepEqual(Voice.rank(null), []); deepEqual(Voice.rank([{}]), []);
  });
});

describe('sentences', () => {
  const same = (text, list) => deepEqual(Voice.sentences(text), list);
  test('ends where a sentence ends', () => {
    same('Good evening. Two things need you! Shall I begin?', ['Good evening.', 'Two things need you!', 'Shall I begin?']);
    same('He said "Stop." Then he left.', ['He said "Stop."', 'Then he left.']);
    same('First line\nSecond line\n\n  Third', ['First line', 'Second line', 'Third']);
    same('What?! Really... Yes', ['What?!', 'Really...', 'Yes']);
    same('', []); same(null, []); same(' ... \u2014 !! ', []);
  });
  test('and not in the middle of a number, a version, a title, a name or a file', () => {
    for (const one of ['It is 3.5 degrees.', 'Dr. Smith and Mrs. Jones agree.', 'Use tools, e.g. a hammer, i.e. Something heavy.', 'V08.1 is ready.', 'Open V08.1. of the file.', 'J. R. R. Tolkien wrote it.', 'The U.S. Army has it.', 'See No. 5 and fig. 3 there.',
      'Open index.html or board.js now.', 'It costs $1,250.99 today.', 'Wait... what about this?', 'It took approx. 20 minutes vs. 30.', 'On Jan. 5 it starts.', '1. Fix the login']) same(one, [one]);
    same('It is out in V08.1. The rest follows at 5 p.m. The end.', ['It is out in V08.1.', 'The rest follows at 5 p.m.', 'The end.']);
    same('It was 2024. Then came more.', ['It was 2024.', 'Then came more.']);
  });
  test('a long one is cut at a comma, nothing gets lost, and no part is longer than 180', () => {
    const long = 'The first project is waiting for your review, the second one has been running since this morning without any trouble at all, and the third one is blocked because nobody has sent the photographs of the house that we need, which is a pity.';
    const parts = Voice.sentences(long);
    equal(parts.join(' '), long); ok(parts.length === 2 && parts[0].endsWith(','), parts.join(' | '));
    for (const text of [long.replace(/,/g, ''), 'word '.repeat(200).trim(), long + ' ' + long.replace(/\./, '; ') + long]) for (const p of Voice.sentences(text)) ok(p.length <= 180, p.length);
    equal(Voice.sentences('word '.repeat(200)).join(' '), 'word '.repeat(200).trim());
    equal(Voice.sentences('x'.repeat(500)).join(''), 'x'.repeat(500));
    ok(Voice.sentences('We have 1,500 bricks ' + 'and 2,300 tiles '.repeat(15)).every(p => !/\d,$/.test(p)));
  });
  test('the same sentences come out of a text that arrives in pieces', () => {
    const text = 'Good evening, Dr. Smith. V08.1 is out! 3.5 hours are left, e.g. for lunch. Are you there?\n- One\n- Two. The end.';
    for (let n = 1; n < 12; n++) {
      const s = Voice.splitter(), got = [];
      for (let i = 0; i < text.length; i += n) got.push(...s.push(text.slice(i, i + n)));
      deepEqual([...got, ...s.end()], Voice.sentences(text), 'pieces of ' + n);
    }
    const s = Voice.splitter();
    deepEqual(s.push('Yes. '), [], 'what follows decides'); deepEqual(s.push('N'), ['Yes.']); deepEqual(s.push('o.\n'), ['No.']); deepEqual(s.end(), []);
  });
  test('one that never ends is begun with anyway', () => {
    const s = Voice.splitter(), text = 'and then this happened, '.repeat(30); let got = [];
    for (const w of text.split(/(?<= )/)) got.push(...s.push(w));
    ok(got.length >= 3); got = [...got, ...s.end()];
    equal(got.join(' '), text.trim()); ok(got.every(p => p.length <= 180));
  });
  test('what only looks good on a screen is not said', () => {
    const p = Voice.plain;
    equal(p('**Two** things: _this_ and `that`.'), 'Two things: this and that.');
    equal(p('See [the board](https://example.com/a_b?c=d) or https://www.example.com/x/y.'), 'See the board or example.com.');
    equal(p('# Today\n- one\n* two\n> three\n1. four\n---\n'), 'Today\none\ntwo\nthree\n1. four\n\n');
    equal(p('5 * 3 is 15, in some_file.txt, ~20 min'), '5 * 3 is 15, in some_file.txt, about 20 min');
    equal(p('Settings \u2192 Voices'), 'Settings, Voices');
    equal(p('Done \u{1f389}\u2705 \u{1f468}\u200d\u{1f4bb}').trim(), 'Done');
    equal(p(null), '');
  });
});

describe('his name', () => {
  test('is heard, and what comes after it is the question', () => {
    const { wakeWord } = Voice;
    for (const [said, rest] of [['Jarvis', ''], ['hey Jarvis', ''], ['Jarvis, what needs my review?', 'what needs my review?'], ['hey jarvis brief me', 'brief me'], ['okay so jarvis open the office', 'open the office'],
      ['Jervis what is running', 'what is running'], ['jar vis brief me', 'brief me'], ['hey Travis show me the board', 'show me the board'], ['Hey, Davis. Brief me', 'Brief me'], ['jarvis jarvis brief me', 'brief me'], ['JARVIS!', '']]) equal(wakeWord(said), rest, said);
  });
  test('ordinary talk does not call him', () => {
    for (const said of ['', null, 'what is the time', 'Travis is here', 'I saw Davis yesterday', 'the service is slow', 'Jarvis\u2019s desk is a mess', 'jarviston', 'my jervis bay trip']) equal(Voice.wakeWord(said), null, said);
  });
});

describe('the four states', () => {
  const STATES = ['idle', 'listening', 'thinking', 'speaking'], EVENTS = ['listen', 'captured', 'heard', 'think', 'thought', 'speak', 'spoken', 'stop'];
  const to = (s, type, busy) => Voice.reduce(s, { type, busy });
  test('the usual way through', () => {
    equal(to('idle', 'listen'), 'listening'); equal(to('listening', 'heard'), 'idle'); equal(to('idle', 'think'), 'thinking'); equal(to('thinking', 'speak'), 'speaking'); equal(to('speaking', 'spoken'), 'idle');
    equal(to('listening', 'captured'), 'thinking'); equal(to('thinking', 'heard'), 'idle'); equal(to('thinking', 'thought'), 'idle');
    equal(to('speaking', 'spoken', true), 'thinking'); equal(to('listening', 'heard', true), 'thinking');
    equal(to('speaking', 'listen'), 'listening'); equal(to('listening', 'speak'), 'speaking');
  });
  test('what doesn\u2019t apply changes nothing', () => {
    equal(to('speaking', 'think'), 'speaking'); equal(to('listening', 'think'), 'listening'); equal(to('speaking', 'heard'), 'speaking'); equal(to('idle', 'spoken'), 'idle'); equal(to('idle', 'captured'), 'idle');
    for (const s of STATES) { equal(Voice.reduce(s, 'nonsense'), s); equal(Voice.reduce(s), s); }
  });
  test('there is a way out of every state, and a time limit for it', () => {
    for (const s of STATES) {
      equal(Voice.reduce(s, 'stop'), 'idle');
      for (const e of EVENTS) for (const busy of [true, false]) ok(STATES.includes(to(s, e, busy)));
      if (s !== 'idle') ok(Voice.LIMITS[s] > 0 && Voice.LIMITS[s] <= 180e3, s);
    }
  });
});

describe('moving with the words', () => {
  test('goes up and down with the syllables, and rests at a comma', () => {
    const map = Voice.beats('Good evening, the reactor is stable.'), at = s => Voice.loudness(map, s);
    ok(map.long > 1.5 && map.long < 4, map.long);
    const all = []; for (let s = 0; s < map.long; s += .02) all.push(at(s));
    ok(all.every(x => x >= 0 && x <= 1)); ok(Math.max(...all) > .7); ok(all.filter(x => x < .1).length > 5, 'there are rests');
    ok(at(map.long * 3.3) > 0, 'a slow voice keeps moving'); equal(at(-1), 0); equal(Voice.loudness(Voice.beats('...'), 1), 0);
    ok(Voice.beats('Good evening', 2).long < Voice.beats('Good evening', 1).long);
  });
});

/* ---------- speaking ---------- */
describe('speaking', () => {
  test('says every sentence with the best voice, one after the other', async () => {
    const d = device('iphone'), v = d.jarvis(), o = outcome(v.say('Good evening. Two things need you.'));
    equal(v.state, 'speaking'); await d.c.tick(100); equal(d.spoken.length, 1); equal(o.done, false);
    await d.c.tick(6000);
    deepEqual(o, { done: true, value: true }); deepEqual(d.said(), ['Good evening.', 'Two things need you.']);
    ok(d.spoken.every(u => u.voice.name === 'Daniel' && u.lang === 'en-GB' && u.rate === 1.02 && u.pitch === .95), 'the voice, speed and pitch he has by default');
    equal(v.state, 'idle'); deepEqual(v.states(), ['speaking', 'idle']);
    const levels = v.of('level').map(e => e.level); ok(levels.every(x => x >= 0 && x <= 1)); ok(Math.max(...levels) > .5); equal(levels.at(-1), 0);
    v.dispose();
  });
  test('uses the voice, speed and pitch you chose', async () => {
    const d = device('chrome'), v = d.jarvis(); v.set({ uri: 'Microsoft Mark - English (United States)', rate: 1.3, pitch: 1.1 });
    v.say('One.'); await d.c.tick(3000); v.say('Two.', { pitch: .7 }); await d.c.tick(3000);
    deepEqual(d.spoken.map(u => [u.voice.name.split(' ')[1], u.rate, u.pitch]), [['Mark', 1.3, 1.1], ['Mark', 1.3, .7]]);
    v.set({ uri: 'gone', rate: 99, pitch: 'x' }); v.say('Three.'); await d.c.tick(3000);
    deepEqual([d.spoken[2].voice.name, d.spoken[2].rate, d.spoken[2].pitch], ['Google UK English Male', 2, .95]);
    v.dispose();
  });
  test('nothing to say is said at once', async () => {
    const d = device(), v = d.jarvis(); equal(await v.say(''), true); equal(await v.say(' \u{1f389} ... '), true); equal(await v.say(null), true); equal(d.spoken.length, 0); equal(v.state, 'idle'); v.dispose();
  });
  test('muted: no sound, and the answer comes at once', async () => {
    const d = device(), v = d.jarvis(); v.set({ mute: true });
    equal(await v.say('Hello.'), false); const s = v.stream(); s.push('One. Two. '); equal(await s.end(), false);
    equal(d.spoken.length, 0); deepEqual(v.states(), []);
    v.set({ mute: false }); const o = outcome(v.say('Hello again, my friend.')); await d.c.tick(300); equal(v.state, 'speaking');
    v.set({ mute: true }); await d.c.tick(1); deepEqual(o, { done: true, value: false }); equal(v.state, 'idle'); equal(d.env.speechSynthesis.speaking, false);
    v.dispose();
  });
  test('the voices may arrive late', async () => {
    const d = device('iphone', { late: 600, silentList: true }), v = d.jarvis(); deepEqual([v.can().speak, v.voices().length], [true, 0]);
    const o = outcome(v.say('Good evening.')); await d.c.tick(500); equal(d.spoken.length, 0); await d.c.tick(3000);
    equal(o.value, true); equal(d.spoken[0].voice.name, 'Daniel'); equal(v.of('voices').length, 1); equal(v.can().voice, 'british');
    v.dispose();
  });
  test('and are asked for with the event as well', async () => {
    const d = device('chrome', { late: 100 }), v = d.jarvis(); await d.c.tick(120); equal(v.voices()[0].name, 'Google UK English Male'); ok(v.of('can').length === 1); v.dispose();
  });
  test('no voices at all: it says so, and never hangs', async () => {
    const d = device('chrome', { voices: [], quirks: { dead: /./ } }), v = d.jarvis(), o = outcome(v.say('Hello.'));
    await d.c.tick(5000); deepEqual(o, { done: true, value: false }); equal(v.state, 'idle');
    deepEqual(v.can(), { speak: false, voice: 'no', listen: 'yes', wake: true }); equal(await v.say('Hello?'), false);
    v.dispose();
    const none = device('chrome'); none.env.speechSynthesis = undefined; const deaf = none.jarvis(); equal(deaf.can().speak, false); equal(await deaf.say('Hello.'), false); deaf.unlock(); deaf.hush(); deaf.dispose();
  });
  test('a voice that stays silent makes way for one that works', async () => {
    const d = device('iphone', { quirks: { dead: /Daniel/ } }), v = d.jarvis(), o = outcome(v.say('Good evening. All is well.'));
    await d.c.tick(12e3); equal(o.value, true); deepEqual(d.said(), ['Good evening.', 'All is well.']); ok(d.spoken.filter(u => u.began).every(u => u.voice.name === 'Arthur'));
    equal(d.spoken.filter(u => u.voice.name === 'Daniel').length, 1, 'and is not tried again for every sentence');
    v.dispose();
    const e = device('edge', { quirks: { refuses: /Online/ } }), w = e.jarvis(), p = outcome(w.say('Good evening.')); await e.c.tick(4000); equal(p.value, true); match(e.said().join(), /Good evening/); match(e.spoken.at(-1).voice.name, /George/); w.dispose();
  });
  test('without internet he takes a voice that is on the device', async () => {
    const d = device('chrome'), v = d.jarvis(); d.env.navigator.onLine = false; v.say('Hello.'); await d.c.tick(2000); equal(d.spoken[0].voice.localService, true); v.dispose();
  });
  test('all voices silent: he gives up, quicker the next time', async () => {
    const d = device('mac', { quirks: { dead: /./ } }), v = d.jarvis(); let o = outcome(v.say('Hello.')); await d.c.tick(10e3); deepEqual(o, { done: true, value: false });
    o = outcome(v.say('Hello?')); await d.c.tick(3200); deepEqual(o, { done: true, value: false }); equal(v.state, 'idle');
    d.quirks.dead = null; o = outcome(v.say('Hello again.')); await d.c.tick(4000); equal(o.value, true, 'and it works again when the device does'); v.dispose();
  });
  test('the end of a sentence that is never announced', async () => {
    for (const quirks of [{ noEnd: true }, { never: true }, { noStart: true }, { noStart: true, noEnd: true }]) {
      const d = device('iphone', { quirks }), v = d.jarvis(), o = outcome(v.say('Good evening. All is well.'));
      await d.c.tick(30e3); deepEqual(o, { done: true, value: true }, JSON.stringify(quirks)); equal(v.state, 'idle'); equal(new Set(d.spoken.map(u => u.text)).size, 2); v.dispose();
    }
  });
  test('a slow voice that does report its words is not cut off', async () => {
    const d = device('mac', { quirks: { bounds: true, long: 24e3 } }), v = d.jarvis(), o = outcome(v.say('This is a long and slow sentence, spoken by a very tired voice indeed, one word at a time, today.'));
    await d.c.tick(20e3); equal(o.done, false); await d.c.tick(5000); equal(o.value, true); ok(d.spoken[0].ended); v.dispose();
  });
  test('the mouth follows the words when the browser reports them', async () => {
    const d = device('mac', { quirks: { bounds: true, long: 4000 } }), v = d.jarvis(); v.say('Good evening, all of the systems are standing by.'); await d.c.tick(4500);
    const l = v.of('level').map(e => e.level); ok(l.length > 60 && Math.max(...l) > .5 && l.filter(x => x < .1).length > 3); v.dispose();
  });
  test('the newest wins, also on a phone that loses what is said right after a cancel', async () => {
    const d = device('iphone', { quirks: { drops: true } }), v = d.jarvis(), a = outcome(v.say('This is a long story about nothing in particular.')); await d.c.tick(500);
    const b = outcome(v.say('Stop. Listen.')); await d.c.tick(1); deepEqual(a, { done: true, value: false }); await d.c.tick(5000);
    equal(b.value, true); deepEqual(d.said().slice(1), ['Stop.', 'Listen.']);
    v.say('One.'); await d.c.tick(200); v.hush(); equal(v.state, 'idle'); const c = outcome(v.say('Two.')); await d.c.tick(3000); equal(c.value, true); equal(d.said().at(-1), 'Two.');
    v.dispose();
  });
  test('an iPhone needs a tap, once', async () => {
    const d = device('iphone', { quirks: { locked: true } }), v = d.jarvis(); let o = outcome(v.say('Hello.')); await d.c.tick(500); deepEqual(o, { done: true, value: false }); deepEqual(v.problems(), [], 'the page has the text, so it is not a problem to report');
    d.tap(() => v.unlock()); await d.c.tick(300); equal(d.blanks.length, 1); equal(d.blanks[0].volume, 0); equal(v.state, 'idle'); deepEqual(v.states().filter(s => s !== 'idle'), ['speaking'], 'nobody notices');
    o = outcome(v.say('Hello.')); await d.c.tick(2000); equal(o.value, true);
    d.tap(() => v.unlock()); equal(d.blanks.length, 1, 'once is enough');
    v.dispose();
  });
  test('the tap that unlocks may also be the one that asks for something', async () => {
    const d = device('iphone', { quirks: { locked: true, drops: true } }), v = d.jarvis(); let o;
    d.tap(() => { v.unlock(); v.cancel(); v.hush(); v.think(false); o = outcome(v.say('At your service.')); }); await d.c.tick(3000); equal(o.value, true); deepEqual(d.said(), ['At your service.']); v.dispose();
  });
  test('something else took over the voice', async () => {
    const d = device('mac'), v = d.jarvis(), o = outcome(v.say('Good evening. All is well.')); await d.c.tick(200); d.env.speechSynthesis.cancel(); await d.c.tick(10); deepEqual(o, { done: true, value: false }); equal(v.state, 'idle'); equal(d.spoken.length, 1); v.dispose();
  });
  test('the iPhone\u2019s silent switch and speaker: set while he speaks, put back after', async () => {
    const d = device('iphone'), v = d.jarvis(); v.say('Good evening. All is well.'); await d.c.tick(50); equal(d.env.navigator.audioSession.type, 'playback'); await d.c.tick(6000); equal(d.env.navigator.audioSession.type, 'auto'); deepEqual(d.session, ['playback', 'auto']);
    v.say('One.'); await d.c.tick(50); v.hush(); equal(d.env.navigator.audioSession.type, 'auto'); v.dispose();
  });
});

describe('speaking while the answer is still arriving', () => {
  test('begins with the first sentence, and says all of it in order', async () => {
    const d = device('mac'), v = d.jarvis(); v.think(true); equal(v.state, 'thinking');
    const s = v.stream({ pitch: .8 }); s.push('Good even'); s.push('ing. Two th'); equal(v.state, 'speaking'); await d.c.tick(100); deepEqual(d.said(), ['Good evening.']);
    s.push('ings need you'); s.push('. **The** first'); await d.c.tick(4000); deepEqual(d.said(), ['Good evening.', 'Two things need you.']);
    equal(v.state, 'thinking', 'the rest is still being written'); s.push(' one is `V08.1`'); v.think(false);
    const o = outcome(s.end()); equal(v.state, 'speaking'); await d.c.tick(5000);
    deepEqual(o, { done: true, value: true }); equal(d.said().at(-1), 'The first one is V08.1'); ok(d.spoken.every(u => u.pitch === .8)); equal(v.state, 'idle'); v.dispose();
  });
  test('an empty answer is said at once', async () => { const d = device(), v = d.jarvis(), s = v.stream(); s.push(''); s.push(null); s.push(' \n '); equal(await s.end(), true); equal(await s.end(), true); equal(v.state, 'idle'); deepEqual(v.states(), []); v.dispose(); });
  test('the page can bring its own way of turning text into words', async () => { const d = device(), v = d.jarvis(), s = v.stream({ speakable: t => t.replace(/V0?(\d+)/g, 'version $1') }); s.push('V08 is out. '); s.end(); await d.c.tick(3000); deepEqual(d.said(), ['version 8 is out.']); v.dispose(); });
  test('it ends when something new begins, and what still arrives is ignored', async () => {
    for (const interrupt of [v => v.say('Never mind.'), v => v.hush(), v => v.cancel(), v => { v.listen(); }, (v, d) => d.show(false), v => v.set({ mute: true })]) {
      const d = device('mac'), v = d.jarvis(), s = v.stream(); s.push('One is here. Two is here. Three'); await d.c.tick(100); interrupt(v, d); s.push(' is here. Four is here. Five.'); const o = outcome(s.end()); await d.c.tick(3000);
      deepEqual(o, { done: true, value: false }, String(interrupt)); ok(!d.said().some(t => /Four|Five|Two/.test(t)), d.said().join(' | ')); v.dispose();
    }
  });
  test('also when it had not said anything yet', async () => {
    const d = device('mac'), v = d.jarvis(), s = v.stream(); s.push('Good'); v.hush(); s.push(' evening. All is well.'); equal(await s.end(), false); equal(d.spoken.length, 0);
    const t = v.stream(); t.push('Good evening. All'); t.stop(); equal(await t.end(), false); equal(v.state, 'idle'); v.dispose();
  });
  test('one that is never finished doesn\u2019t keep him from anything', async () => {
    const d = device('mac'), v = d.jarvis(), s = v.stream(); s.push('Good evening. All'); await d.c.tick(130e3); equal(v.state, 'idle'); equal(d.env.speechSynthesis.speaking, false); equal(await s.end(), false); v.dispose();
  });
  test('right after the page has opened, before the voices are there', async () => {
    const d = device('iphone', { late: 400 }), v = d.jarvis(), s = v.stream(); s.push('Good evening. All is well. '); const o = outcome(s.end()); await d.c.tick(6000); equal(o.value, true); deepEqual(d.said(), ['Good evening.', 'All is well.']); ok(d.spoken.every(u => u.voice.name === 'Daniel')); v.dispose();
  });
});

/* ---------- hearing ---------- */
describe('hearing with the browser\u2019s own recogniser', () => {
  test('begins within the tap, shows the words as they come, and ends with the final result', async () => {
    const d = device('iphone'), v = d.jarvis(), o = outcome(v.listen()); ok(d.rec.on, 'start() was called in the same breath'); equal(v.state, 'listening');
    deepEqual([d.rec.continuous, d.rec.interimResults, d.rec.lang], [false, true, 'en-US']);
    await d.c.tick(300); d.rec.onspeechstart({}); d.rec.hears('what'); await d.c.tick(300); d.rec.hears('what needs'); await d.c.tick(300); d.rec.hears('what needs my review', true); await d.c.tick(0);
    deepEqual(o, { done: true, value: 'what needs my review' }); equal(v.state, 'idle'); deepEqual(v.of('partial').map(e => e.text), ['what', 'what needs', 'what needs my review']);
    deepEqual(v.states(), ['listening', 'idle']); deepEqual(v.problems(), []); ok(d.rec.aborted, 'the microphone is let go'); equal(d.mic.asked, 0, 'no second microphone is opened');
    const l = v.of('level').map(e => e.level); ok(l.length > 8 && l.every(x => x >= 0 && x <= 1) && Math.max(...l) > .4); equal(l.at(-1), 0); v.dispose();
  });
  test('a pause means you are done, and the last correction still counts', async () => {
    const d = device('chrome'), v = d.jarvis(), o = outcome(v.listen()); await d.c.tick(100); d.rec.hears('brief'); await d.c.tick(1000); d.rec.hears('brief me'); d.rec.final = 'Brief me.'; await d.c.tick(1100); equal(o.done, false); await d.c.tick(200); equal(o.value, 'Brief me.'); v.dispose();
  });
  test('"done" uses what was heard so far, cancel drops it', async () => {
    const d = device('chrome'), v = d.jarvis(); let o = outcome(v.listen()); await d.c.tick(100); d.rec.hears('open the off'); v.stopListening(); v.stopListening(); await d.c.tick(1000); equal(o.value, 'open the off');
    o = outcome(v.listen()); await d.c.tick(100); d.rec.hears('open the'); v.cancel(); await d.c.tick(0); deepEqual(o, { done: true, value: '' }); equal(v.state, 'idle'); ok(d.rec.aborted);
    o = outcome(v.listen()); await d.c.tick(100); v.stopListening(); await d.c.tick(1000); deepEqual(o, { done: true, value: '' }); deepEqual(v.problems(), [], 'and neither is a problem'); v.dispose();
  });
  test('asking twice is asking once', async () => { const d = device(), v = d.jarvis(), a = v.listen(), b = v.listen(); equal(a, b); equal(d.recognisers.length, 1); v.cancel(); equal(await a, ''); v.dispose(); });
  test('listening stops him talking, and talking stops him listening', async () => {
    const d = device('mac'), v = d.jarvis(), said = outcome(v.say('This is a long story, and it goes on.')); await d.c.tick(200); const heard = outcome(v.listen()); await d.c.tick(50); deepEqual(said, { done: true, value: false }); equal(v.state, 'listening'); equal(d.env.speechSynthesis.speaking, false);
    v.say('Excuse me.'); await d.c.tick(50); deepEqual(heard, { done: true, value: '' }); equal(v.state, 'speaking'); ok(d.rec.aborted); await d.c.tick(3000); equal(v.state, 'idle'); v.dispose();
  });
  test('nothing said: that is normal, and he says so kindly', async () => {
    for (const end of [d => d.rec.ends('no-speech'), d => d.rec.ends(), () => {}]) { const d = device('chrome'), v = d.jarvis(), o = outcome(v.listen()); await d.c.tick(500); end(d); await d.c.tick(9000); deepEqual(o, { done: true, value: '' }); deepEqual(v.problems(), ['no-speech']); equal(v.can().listen, 'yes'); v.dispose(); }
  });
  test('an endless question is used after half a minute', async () => {
    const d = device('chrome'), v = d.jarvis(), o = outcome(v.listen()); let text = ''; for (let i = 0; i < 40 && !o.done; i++) { await d.c.tick(900); text += ' word'; d.rec.hears(text); } ok(o.done); ok(o.value.length > 100); ok(d.c.now() < 33e3); v.dispose();
  });
  test('Chrome on Android calls every guess final and repeats itself', async () => {
    const d = device('android'), v = d.jarvis(), o = outcome(v.listen()); await d.c.tick(100);
    d.rec.hears('what', true, 0); d.rec.hears(['what', 'what needs'], true, 0); equal(o.done, false); await d.c.tick(300); d.rec.hears(['what', 'what needs', 'what needs my review'], true, 0); await d.c.tick(100); equal(o.done, false); await d.c.tick(2500); equal(o.value, 'what needs my review'); v.dispose();
  });
  test('the microphone was refused, or there is none', async () => {
    for (const [ears, says] of [['not-allowed', /not allowed/], ['throws', /not allowed/], ['audio-capture', /find a microphone/]]) { const d = device('chrome', { ears }), v = d.jarvis(), o = outcome(v.listen()); await d.c.tick(100); deepEqual(o, { done: true, value: '' }); deepEqual(v.problems(), ['mic']); match(v.of('problem')[0].text, says); equal(v.can().listen, 'yes', 'you can allow it and try again'); v.dispose(); }
  });
  test('hands-free: a phone that wants a tap is left in peace', async () => {
    const d = device('iphone'), v = d.jarvis(); v.listen(); await d.c.tick(100); d.rec.hears('hello', true); await d.c.tick(10); d.ears = 'not-allowed'; d.env.navigator.userActivation.isActive = false; const o = outcome(v.listen()); await d.c.tick(100); deepEqual(o, { done: true, value: '' }); deepEqual(v.problems(), []); v.dispose();
  });
  test('Chrome sometimes needs a second try right after another recogniser', async () => {
    const d = device('chrome', { ears: n => n === 1 ? 'aborted' : 'works' }), v = d.jarvis(), o = outcome(v.listen()); await d.c.tick(500); equal(d.recognisers.length, 2); equal(v.state, 'listening'); d.rec.hears('brief me', true); await d.c.tick(0); equal(o.value, 'brief me'); v.dispose();
    const e = device('chrome', { ears: 'aborted' }), w = e.jarvis(), p = outcome(w.listen()); await e.c.tick(2000); deepEqual(p, { done: true, value: '' }); equal(e.recognisers.length, 2, 'but not a third'); w.dispose();
  });
  test('it breaks off halfway: what was heard is used', async () => { const d = device('chrome'), v = d.jarvis(), o = outcome(v.listen()); await d.c.tick(100); d.rec.hears('show me the board'); d.rec.ends('network'); await d.c.tick(0); equal(o.value, 'show me the board'); deepEqual(v.problems(), []); v.dispose(); });
  test('it asks for permission first, and that may take a while', async () => {
    const d = device('iphone', { ears: 'late' }), v = d.jarvis(), o = outcome(v.listen()); await d.c.tick(9500); equal(v.state, 'listening'); d.rec.hears('hello there', true); await d.c.tick(0); equal(o.value, 'hello there'); v.dispose();
  });
});

describe('when speech recognition is blocked', () => {
  const silent = { kind: 'inert' };
  test('iPhone home screen, no key: tried once, then the text box, also the next time', async () => {
    for (const ears of ['inert', 'service-not-allowed']) {
      const store = storage(), d = device('iphone', { home: true, ears, store }), v = d.jarvis(); equal(v.can().listen, 'yes');
      const o = outcome(v.listen()); await d.c.tick(1600); equal(o.done, ears !== 'inert', 'it may be asking for permission'); equal(v.of('asking').length, ears === 'inert' ? 1 : 0); await d.c.tick(5600); deepEqual(o, { done: true, value: '' }); deepEqual(v.problems(), ['blocked']); equal(v.can().listen, 'typing'); ok(v.of('can').length >= 1); equal(v.state, 'idle'); v.dispose();
      const again = device('iphone', { home: true, ears, store }), w = again.jarvis(); equal(w.can().listen, 'typing'); equal(await w.listen(), ''); equal(again.recognisers.length, 0); deepEqual(w.problems(), ['blocked']); w.dispose();
      const later = device('iphone', { home: true, ears, store }); later.day = 6; const x = later.jarvis(); equal(x.can().listen, 'typing'); later.day = 8; equal(x.can().listen, 'yes', 'but not for ever'); x.dispose();
      const newer = device('iphone', { home: true, store }); newer.env.navigator.userAgent = UA.iphone.replace(/18[._]5/g, '27.0'); const y = newer.jarvis(); equal(y.can().listen, 'yes', 'a new version of iOS gets a new try'); y.dispose();
      const asked = device('iphone', { home: true, ears: 'works', store }), z = asked.jarvis(); z.set({ recognition: true }); equal(z.can().listen, 'yes'); equal(store.getItem('command-center.speech'), null); z.dispose();
    }
    ok(silent);
  });
  test('and should Apple let it in, then it simply works, even when you were slow to allow it', async () => {
    const store = storage(), d = device('iphone', { home: true, ears: 'late', store }), v = d.jarvis(); v.listen(); await d.c.tick(7500); equal(v.can().listen, 'typing'); await d.c.tick(2500); equal(v.can().listen, 'yes'); ok(d.rec.aborted, 'the late one is hung up');
    d.ears = 'works'; const o = outcome(v.listen()); await d.c.tick(3000); d.rec.hears('hello', true); await d.c.tick(0); equal(o.value, 'hello'); match(store.getItem('command-center.speech'), /"works":true/); v.dispose();
    const next = device('iphone', { home: true, store }), w = next.jarvis({ transcribe: tape }); equal(w.can().listen, 'yes', 'proven, so better than a recording'); w.dispose();
  });
  test('iPhone home screen with a key: records at once', async () => {
    const d = device('iphone', { home: true, ears: 'inert' }), got = [], v = d.jarvis({ transcribe: async b => { got.push(b); return ' What needs  my review? '; } }); equal(v.can().listen, 'recorder');
    d.mic.loud = talk(1500, 3000); const o = outcome(v.listen()); equal(d.recognisers.length, 0); await d.c.tick(6000);
    deepEqual(o, { done: true, value: 'What needs my review?' }); deepEqual(v.states(), ['listening', 'thinking', 'idle']); equal(got.length, 1); equal(got[0].type, 'audio/mp4'); equal(d.mic.open, 0); equal(d.env.navigator.audioSession.type, 'auto'); deepEqual(d.session, ['play-and-record', 'auto']); v.dispose();
  });
  test('Safari with dictation switched off: the recording takes over in the same breath, and tomorrow it is tried again', async () => {
    const store = storage(), d = device('iphone', { ears: 'service-not-allowed', store }), v = d.jarvis({ transcribe: tape }); d.mic.loud = talk(1200, 2500); const o = outcome(v.listen()); await d.c.tick(6000); equal(o.value, 'what needs my review'); deepEqual(v.problems(), []); equal(v.can().listen, 'recorder'); equal(d.mic.open, 0); v.dispose();
    const tomorrow = device('iphone', { store }); tomorrow.day = 1.1; const w = tomorrow.jarvis(); equal(w.can().listen, 'yes'); w.dispose();
    const off = device('iphone', { ears: 'service-not-allowed' }), x = off.jarvis(); x.listen(); await off.c.tick(100); match(x.of('problem')[0].text, /Dictation/); equal(x.of('problem')[0].kind, 'blocked'); x.dispose();
  });
  test('a browser with a recogniser but no service behind it: twice is enough', async () => {
    const d = device('chrome', { ears: 'network' }), v = d.jarvis(); v.listen(); await d.c.tick(100); deepEqual(v.problems(), ['network']); equal(v.can().listen, 'yes'); v.listen(); await d.c.tick(100); deepEqual(v.problems(), ['network', 'blocked']); deepEqual([v.can().listen, v.can().wake], ['typing', false]); v.dispose();
    const e = device('chrome', { ears: 'network' }), w = e.jarvis({ transcribe: tape }); e.mic.loud = talk(1200, 2500); const o = outcome(w.listen()); await e.c.tick(6000); equal(o.value, 'what needs my review'); w.dispose();
  });
  test('no internet is another matter: nothing is remembered', async () => {
    const d = device('chrome', { ears: 'network' }), v = d.jarvis({ transcribe: tape }); d.env.navigator.onLine = false; for (let i = 0; i < 3; i++) { v.listen(); await d.c.tick(100); } deepEqual(v.problems(), ['network', 'network', 'network']); equal(v.can().listen, 'yes'); equal(d.mic.asked, 0); v.dispose();
  });
  test('the desktop app never uses it', async () => {
    const d = device('electron', { ears: 'network' }), v = d.jarvis(); deepEqual([v.can().listen, v.can().wake], ['typing', false]); v.set({ transcribe: tape }); equal(v.can().listen, 'recorder'); d.mic.loud = talk(1200, 2500); const o = outcome(v.listen()); await d.c.tick(6000); equal(o.value, 'what needs my review'); equal(d.recognisers.length, 0); equal(d.tapes[0].mimeType, 'audio/webm;codecs=opus'); v.set({ transcribe: null }); equal(v.can().listen, 'typing'); v.dispose();
  });
  test('and neither does a page that says so, or a browser that has none', async () => {
    const d = device('chrome'), v = d.jarvis({ recognition: false }); equal(v.can().listen, 'typing'); v.set({ recognition: true }); equal(v.can().listen, 'yes'); v.set({ recognition: false }); equal(v.can().listen, 'typing'); v.dispose();
    const none = device('chrome', { ears: null, tape: false }), w = none.jarvis({ transcribe: tape }); equal(w.can().listen, 'typing'); equal(await w.listen(), ''); deepEqual(w.problems(), ['blocked']); w.dispose();
  });
  test('a recogniser that never starts, in an ordinary tab', async () => {
    const d = device('chrome', { ears: 'inert' }), v = d.jarvis(), o = outcome(v.listen()); await d.c.tick(21e3); deepEqual(o, { done: true, value: '' }); deepEqual(v.problems(), ['silent']); equal(v.can().listen, 'yes', 'perhaps nobody answered the question about the microphone'); v.dispose();
    const e = device('chrome', { ears: 'inert' }); e.env.navigator.permissions = { query: async () => ({ state: 'granted' }) }; const w = e.jarvis(), p = outcome(w.listen()); await e.c.tick(5500); ok(p.done, 'when there is nothing to answer it is over sooner'); w.dispose();
    const f = device('iphone'), x = f.jarvis(); x.listen(); await f.c.tick(100); f.rec.hears('hello', true); f.ears = 'inert'; const q = outcome(x.listen()); await f.c.tick(4200); ok(q.done, 'and also when it worked before'); deepEqual(x.problems(), ['silent']); x.dispose();
  });
});

describe('hearing with a recording', () => {
  const recorder = (more = {}) => device('iphone', { home: true, ears: 'inert', ...more });
  test('stops by itself after a silence, whatever the room sounds like', async () => {
    for (const noise of [0.0005, .004, .015]) { const d = recorder(), v = d.jarvis({ transcribe: tape }); d.mic.loud = t => t > 2000 && t < 3500 ? (Math.floor(t / 200) % 3 ? .15 : noise) : noise * (1 + .2 * Math.sin(t)); const o = outcome(v.listen()); await d.c.tick(3000); equal(v.state, 'listening', 'noise ' + noise); await d.c.tick(2500); equal(o.value, 'what needs my review', 'noise ' + noise); ok(v.of('level').some(e => e.level > .7)); v.dispose(); }
  });
  test('asks for nothing but sound', async () => { const d = recorder(), v = d.jarvis({ transcribe: tape }); v.listen(); await d.c.tick(50); deepEqual(Object.keys(d.mic.what), ['audio']); v.cancel(); v.dispose(); });
  test('nothing said: nothing is sent', async () => { const d = recorder(); let sent = 0; const v = d.jarvis({ transcribe: async () => { sent++; return 'x'; } }); d.mic.loud = () => .002; const o = outcome(v.listen()); await d.c.tick(9000); deepEqual(o, { done: true, value: '' }); deepEqual(v.problems(), ['no-speech']); equal(sent, 0); equal(d.mic.open, 0); v.dispose(); });
  test('a muted microphone', async () => { const d = recorder(), v = d.jarvis({ transcribe: tape }); d.mic.loud = () => 0; v.listen(); await d.c.tick(9000); deepEqual(v.problems(), ['silent']); v.listen(); equal(d.sounds, 2, 'the next time with a fresh start'); v.cancel(); v.dispose(); });
  test('"done" by hand also works, and for a soft voice', async () => { const d = recorder(), v = d.jarvis({ transcribe: tape }); d.mic.loud = talk(1200, 4000, .008); const o = outcome(v.listen()); await d.c.tick(3000); v.stopListening(); await d.c.tick(100); equal(o.value, 'what needs my review'); v.dispose(); });
  test('when the level can\u2019t be measured you say when you are done', async () => {
    const d = recorder({ quirks: { asleep: true } }), v = d.jarvis({ transcribe: tape }); let o = outcome(v.listen()); await d.c.tick(12e3); equal(v.state, 'listening'); v.stopListening(); await d.c.tick(100); equal(o.value, 'what needs my review');
    o = outcome(v.listen()); await d.c.tick(31e3); equal(o.value, 'what needs my review', 'or he does, after half a minute'); v.dispose();
    const e = recorder(); e.env.AudioContext = undefined; const w = e.jarvis({ transcribe: tape }), p = outcome(w.listen()); await e.c.tick(500); w.stopListening(); await e.c.tick(100); equal(p.value, 'what needs my review'); w.dispose();
  });
  test('one AudioContext for all of them', async () => { const d = recorder(), v = d.jarvis({ transcribe: tape }); for (let i = 0; i < 4; i++) { v.listen(); await d.c.tick(500); v.stopListening(); await d.c.tick(100); equal(d.mic.open, 0); await d.c.tick(2000); equal(d.sound.state, 'suspended', 'once the chime is over'); } equal(d.sounds, 1); v.dispose(); equal(d.sound.state, 'closed'); });
  test('the microphone is refused, missing or taken', async () => {
    for (const [name, says] of [['NotAllowedError', /not allowed/], ['NotFoundError', /find a microphone/], ['NotReadableError', /Another app/]]) { const d = recorder({ mic: name }), v = d.jarvis({ transcribe: tape }); d.mic.after = 2000; const o = outcome(v.listen()); await d.c.tick(2100); deepEqual(o, { done: true, value: '' }); deepEqual(v.problems(), ['mic']); match(v.of('problem')[0].text, says); equal(d.env.navigator.audioSession.type, 'auto'); v.dispose(); }
  });
  test('taking over without a tap may be refused at once: then he asks for one', async () => { const d = device('iphone', { ears: 'service-not-allowed', mic: 'NotAllowedError' }), v = d.jarvis({ transcribe: tape }); v.listen(); await d.c.tick(100); match(v.of('problem')[0].text, /Tap once more/); equal(v.can().listen, 'recorder'); d.mic.answer = 'yes'; v.listen(); await d.c.tick(50); equal(d.mic.open, 1); v.cancel(); equal(d.mic.open, 0); v.dispose(); });
  test('speech recognition refused but a key is there: next time he records', async () => { const d = device('iphone', { ears: 'not-allowed' }), v = d.jarvis({ transcribe: tape }); v.listen(); await d.c.tick(100); deepEqual(v.problems(), ['mic']); equal(d.mic.asked, 0, 'you just said no'); equal(v.can().listen, 'recorder'); v.dispose(); });
  test('permission is given only after he was told to stop: the microphone doesn\u2019t stay on', async () => { const d = recorder(), v = d.jarvis({ transcribe: tape }); d.mic.after = 5000; let o = outcome(v.listen()); await d.c.tick(1000); v.cancel(); await d.c.tick(6000); deepEqual(o, { done: true, value: '' }); equal(d.mic.open, 0); equal(d.tapes.length, 0); o = outcome(v.listen()); await d.c.tick(1000); v.stopListening(); await d.c.tick(6000); deepEqual(o, { done: true, value: '' }); equal(d.mic.open, 0); v.dispose(); });
  test('a recorder that never says it has stopped, or that recorded nothing', async () => {
    const d = recorder({ quirks: { tapeStuck: true } }), v = d.jarvis({ transcribe: tape }); d.mic.loud = talk(1200, 2500); const o = outcome(v.listen()); await d.c.tick(8000); equal(o.value, 'what needs my review'); v.dispose();
    const e = recorder({ quirks: { emptyTape: true } }), w = e.jarvis({ transcribe: tape }); e.mic.loud = talk(1200, 2500); w.listen(); await e.c.tick(8000); deepEqual(w.problems(), ['failed']); w.dispose();
  });
  test('writing it out can go wrong', async () => {
    const wrong = (kind, message) => async () => { throw Object.assign(new Error(message), kind && { kind }); };
    for (const [transcribe, kinds, says] of [[wrong('key', 'The key is no good.'), ['failed'], /^The key is no good\.$/], [wrong('offline', 'No internet.'), ['network'], /^No internet\.$/], [wrong('stopped', 'Stopped.'), []], [wrong('', 'x is not a function'), ['failed'], /Listening didn/], [async () => '  ', ['no-speech']], [async () => null, ['no-speech']], [() => new Promise(() => {}), ['network'], /too long/]]) {
      const d = recorder(), v = d.jarvis({ transcribe }); d.mic.loud = talk(1200, 2500); const o = outcome(v.listen()); await d.c.tick(70e3); deepEqual(o, { done: true, value: '' }); deepEqual(v.problems(), kinds); if (says) match(v.of('problem')[0].text, says); equal(v.state, 'idle'); v.dispose();
    }
  });
  test('cancel while it is being written out', async () => { const d = recorder(); let answer; const v = d.jarvis({ transcribe: () => new Promise(r => { answer = r; }) }); d.mic.loud = talk(1200, 2500); const o = outcome(v.listen()); await d.c.tick(4000); equal(v.state, 'thinking'); v.think(false); equal(v.state, 'thinking'); v.cancel(); answer('too late'); await d.c.tick(10); deepEqual(o, { done: true, value: '' }); equal(v.state, 'idle'); deepEqual(v.of('partial'), []); v.dispose(); });
});

describe('waiting for his name', () => {
  const waiting = async (more, options) => { const d = device('chrome', more), v = d.jarvis(options); v.set({ wake: true }); await d.c.tick(1000); return [d, v]; };
  test('hears "Jarvis ..." and gives the rest', async () => {
    const [d, v] = await waiting(); equal(d.recognisers.length, 1); ok(d.rec.continuous); equal(v.state, 'idle', 'waiting is not listening');
    d.rec.hears('so I said to him'); d.rec.hears('so I said to him', true); equal(v.state, 'idle'); deepEqual(v.of('partial'), []);
    d.rec.hears(['so I said to him', 'hey jarvis'], false, 0, 1); equal(v.state, 'listening'); d.rec.hears(['so I said to him', 'hey jarvis what needs'], false, 0, 1); d.rec.hears(['so I said to him', 'hey Jarvis what needs my review'], true, .9, 1);
    deepEqual(v.of('wake'), [{ type: 'wake', text: 'what needs my review' }]); equal(v.state, 'idle'); deepEqual(v.of('partial').map(e => e.text), ['what needs', 'what needs my review']); v.dispose();
  });
  test('only his name: the page is told, and can start listening', async () => {
    const [d, v] = await waiting({}, { watch: (e, v) => { if (e.type === 'wake') v.listen(); } }); d.rec.hears('Jarvis'); equal(v.state, 'listening'); await d.c.tick(1300); deepEqual(v.of('wake').map(e => e.text), ['']); equal(v.state, 'listening'); equal(d.recognisers.length, 2); equal(d.rec.continuous, false); await d.c.tick(100); d.rec.hears('brief me', true); await d.c.tick(10); equal(v.state, 'idle'); v.dispose();
  });
  test('a pause ends the question', async () => { const [d, v] = await waiting(); d.rec.hears('jarvis open'); await d.c.tick(500); d.rec.hears('jarvis open the office'); await d.c.tick(2500); deepEqual(v.of('wake').map(e => e.text), ['open the office']); v.dispose(); });
  test('"done" and cancel work here as well', async () => {
    let [d, v] = await waiting(); d.rec.hears('jarvis open the off'); v.stopListening(); await d.c.tick(100); deepEqual(v.of('wake').map(e => e.text), ['open the off']); v.dispose();
    [d, v] = await waiting(); d.rec.hears('jarvis open the off'); v.cancel(); await d.c.tick(3000); deepEqual(v.of('wake'), []); equal(v.state, 'idle'); equal(d.recognisers.length, 2, 'and he waits again'); v.dispose();
  });
  test('is off by default, and off again when you say so', async () => { const d = device('chrome'), v = d.jarvis(); await d.c.tick(5000); equal(d.recognisers.length, 0); v.set({ wake: true }); await d.c.tick(1000); ok(d.rec.on); v.set({ wake: false }); ok(!d.rec.on); await d.c.tick(5000); equal(d.recognisers.length, 1); v.dispose(); });
  test('makes way for talking, listening, thinking and when you can\u2019t see him', async () => {
    const [d, v] = await waiting(); const awake = () => d.recognisers.some(r => r.on && r.continuous);
    v.say('Good evening.'); ok(!awake()); await d.c.tick(400); equal(v.state, 'speaking'); ok(!awake()); await d.c.tick(4000); ok(awake());
    v.listen(); ok(!awake()); await d.c.tick(100); d.rec.hears('hello', true); await d.c.tick(1000); ok(awake());
    v.think(true); ok(!awake()); await d.c.tick(3000); ok(!awake()); v.think(false); await d.c.tick(1000); ok(awake());
    d.show(false); ok(!awake()); await d.c.tick(9000); ok(!awake()); d.show(true); await d.c.tick(1000); ok(awake()); v.dispose(); ok(!awake());
  });
  test('starts again when the browser ends it, but never in a tight loop', async () => {
    const [d, v] = await waiting(); for (let i = 0; i < 10; i++) { await d.c.tick(8000); d.rec.ends('no-speech'); await d.c.tick(1000); ok(d.rec.on); } deepEqual(v.problems(), []); const n = d.recognisers.length; await d.c.tick(10 * 60e3); ok(d.recognisers.length - n <= 3, 'a fresh one every few minutes'); v.dispose();
  });
  test('gives up when it keeps failing, and says so once', async () => {
    const [d, v] = await waiting({ ears: 'network' }); await d.c.tick(60 * 60e3); equal(d.recognisers.length, 6); deepEqual(v.problems(), ['failed']); equal(v.state, 'idle');
    d.ears = 'works'; v.set({ wake: true }); await d.c.tick(5000); equal(d.recognisers.length, 6); v.set({ wake: false }); v.set({ wake: true }); await d.c.tick(1000); equal(d.recognisers.length, 7, 'switched off and on is a new start'); v.dispose();
  });
  test('ends at once every time without an error: the same', async () => { const [d, v] = await waiting({ ears: 'aborted' }); await d.c.tick(60 * 60e3); equal(d.recognisers.length, 6); deepEqual(v.problems(), ['failed']); v.dispose(); });
  test('the internet comes back', async () => { const [d, v] = await waiting({ ears: 'network' }); await d.c.tick(60 * 60e3); d.ears = 'works'; d.env.fire('online'); await d.c.tick(1000); ok(d.rec.on); v.dispose(); });
  test('the microphone is refused: he stops asking', async () => { const [d, v] = await waiting({ ears: 'not-allowed' }); await d.c.tick(60 * 60e3); equal(d.recognisers.length, 1); deepEqual(v.problems(), ['mic']); v.dispose(); });
  test('a browser that wants a tap first gets one', async () => { const [d, v] = await waiting({ ears: 'not-allowed', activation: false }); await d.c.tick(60e3); equal(d.recognisers.length, 1); deepEqual(v.problems(), []); d.ears = 'works'; d.env.fire('pointerup'); await d.c.tick(1000); ok(d.rec.on); v.dispose(); });
  test('not on a phone, not in the desktop app, not from a home screen', async () => {
    for (const [kind, more] of [['iphone', {}], ['ipad', {}], ['android', {}], ['electron', {}], ['mac', { home: true }]]) { const d = device(kind, more), v = d.jarvis(); equal(v.can().wake, false, kind); v.set({ wake: true }); await d.c.tick(5000); equal(d.recognisers.length, 0, kind); v.dispose(); }
    for (const kind of ['chrome', 'mac']) { const d = device(kind), v = d.jarvis(); equal(v.can().wake, true, kind); v.dispose(); }
  });
});

/* ---------- the page ---------- */
describe('out of sight', () => {
  test('talking and listening stop, cleanly', async () => {
    const d = device('iphone'), v = d.jarvis(); let o = outcome(v.say('A long story about the sea, and the wind.')); await d.c.tick(300); d.show(false); await d.c.tick(1); deepEqual(o, { done: true, value: false }); equal(v.state, 'idle'); equal(d.env.speechSynthesis.speaking, false); equal(await v.say('Hello?'), false); equal(await v.listen(), '');
    d.show(true); o = outcome(v.listen()); await d.c.tick(100); d.rec.hears('what'); d.env.fire('pagehide'); await d.c.tick(1); deepEqual(o, { done: true, value: '' }); equal(v.state, 'idle'); ok(d.rec.aborted); deepEqual(v.problems(), []);
    o = outcome(v.say('Hello again.')); await d.c.tick(3000); equal(o.value, true, 'and afterwards everything works again'); v.dispose();
  });
  test('a recording is dropped, but one that is being written out is not', async () => {
    const d = device('electron'), v = d.jarvis({ transcribe: tape }); let o = outcome(v.listen()); await d.c.tick(500); equal(d.mic.open, 1); d.show(false); await d.c.tick(1); deepEqual(o, { done: true, value: '' }); equal(d.mic.open, 0); d.show(true);
    let answer; v.set({ transcribe: () => new Promise(r => { answer = r; }) }); d.mic.loud = talk(d.c.now() + 200, d.c.now() + 1500); o = outcome(v.listen()); await d.c.tick(4000); equal(v.state, 'thinking'); d.show(false); answer('brief me'); await d.c.tick(1); equal(o.value, 'brief me'); equal(v.state, 'idle'); v.dispose();
  });
  test('a voice that was downloaded in the meantime is found', async () => { const list = [...VOICES.iphone], d = device('iphone', { voices: list }), v = d.jarvis(); await d.c.tick(15e3); d.show(false); list.push(apple('Daniel (Enhanced)', 'en-GB', 'voice.enhanced')); d.show(true); equal(v.voices()[0].name, 'Daniel (Enhanced)'); equal(v.of('voices').length, 1); v.dispose(); });
});

describe('what he tells the page', () => {
  test('nothing before create() is done, and only what has changed', async () => {
    const d = device('iphone'); let during = 0, ready = false; const v = d.jarvis({ watch: () => { if (!ready) during++; } }); ready = true; equal(during, 0);
    v.set({}); v.set({ uri: '', rate: 1, pitch: 1, mute: false, wake: false }); v.cancel(); v.hush(); v.think(false); v.stopListening(); await d.c.tick(20e3); deepEqual(v.log, []); v.dispose();
  });
  test('can() for the page', () => {
    const can = (kind, more, options) => { const v = device(kind, more).jarvis(options), c = v.can(); v.dispose(); return c; };
    deepEqual(can('iphone'), { speak: true, voice: 'british', listen: 'yes', wake: false });
    deepEqual(can('chrome'), { speak: true, voice: 'british', listen: 'yes', wake: true });
    deepEqual(can('android'), { speak: true, voice: 'other', listen: 'yes', wake: false });
    deepEqual(can('electron', {}, { transcribe: tape }), { speak: true, voice: 'british', listen: 'recorder', wake: false });
    deepEqual(can('chrome', { voices: VOICES.chrome.slice(0, 3) }).voice, 'other');
  });
  test('a fault in the page doesn\u2019t leave him stuck', async () => { const d = device('mac'), v = d.jarvis({ on: () => { throw new Error('page'); } }), o = outcome(v.say('Hello.')); await d.c.tick(3000); equal(o.value, true); const p = outcome(v.listen()); await d.c.tick(100); d.rec.hears('hi there', true); await d.c.tick(1); equal(p.value, 'hi there'); equal(v.state, 'idle'); ok(d.warned.length); v.dispose(); });
  test('the page may answer an event with a new command', async () => { const d = device('mac'), v = d.jarvis({ watch: (e, v) => { if (e.type === 'state' && e.state === 'idle' && d.spoken.length === 1) v.listen(); } }); const o = outcome(v.say('Hello.')); await d.c.tick(3000); equal(o.value, true); equal(v.state, 'listening'); v.cancel(); equal(v.state, 'idle'); v.dispose(); });
  test('broken storage is no trouble', async () => { const d = device('iphone', { home: true, ears: 'service-not-allowed', store: { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } } }), v = d.jarvis(); v.listen(); await d.c.tick(100); equal(v.can().listen, 'typing'); v.dispose(); const e = device('iphone', { store: { getItem: () => '{broken', setItem() {}, removeItem() {} } }), w = e.jarvis(); equal(w.can().listen, 'yes'); w.dispose(); });
  test('dispose() leaves nothing behind', async () => { const d = device('chrome'), v = d.jarvis(); v.set({ wake: true }); const o = outcome(v.say('Good evening.')); await d.c.tick(100); v.dispose(); await d.c.tick(10); ok(o.done); equal(d.env.wired() + d.env.document.wired() + d.env.speechSynthesis.wired(), 0); await d.c.tick(100); equal(d.c.waiting(), 0); equal(await v.say('Hello?'), false); equal(await v.listen(), ''); equal(d.recognisers.length, 0); });
  test('it can be loaded and asked outside a browser', async () => { const v = Voice.create(); deepEqual(v.can(), { speak: false, voice: 'no', listen: 'typing', wake: false }); equal(await v.say('Hello.'), false); equal(await v.listen(), ''); v.dispose(); });
});

describe('a real conversation on an iPhone', () => {
  test('the tap unlocks the voice and the sound, and starts the microphone, all in the same breath', async () => {
    const d = device('iphone', { quirks: { locked: true, drops: true } }), v = d.jarvis(); let o;
    d.tap(() => { v.unlock(); o = outcome(v.listen()); equal(d.blanks.length, 1); ok(d.rec.on); equal(d.sounds, 1); });
    await d.c.tick(400); d.rec.hears('what needs my review', true); await d.c.tick(0); equal(o.value, 'what needs my review');
    const p = outcome(v.say('Three things need you.')); await d.c.tick(4000); deepEqual(p, { done: true, value: true }); deepEqual(d.said(), ['Three things need you.'], 'long after the tap'); v.dispose();
  });
  test('he waits with speaking until the microphone is really given back, but never long', async () => {
    const d = device('iphone'), v = d.jarvis(); v.listen(); await d.c.tick(300); const rec = d.rec; rec.abort = function () { this.on = false; }; rec.hears('hello', true); await d.c.tick(0);
    const o = outcome(v.say('Good evening.')); await d.c.tick(200); equal(d.spoken.length, 0); await d.c.tick(5000); equal(o.value, true); equal(d.spoken.length, 1); v.dispose();
    const e = device('iphone'), w = e.jarvis(); w.listen(); await e.c.tick(300); e.rec.hears('hello', true); await e.c.tick(0); w.say('Good evening.'); await e.c.tick(60); equal(e.spoken.length, 1, 'at once when it says so'); w.dispose();
    const f = device('iphone'), x = f.jarvis(); x.listen(); await f.c.tick(300); f.rec.hears('hello', true); await f.c.tick(0); const p = outcome(x.say('Good evening.')); x.hush(); await f.c.tick(2000); deepEqual(p, { done: true, value: false }); equal(f.spoken.length, 0, 'not when he was told to be quiet'); x.dispose();
  });
  test('cut off by the phone he says that sentence again, once', async () => {
    const d = device('iphone'), v = d.jarvis(), o = outcome(v.say('Good evening. All is well.')); await d.c.tick(200); d.env.speechSynthesis.cancel(); await d.c.tick(8000); equal(o.value, true); deepEqual(d.said(), ['Good evening.', 'Good evening.', 'All is well.']);
    const p = outcome(v.say('Good evening. All is well.')); await d.c.tick(200); d.env.speechSynthesis.cancel(); await d.c.tick(600); d.env.speechSynthesis.cancel(); await d.c.tick(600); deepEqual(p, { done: true, value: false }); equal(v.state, 'idle'); v.dispose();
  });
  test('lost without a word: said again, with the same voice', async () => {
    const d = device('iphone'), v = d.jarvis(), real = d.env.speechSynthesis.speak; let lost = 0; d.env.speechSynthesis.speak = function (u) { if (!lost++) return; real.call(this, u); };
    const o = outcome(v.say('Good evening.')); await d.c.tick(4000); equal(o.value, true); equal(d.spoken[0].voice.name, 'Daniel'); equal(lost, 2); v.dispose();
  });
  test('a list of voices that stays empty: he speaks with the voice of the phone', async () => {
    const d = device('iphone', { voices: [] }), v = d.jarvis(); await d.c.tick(20e3); equal(v.can().speak, true); const o = outcome(v.say('Good evening.')); await d.c.tick(3000); equal(o.value, true); equal(d.spoken[0].lang, 'en-GB'); equal(d.spoken[0].voice, null); v.dispose();
    const us = device('iphone', { voices: [apple('Samantha', 'en-US'), apple('Anna', 'de-DE')] }), w = us.jarvis(); w.say('Hello.'); await us.c.tick(1000); equal(us.spoken[0].voice.name, 'Samantha', 'without a British one: another English one'); w.dispose();
  });
  test('two notes up when he listens, two down when he has heard you, none when the sound is off or you call it off', async () => {
    const d = device('iphone'), v = d.jarvis(); v.listen(); equal(d.notes, undefined, 'not before he really listens'); await d.c.tick(100); ok(d.notes.length === 2 && d.notes[1] > d.notes[0]); equal(v.of('ready').length, 1);
    d.rec.hears('hello', true); await d.c.tick(0); ok(d.notes.length === 4 && d.notes[3] < d.notes[2]); v.listen(); await d.c.tick(100); v.cancel(); equal(d.notes.length, 6);
    v.set({ mute: true }); v.listen(); await d.c.tick(100); d.rec.hears('hello', true); equal(d.notes.length, 6); v.dispose();
    const s = device('iphone', { home: true }), w = s.jarvis({ transcribe: async () => 'hello' }); s.mic.loud = talk(1500, 3000); w.listen(); await s.c.tick(6000); equal(s.notes.length, 4, 'also with a recording'); w.dispose();
  });
  test('nor while he speaks', async () => { const d = device('iphone'), v = d.jarvis(); d.tap(() => v.unlock()); v.say('Good evening. All is well. This takes a while, and it goes on for some time.'); await d.c.tick(3000); equal(v.state, 'speaking'); equal(d.sound.state, 'running'); await d.c.tick(9000); equal(d.sound.state, 'suspended'); v.dispose(); });
  test('the sound is not put to rest while he listens', async () => { const d = device('iphone'), v = d.jarvis(); d.tap(() => { v.unlock(); v.listen(); }); await d.c.tick(5000); equal(d.sound.state, 'running'); v.cancel(); await d.c.tick(3000); equal(d.sound.state, 'suspended'); v.dispose(); });
  test('the microphone breaks off: a second try by itself, and then he says so', async () => {
    for (const [ears, says] of [['aborted', 'silent'], ['audio-capture', 'mic']]) {
      const d = device('iphone', { ears: n => n === 1 ? ears : 'works' }), v = d.jarvis(), o = outcome(v.listen()); await d.c.tick(600); equal(d.recognisers.length, 2); d.rec.hears('brief me', true); await d.c.tick(0); equal(o.value, 'brief me'); v.dispose();
      const e = device('iphone', { ears }), w = e.jarvis(); w.listen(); await e.c.tick(2000); equal(e.recognisers.length, 2); deepEqual(w.problems(), [says], 'never a dead button'); w.dispose();
    }
  });
  test('it says where to allow the microphone', async () => {
    for (const [home, where] of [[false, /Website Settings/], [true, /Apps, Safari, Microphone/]]) { const d = device('iphone', { home, ears: 'not-allowed' }), v = d.jarvis(); v.listen(); await d.c.tick(100); match(v.of('problem')[0].text, where); v.dispose(); }
  });
  test('dictation switched on in the settings: back on the page it works again', async () => {
    const d = device('iphone', { ears: 'service-not-allowed' }), v = d.jarvis(); v.listen(); await d.c.tick(100); equal(v.of('problem')[0].own, true); equal(v.can().listen, 'typing'); d.show(false); await d.c.tick(20e3); d.show(true); equal(v.can().listen, 'yes'); v.dispose();
  });
  test('what an earlier version of the page wrote down for ever is forgotten', () => {
    const store = storage(); store.setItem('command-center.speech', JSON.stringify({ ua: UA.iphone + ' (home screen)', blocked: 'silent' })); const v = device('iphone', { home: true, store }).jarvis(); equal(v.can().listen, 'yes'); v.dispose();
  });
});

describe('impossible to get stuck in', () => {
  // The same series of accidents every time, so that a failure can be repeated.
  const dice = seed => () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  test('whatever happens in whatever order, he ends up idle, every promise is kept and the microphone is off', async () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = dice(seed), any = list => list[Math.floor(r() * list.length)], maybe = p => r() < p;
      const d = device(any(['iphone', 'chrome', 'android', 'electron', 'mac']), { home: maybe(.3), late: maybe(.3) ? 700 : 0, activation: maybe(.7), quirks: { drops: maybe(.5), noEnd: maybe(.3), never: maybe(.15), noStart: maybe(.2), bounds: maybe(.4), asleep: maybe(.2), tapeStuck: maybe(.2), locked: maybe(.1), dead: maybe(.2) ? /Daniel|Google/ : null } });
      d.ears = () => any(['works', 'works', 'works', 'late', 'inert', 'network', 'service-not-allowed', 'not-allowed', 'no-speech', 'aborted', 'throws', 'audio-capture']); d.mic.loud = t => Math.floor(t / 900) % 3 ? .1 : .002; d.mic.answer = any(['yes', 'yes', 'yes', 'NotAllowedError', 'NotFoundError']);
      const v = d.jarvis({ transcribe: maybe(.6) ? () => new Promise((yes, no) => { const n = r(); if (n < .6) d.c.setTimeout(() => yes('hello'), 700); else if (n < .8) no(new Error('no')); }) : null });
      const promises = [], streams = [], did = [];
      const act = {
        say: () => promises.push(outcome(v.say(any(['Hello.', 'Good evening. All is well, and so is this.', '']))) ), listen: () => promises.push(outcome(v.listen())), stopListening: () => v.stopListening(), cancel: () => v.cancel(), hush: () => v.hush(), unlock: () => d.tap(() => v.unlock()),
        think: () => v.think(maybe(.5)), stream: () => streams.push(v.stream()), push: () => any(streams)?.push(any(['One. ', 'Two is ', 'here. Three', '\n'])), end: () => { const s = any(streams); if (s) promises.push(outcome(s.end())); }, wake: () => v.set({ wake: maybe(.6) }), mute: () => v.set({ mute: maybe(.3) }),
        hears: () => { const rec = d.rec; if (rec?.on) rec.hears(any(['jarvis', 'hey jarvis brief me', 'what is', 'what is the time']), maybe(.4), any([0, .9])); }, ends: () => { const rec = d.rec; if (rec?.on) rec.ends(any([null, 'no-speech', 'network', 'aborted'])); }, show: () => d.show(maybe(.6)),
      };
      for (let i = 0; i < 40; i++) { const what = any(Object.keys(act)); did.push(what); act[what](); equal(['idle', 'listening', 'thinking', 'speaking'].includes(v.state), true); if (maybe(.7)) await d.c.tick(Math.floor(r() * 2500)); }
      v.set({ wake: false }); await d.c.tick(400e3);
      const how = `seed ${seed}: ${did.join(' ')}`;
      equal(v.state, 'idle', how); equal(promises.filter(p => !p.done).length, 0, how); ok(promises.every(p => !p.error), how); equal(d.mic.open, 0, how); ok(!d.recognisers.some(x => x.on), how);
      if (d.env.navigator.audioSession) equal(d.env.navigator.audioSession.type, 'auto', how);
      const states = v.states(); ok(states.every((s, i) => s !== states[i - 1]), 'no state is reported twice: ' + how);
      v.dispose(); equal(d.c.waiting(), 0, how);
    }
  });
});
test('the source stays fit for Safari and for the page\u2019s security rule', async () => {
  const { readFileSync } = await import('node:fs'), code = readFileSync(new URL('../voice.js', import.meta.url), 'utf8');
  doesNotMatch(code, /\(\?<[=!]/, 'looking back in a regular expression breaks the whole file in Safari before 16.4'); doesNotMatch(code, /\beval\b|new Function|innerHTML|\bimport\b\s*[({'"]/);
});
