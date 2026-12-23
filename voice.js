// Jarvis's ears and voice.
// Hearing: the browser's own speech recognition where the device allows it, otherwise a recording that somebody else
// writes out (transcribe() in ai.js), otherwise the page shows its text box. Speaking: the device's own voices, a British man if there is one.
// Browsers have many ways to go quiet halfway without a word about it. So everything in here has a time limit, and every
// promise is kept: listen() always comes back with a text, and say() with true or false.
// Nothing touches the page until create() is called, so tests/ can load it in Node.
(root => {
  /* ---------- the four states ----------
     event: listen, captured (the recording is being written out), heard, think, thought, speak, spoken or stop.
     busy: an answer is being worked on, so after listening or talking he goes back to thinking. */
  function reduce(state, event) {
    const { type, busy } = typeof event === 'string' ? { type: event } : event || {}, rest = busy ? 'thinking' : 'idle';
    switch (type) {
      case 'listen': return 'listening';
      case 'speak': return 'speaking';
      case 'stop': return 'idle';
      case 'captured': return state === 'listening' ? 'thinking' : state;
      case 'heard': return state === 'listening' || state === 'thinking' ? rest : state;
      case 'think': return state === 'idle' ? 'thinking' : state;
      case 'thought': return state === 'thinking' ? 'idle' : state;
      case 'spoken': return state === 'speaking' ? rest : state;
      default: return state;
    }
  }
  const LIMITS = { listening: 45e3, thinking: 150e3, speaking: 60e3 };      // the longest each may last without any sign of life

  /* ---------- text into sentences ----------
     One at a time, because browsers cut off long texts, and because the first can be said while the rest is still being written. */
  const TITLE = /^(?:mr|mrs|ms|mx|dr|prof|st|rev|hon|gen|col|capt|lt|sgt|sen|gov|vs|e\.g|i\.e|cf|approx|ca)$/i;      // the sentence goes on after these
  const COUNTED = /^(?:no|nos|nr|fig|figs|vol|ch|p|pp|v|ver|art|min|max|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)$/i;      // and after these when a number follows
  const SAYABLE = /[\p{L}\p{N}]/u, squeeze = t => t.replace(/\s+/g, ' ').trim();
  function goesOn(before, mark, after) {
    const next = after.replace(/^["'\u2018\u201c([*_]+/, '')[0] || '';
    if (/\p{Ll}/u.test(next)) return true;
    if (!/^\.(?!\.)/.test(mark)) return false;
    const word = /[\p{L}\p{N}.]*$/u.exec(before)[0];
    if (/^\s*[([]?\d{1,3}$/.test(before)) return true;      // "1." at the start of a line in a list
    return TITLE.test(word) || (/\d/.test(next) && COUNTED.test(word)) || /^\p{Lu}$/u.test(word) || (/^(?:\p{L}\.)+\p{L}$/u.test(word) && !/^[ap]\.m$/i.test(word));
  }
  // [the sentences that are complete, what is left]. last: nothing more is coming, so what is left is complete too.
  function cut(text, last) {
    const done = [], add = t => { if (SAYABLE.test(t)) done.push(squeeze(t)); }; let from = 0;
    for (const m of text.matchAll(/[.!?\u2026]+["'\u2019\u201d)\]*_]*|\s*\n\s*/g)) {
      if (m.index < from) continue;
      const to = m.index + m[0].length;
      if (m[0].trim()) {
        const gap = /^\s*/.exec(text.slice(to))[0], after = text.slice(to + gap.length);
        if (!gap && after) continue;                                        // 3.5, V08.1, index.html
        if (!after && !last && !gap.includes('\n')) break;                   // what follows decides, and that is still to come
        if (after && !gap.includes('\n') && goesOn(text.slice(from, m.index), m[0], after)) continue;
      }
      add(text.slice(from, to)); from = to;
    }
    if (last) add(text.slice(from));
    return [done, last ? '' : text.slice(from)];
  }
  // A long sentence in parts of at most max. It breaks at a comma or a dash if there is one, not far from the middle.
  function fold(text, max) {
    if (text.length <= max) return [text];
    const goal = text.length > max * 2 ? max * .8 : text.length / 2; let at = max, cost = Infinity;
    for (const m of text.matchAll(/\s+/g)) {
      if (m.index > max) break;
      const prev = text[m.index - 1], kind = /[;:]/.test(prev) ? 0 : /[,)\]\u2013\u2014-]/.test(prev) ? 10 : /^\s+(?:and|or|but|so|because|which|while|then|if|with|for|to)\s/i.test(text.slice(m.index, m.index + 12)) ? 45 : 90;
      if (m.index && kind + Math.abs(m.index - goal) < cost) { cost = kind + Math.abs(m.index - goal); at = m.index; }
    }
    if (cost === Infinity && /[\ud800-\udbff]/.test(text[at - 1])) at--;      // never in the middle of an emoji
    return [text.slice(0, at).trim(), ...fold(text.slice(at).trim(), max)];
  }
  const sentences = (text, max = 180) => cut(String(text ?? ''), true)[0].flatMap(t => fold(t, max));
  // The same for a text that is still arriving: push() gives back what can be said already.
  function splitter(max = 180) {
    let left = '';
    const take = (more, last) => {
      const [done, rest] = cut(left + more, last), parts = done.flatMap(t => fold(t, max)); left = rest;
      if (left.length > max * 1.3) { left = left.trimStart(); const [first] = fold(left, max); parts.push(squeeze(first)); left = left.slice(first.length); }      // one that goes on and on: don't wait for the end
      return parts;
    };
    return { push: chunk => take(String(chunk ?? ''), false), end: () => take('', true) };
  }
  // Takes out what looks good on a screen but sounds silly: stars, hashes, bullets, web addresses and emojis.
  const plain = text => String(text ?? '')
    .replace(/!?\[([^\]\n]*)\]\([^)\s]*\)/g, '$1').replace(/\bhttps?:\/\/(?:www\.)?([\w-]+(?:\.[\w-]+)*)\S*?(?=[.,;:!?)\]"']*(?:\s|$))/g, '$1')
    .replace(/^[ \t]*(?:[-*_=][ \t]*){3,}$|```\w*/gm, '').replace(/^[ \t]*(?:#{1,6}|>|[-+*\u2022\u25e6\u2013])[ \t]+/gm, '')
    .replace(/[*_`~]+/g, (m, i, all) => {
      const near = (all[i - 1] || ' ') + (all[i + m.length] || ' ');
      return m === '~' ? (/^\s\d/.test(near) ? 'about ' : '') : /^(?:\s\s|[\p{L}\p{N}]{2})$/u.test(near) && !m.includes('`') ? m : '';      // 5 * 3 and file_name keep theirs
    })
    .replace(/\s*(?:\u2192|->|=>)\s*/g, ', ').replace(/[\p{Extended_Pictographic}\u{1f1e6}-\u{1f1ff}\u200d\ufe0f\u20e3]/gu, '');

  /* ---------- his name ----------
     "Jarvis" counts anywhere. What it often gets heard as only counts at the start, and ordinary names only after "hey". */
  const END = '(?![\\p{L}\\p{N}]|[\'\\u2019]\\p{L})', HEY = '(?:hey|hay|hi|hello|ok|okay|yo)[^\\p{L}\\p{N}]+', NEAR = '(?:jar ?vi[sz]|jar[bfv][aeiou]s|jerv[aeiou]s|j[ae]rvi[cs]e|jarviss|ja+vis|jarvy|charvis|chavis|gervais)';
  const CALLS = ['(?:^|[^\\p{L}\\p{N}])jarvis', '^[^\\p{L}\\p{N}]*(?:' + HEY + ')?' + NEAR, '(?:^|[^\\p{L}\\p{N}])' + HEY + '(?:' + NEAR + '|travis|davis|harvis|marvis|mavis|service)'].map(x => new RegExp(x + END, 'iu'));
  // What was said after his name ('' for just the name), or null when he wasn't called.
  function wakeWord(text) {
    const t = squeeze(String(text ?? '')), at = CALLS.map(c => c.exec(t)).filter(Boolean).sort((a, b) => a.index - b.index)[0]; if (!at) return null;
    let rest = t.slice(at.index + at[0].length), again;
    do { rest = rest.replace(/^[^\p{L}\p{N}]+/u, ''); again = CALLS[1].exec(rest); if (again) rest = rest.slice(again[0].length); } while (again);
    return rest;
  }

  /* ---------- which voice ---------- */
  const NAMES = ['daniel', 'arthur', 'oliver', 'jamie', 'ryan', 'thomas', 'george', 'alfie', 'elliot', 'ethan', 'noah', 'malcolm', 'harry', 'brian'];      // British men, the best first
  const MEN = /\b(alex|aaron|tom|evan|nathan|lee|rishi|gordon|luke|david|mark|guy|davis|tony|jason|andrew|brian|christopher|eric|roger|steffan|jacob|william|liam|connor|mitchell|ravi|prabhat|sean|james|richard|matthew|justin|joey|russell|kevin|stephen|abeo|wayne|sam)\b/i;
  const WOMEN = /female|\b(kate|serena|martha|stephanie|fiona|hazel|susan|sonia|libby|maisie|abbi|bella|hollie|olivia|amy|emma)\b/i;
  const JOKES = /\b(albert|bad ?news|bahh|bells|boing|bubbles|cellos|deranged|eddy|flo|fred|good ?news|grandma|grandpa|hysterical|jester|junior|kathy|(pipe )?organ|princess|ralph|reed|rocko|sandy|shelley|superstar|trinoids|whisper|wobble|zarvox)\b|eloquence|e-?speak/i;
  // [{ uri, name, lang, british, male, best, local }], best first. English only, unless there is no English at all.
  function rank(voices) {
    const seen = new Set(), all = [];
    for (const v of Array.from(voices || [])) {
      const name = String(v?.name || ''), uri = String(v?.voiceURI || name), lang = String(v?.lang || '').replace(/_/g, '-'), what = name + ' ' + uri, id = [uri, lang, name].join();
      if (!uri || seen.has(id)) continue;
      seen.add(id);
      const english = /^eng?\b/i.test(lang), british = english && (/^eng?-(gbr?|uk)\b/i.test(lang) || /united kingdom|great britain|\buk\b/i.test(name)), woman = WOMEN.test(what), local = v.localService !== false;
      const known = british ? NAMES.findIndex(n => new RegExp('\\b' + n + '\\b', 'i').test(name)) : -1;
      const male = !woman && (known >= 0 || /(^|[^a-z])male/i.test(what) || (!british && MEN.test(name)) || /en-gb-x-(gbb|gbd|rjs)/i.test(uri));      // the last ones are Android's, which have no names
      const quality = /premium/i.test(what) ? 3 : /enhanced|natural|neural/i.test(what) ? 2 : /microsoft|desktop/i.test(name) ? 0 : 1;
      const score = (british ? (male ? 4000 : woman ? 2000 : 3000) : male ? 1000 : 0) - JOKES.test(what) * 9000 + quality * 100 + local * 20 - (known >= 0 ? known : NAMES.length);
      all.push({ voice: { uri, name, lang, british, male, best: false, local }, english, score });
    }
    const list = all.some(v => v.english) ? all.filter(v => v.english) : all;
    return list.sort((a, b) => b.score - a.score).map(({ voice }, i) => ({ ...voice, best: !i }));
  }

  /* ---------- moving with the words ----------
     Speech synthesis gives no sound to measure. So every syllable becomes a small hill, and every comma and full stop a rest. */
  function beats(text, rate = 1) {
    const hills = []; let t = 0;
    for (const m of String(text ?? '').matchAll(/[\p{L}\p{N}]+(?:['\u2019.,:][\p{L}\p{N}]+)*|[,;:.!?\u2026\u2013\u2014]/gu)) {
      const word = m[0]; if (!SAYABLE.test(word)) { t += (/[.!?\u2026]/.test(word) ? .3 : .16) / rate; continue; }
      const digits = word.match(/\d/g)?.length || 0, n = Math.max(1, digits + (word.toLowerCase().replace(/e$/, '').match(/[aeiouy]+/g)?.length || 0));
      const long = Math.min(.3, Math.max(.13, (word.length + digits * 3) * .075 / n)) / rate, small = word.length < 4 && !digits;
      for (let i = 0; i < n; i++) { hills.push({ at: m.index, t, long, top: (small ? .5 : i ? .68 : .95) - word.charCodeAt(i % word.length) % 7 * .025 }); t += long; }
      t += .03 / rate;
    }
    return { hills, long: t };
  }
  // How loud it is after so many seconds, 0 to 1. With a slower voice than expected it simply keeps moving.
  function loudness({ hills, long }, seconds) {
    if (!hills.length || !(seconds >= 0)) return 0;
    const t = seconds % long, h = hills.find(h => t < h.t + h.long);
    return !h || t < h.t ? .04 : Math.round((.1 + (h.top - .1) * Math.sin(Math.PI * (t - h.t) / h.long) ** .7) * 1e3) / 1e3;
  }

  /* ---------- on this device ---------- */
  const SLOT = 'command-center.speech', DAY = 864e5, WEEK = 7 * DAY;
  const PAUSE = 1200, CAP = 30e3;            // so long a silence means you are done, and no question takes longer than this
  const NOTHING = 8e3, LAST = 800;           // not a word for this long is nothing at all. After "done" the last words get this long to arrive
  const GAP = 90;                            // an iPhone loses what is said right after a cancel
  const SAYS = {
    blocked: 'This device doesn\u2019t let the page listen. Use the microphone key on your keyboard, or type.',
    silent: 'The microphone didn\u2019t start. Tap and try once more.',
    network: 'Listening needs the internet, and I can\u2019t reach it right now.',
    'no-speech': 'I didn\u2019t hear anything. Tap and try again.',
    mic: 'I\u2019m not allowed to use the microphone. Allow it for this page in the settings of your browser, then tap again.',
    failed: 'Listening didn\u2019t work just now. Tap and try again.',
  };
  const NONE = { kind: 'mic', text: 'I can\u2019t find a microphone on this device.' };
  const EARS = ['onstart', 'onaudiostart', 'onsoundstart', 'onspeechstart', 'onspeechend', 'onsoundend', 'onresult', 'onerror', 'onend'];
  const MOUTH = ['onstart', 'onboundary', 'onend', 'onerror'], TAPE = ['ondataavailable', 'onstop', 'onerror'];
  const unhook = (thing, names) => { for (const n of names) thing[n] = null; }, attempt = f => { try { return f(); } catch (e) {} };
  // Everything that was recognised so far. Chrome on Android repeats the earlier words in the next result, so that one takes their place.
  const heardIn = results => results.reduce((all, r) => { const t = squeeze(r?.[0]?.transcript || ''); return !t ? all : t.toLowerCase().startsWith(all.toLowerCase()) ? t : all + ' ' + t; }, '');
  const isFinal = results => results.length > 0 && results.every(r => r.isFinal) && results[results.length - 1][0]?.confidence !== 0;      // there it also calls every guess final, with a confidence of 0
  const thousandth = x => Math.round(x * 1e3) / 1e3;

  // env: stand-ins for the tests. By default everything comes from the page.
  function create({ recognition = true, transcribe = null, lang = 'en-US', on = null, env = null } = {}) {
    const w = env || root, nav = w.navigator || {}, doc = w.document || null, synth = w.speechSynthesis || null, Utterance = w.SpeechSynthesisUtterance;
    const Recogniser = w.SpeechRecognition || w.webkitSpeechRecognition, conf = { uri: '', rate: 1.02, pitch: .95, mute: false, wake: false, transcribe, recognition: recognition !== false };
    const ua = String(nav.userAgent || ''), ios = /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1), electron = /Electron\//.test(ua);
    const apple = ios || (/Macintosh.*Safari\//.test(ua) && !/Chrom|Edg|Firefox/.test(ua)), phone = ios || /Android/i.test(ua);
    const home = nav.standalone === true || !!w.matchMedia?.('(display-mode: standalone)')?.matches, shut = apple && home;      // Apple keeps speech recognition out of apps on the home screen
    const ALLOW = 'I\u2019m not allowed to use the microphone. ' + (home ? 'On your iPhone open Settings, Apps, Safari, Microphone, and choose Allow. Also check Settings, Privacy & Security, Speech Recognition. Then tap again.'
      : 'Tap the button beside the address, then Website Settings, and set Microphone to Allow. Also check Settings, Privacy & Security, Speech Recognition. Then tap again.');
    const clock = () => w.performance?.now ? w.performance.now() : Date.now(), today = () => (w.Date || Date).now();
    // A set of named timers: a name that is used again replaces the one before.
    const timers = () => {
      const t = {}, off = n => { w.clearTimeout(t[n]); delete t[n]; };
      return { at(n, ms, f) { off(n); t[n] = w.setTimeout(() => { delete t[n]; f(); }, ms); }, has: n => n in t, off: (...names) => names.forEach(off), clear: () => Object.keys(t).forEach(off) };
    };
    const tell = (type, more) => { try { on?.({ type, ...more }); } catch (e) { (w.console || console).warn(e); } };      // a fault in the page must not leave him stuck
    const problem = p => { const { kind, text } = typeof p === 'string' ? { kind: p } : p; tell('problem', { kind, own: !!text, text: text || (kind === 'mic' && ios ? ALLOW : SAYS[kind]) || SAYS.failed }); };      // own: it says something particular, not just what always is said
    const hidden = () => !!doc && (doc.hidden === true || doc.visibilityState === 'hidden');

    let state = 'idle', busy = false, gone = false, calls = 0;      // calls: goes up when something new begins, so that an older stream() knows it is over
    let ear = null, job = null, list = [], last = '';                // what he is listening with, what he is saying, the voices, and what can() said last
    let sung = false, shy = false, settled = false, faint = false, unlocked = false, cancelled = -1e9, blank = null;      // about the voices, see "speaking"
    const own = timers();

    /* ---------- state ---------- */
    function go(type) {
      const was = state; state = reduce(was, { type, busy }); alive();
      if (state !== was) { if (was === 'listening' || was === 'speaking') tell('level', { level: 0 }); tell('state', { state }); }
      nap();
    }
    // Every sign of life winds the clock up again. When it runs out, whatever he was doing has died without saying so.
    function alive() { if (state === 'idle' || gone) own.off('dog'); else own.at('dog', LIMITS[state], stuck); }
    function stuck() {
      if (ear) close(ear, ear.text, ear.text ? null : ear.writing ? 'failed' : 'silent');
      if (job) finish(job, false);
      busy = false; go('stop');
    }
    function changed() { const now = JSON.stringify(can()); if (now !== last) { last = now; tell('can'); } nap(); }

    // The iPhone's audio session. "playback" is loud and ignores the silent switch, but it closes the microphone, so it is always put back.
    let usual;
    function session(type) {
      attempt(() => {
        const a = nav.audioSession; if (!a) return;
        if (type) { usual ??= a.type; a.type = type; } else if (usual !== undefined) { a.type = usual; usual = undefined; }
      });
    }

    /* ---------- what works here ---------- */
    const place = ua + (home ? ' (home screen)' : '');
    let note = {}, started = false, faults = 0;      // note: what was found out before. started: the recogniser has worked since the page was opened. faults: network errors in a row
    attempt(() => { const n = JSON.parse(w.localStorage.getItem(SLOT)); if (n?.ua === place) note = n; });
    const keep = n => { note = n; attempt(() => n.blocked || n.works ? w.localStorage.setItem(SLOT, JSON.stringify({ ua: place, ...n })) : w.localStorage.removeItem(SLOT)); };
    const jot = n => { keep(n); changed(); };
    const blocked = () => !!note.blocked && note.until >= today();      // never for good: an iPhone no longer says in its name that it has a new version. Without an end it is from an earlier version of this page, which gave up too soon
    const canRecord = () => typeof conf.transcribe === 'function' && !!w.MediaRecorder && !!nav.mediaDevices?.getUserMedia;
    // On a home screen the recogniser gets one try, in case Apple lets it in one day. With a key the recording is the safer bet there.
    const engine = () => Recogniser && conf.recognition && !electron && !blocked() && !(shut && !note.works && canRecord()) ? 'yes' : canRecord() ? 'recorder' : 'typing';
    const canSpeak = () => !!synth && !!Utterance && (list.length > 0 || sung || !settled || ios);      // an iPhone can always speak, also when its list of voices stays empty
    const canWake = () => engine() === 'yes' && !phone && !shut;
    const can = () => ({ speak: canSpeak(), voice: !canSpeak() ? 'no' : list[0]?.british && list[0].male ? 'british' : 'other', listen: engine(), wake: canWake() });

    /* ---------- hearing ---------- */
    function listen() {
      if (ear && !ear.called) return ear.promise;      // he is listening already
      calls++; if (ear) close(ear, null); silence();
      if (gone || hidden()) return Promise.resolve('');
      const e = ear = attention(); e.promise = new Promise(done => { e.resolve = done; });
      nap(); go('listen');
      // All of this happens within the tap: an iPhone opens the microphone for nothing less.
      const how = engine(); if (how === 'yes') recognise(e); else if (how === 'recorder') record(e); else close(e, '', 'blocked');
      return e.promise;
    }
    const attention = () => ({ text: '', t: timers(), loud: 0, base: .05, tapped: nav.userActivation ? !!nav.userActivation.isActive : null });
    // Use what was heard so far.
    function settle(e) { if (!e.over && !e.done) { e.done = true; e.t.off('pause', 'nothing', 'cap'); e.finish(); } }
    // The end of listening, however it went. text null: drop it, nobody is waiting for it.
    function close(e, text, trouble) {
      if (e.over) return;
      e.over = true; e.t.clear(); e.free?.(); if (ear === e) ear = null;
      if (e.up && !e.writing && text !== null) chime(false);
      session(); go('heard');
      if (trouble) problem(trouble);
      const said = squeeze(String(text ?? ''));
      if (!e.called) e.resolve(said); else if (text !== null) tell('wake', { text: said });
    }
    function heardSo(e, text) {
      if (!text || text === e.text) return;
      e.loud = Math.min(1, .6 + Math.abs(text.length - e.text.length) * .05); e.text = text; faults = 0;
      if (shut && !note.works) jot({ works: true });
      e.t.off('nothing'); tell('partial', { text });
    }
    // The recogniser has the microphone, and on an iPhone it breaks when a second one is opened next to it. So the level follows what it reports.
    function pulse(e) {
      e.loud = Math.max(e.base, e.loud * .92); tell('level', { level: thousandth(e.loud * (.8 + .2 * Math.sin(clock() / 90))) });
      if (!e.over) e.t.at('pulse', 60, () => pulse(e));
    }

    function recognise(e) {
      let rec; try { rec = new Recogniser(); } catch (x) { return instead(e, 'failed'); }
      let up = false; e.rec = rec; e.began = clock();
      const sign = () => { alive(); if (up) return; up = started = true; e.t.off('inert', 'asking'); begun(e); if (!e.text) e.t.at('nothing', NOTHING, () => close(e, '', 'no-speech')); pulse(e); };
      const noise = on => () => { sign(); e.base = on ? .22 : .05; };
      e.free = () => { unhook(rec, EARS); if (!e.ended) letGo(rec); attempt(() => rec.abort()); };
      e.finish = () => { e.t.at('last', LAST, () => close(e, e.text)); attempt(() => rec.stop()); };
      Object.assign(rec, {
        lang, continuous: false, interimResults: true, maxAlternatives: 1, onstart: sign, onaudiostart: sign,
        onsoundstart: noise(true), onspeechstart: noise(true), onspeechend: noise(false), onsoundend: noise(false),
        onresult(ev) {
          const results = Array.from(ev.results || []), was = e.text; sign(); heardSo(e, heardIn(results)); if (e.over) return;
          if (e.text && isFinal(results)) return close(e, e.text);
          if (e.text !== was && !e.done) e.t.at('pause', PAUSE, () => settle(e));
        },
        onerror: ev => failed(e, ev?.error),
        onend: () => { e.ended = true; return e.text || e.done ? close(e, e.text) : up ? close(e, '', 'no-speech') : failed(e, 'inert'); },
      });
      e.t.at('cap', CAP, () => settle(e));
      // While the browser asks if the page may listen there are no events either, so the first time there is patience. Less on a home screen, where that silence is also what a blocked recogniser gives.
      const inert = ms => e.t.at('inert', ms, () => failed(e, 'inert')); inert(started ? 4e3 : shut && !note.works ? 7e3 : 20e3);
      if (!started) e.t.at('asking', 1200, () => tell('asking'));      // most likely the phone is asking you something, so the page can say what to answer
      try { rec.start(); } catch (x) { return failed(e, x?.name === 'NotAllowedError' ? 'not-allowed' : 'aborted'); }
      if (!started && !shut) attempt(() => nav.permissions.query({ name: 'microphone' }).then(p => { if (p.state === 'granted' && e.t.has('inert')) inert(5e3); }, () => {}));      // nothing left to ask, so nothing to wait for
    }
    function failed(e, code) {
      if (e.over || !e.rec) return;
      if (e.text && code !== 'service-not-allowed') return close(e, e.text);      // it broke off, but something was heard
      const rec = e.rec, quiet = e.done || (started && e.tapped !== true);          // a phone refuses to listen without a tap. After an answer that is no news to anybody
      switch (code) {
        case 'no-speech': return close(e, '', e.done ? null : 'no-speech');
        case 'aborted':
          // Chrome does this now and then when the recogniser before this one has only just stopped.
          if (e.again || e.done || clock() - e.began > 1500) return close(e, '', ios && !quiet && !e.done ? 'silent' : null);
          e.again = true; e.free(); e.rec = null; e.t.at('again', 250, () => recognise(e)); return;
        case 'not-allowed':
          if (canRecord() && !quiet) jot({ blocked: code, until: today() + DAY });      // an iPhone has a separate switch for speech recognition, so next time the recording gets a chance
          return close(e, '', quiet ? null : 'mic');
        case 'audio-capture':
          // An iPhone also says this when the sound of a moment ago still has the microphone's place.
          if (ios && !e.again && !e.done) { e.again = true; e.free(); e.rec = null; e.t.at('again', 300, () => recognise(e)); return; }
          return close(e, '', ios ? { kind: 'mic', text: 'The microphone is busy. Close other apps or calls that use it, then tap again.' } : NONE);
        case 'inert':
          if (!shut || started) return instead(e, quiet ? null : 'silent');
          // Should it start after all within a minute, because the question about the microphone was answered late, then it does work here.
          e.free = null; unhook(rec, EARS); own.at('late', 60e3, () => { unhook(rec, EARS); attempt(() => rec.abort()); });
          rec.onstart = rec.onaudiostart = () => { own.off('late'); unhook(rec, EARS); attempt(() => rec.abort()); jot({}); };
          jot({ blocked: 'silent', until: today() + WEEK });
          return instead(e, 'blocked');
        case 'service-not-allowed':
          // In Safari itself this means that dictation is switched off. That can change, so there it gets a new chance every day.
          jot({ blocked: code, until: today() + (shut ? WEEK : DAY) }); noted = clock();
          return instead(e, { kind: 'blocked', text: apple && !shut ? 'Dictation is switched off, so I can\u2019t hear you. Turn it on in Settings, General, Keyboard, and try again. Or type.' : '' });
        case 'network':
          if (nav.onLine === false) return close(e, '', 'network');
          if (++faults > 1) jot({ blocked: code, until: today() + DAY });      // some browsers have the recogniser, but no service behind it
          return instead(e, blocked() ? 'blocked' : { kind: 'network', text: 'The speech service of this browser doesn\u2019t answer. Tap and try again.' });
        default: return instead(e, 'failed');
      }
    }
    // The recogniser is of no use, so the recording takes over if there is one. Otherwise the page gets to know.
    function instead(e, trouble) {
      e.free?.(); e.free = e.rec = null; e.t.clear();
      if (canRecord() && !e.done) record(e, true); else close(e, '', trouble);
    }

    // An iPhone takes a moment to give the microphone back, and swallows what is said before that is done. Speaking waits for it, but never long.
    let leaving = null, noted = -1e9;      // noted: when dictation turned out to be switched off
    function letGo(rec) {
      if (!ios) return; leaving = rec;
      const gone = () => { if (leaving !== rec) return; rec.onend = null; leaving = null; own.off('leaving'); if (job?.held) { const go = job.held; job.held = null; go(); } };
      rec.onend = gone; own.at('leaving', 600, gone);
    }

    /* ---------- the chimes ----------
       Two short notes up when he begins to listen, two down when he has stopped. */
    function begun(e) { if (e.up) return; e.up = true; tell('ready'); chime(true); }
    function chime(up) {
      if (conf.mute || hidden() || gone) return;
      attempt(() => {
        const ctx = tuned(), at = ctx.currentTime + .01;
        (up ? [659, 988] : [784, 523]).forEach((hz, i) => {
          const o = ctx.createOscillator(), g = ctx.createGain(), t = at + i * .07; o.type = 'sine'; o.frequency.value = hz;
          g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.09, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + .085);
          o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + .1);
        });
      });
      own.at('rest', 1500, rest);
    }
    // Lets go of the sound when nobody needs it, but not while he listens or speaks: on an iPhone that could take the microphone or his voice with it.
    function rest() { if (ear || job) own.at('rest', 1500, rest); else attempt(() => sound?.suspend?.()?.catch?.(() => {})); }

    /* ---------- hearing with a recording ---------- */
    let sound = null;      // one AudioContext for all recordings: an iPhone only wakes it up in a tap, and from then on it may be used again
    function tuned() {
      try { if (!sound || sound.state === 'closed') sound = new (w.AudioContext || w.webkitAudioContext)(); sound.resume?.()?.catch?.(() => {}); } catch (x) { sound = null; }
      return sound;
    }
    async function record(e, late) {
      const asked = clock(), parts = [], ctx = tuned(); let stream = null, tape = null, source = null, hear = null;
      const hangUp = () => { attempt(() => source?.disconnect()); stream?.getTracks().forEach(t => t.stop()); source = stream = null; attempt(() => ctx?.suspend?.()?.catch?.(() => {})); };
      e.finish = () => close(e, '');      // "done" before it has begun
      e.free = () => { if (tape) { unhook(tape, TAPE); attempt(() => { if (tape.state !== 'inactive') tape.stop(); }); } hangUp(); };
      session('play-and-record'); pulse(e);
      try { stream = await nav.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (x) {
        const refused = x?.name === 'NotAllowedError', soon = clock() - asked < 600;      // sooner than anybody can answer: then it wanted a tap of its own
        return close(e, '', x?.name === 'NotFoundError' ? NONE : x?.name === 'NotReadableError' ? { kind: 'mic', text: 'Another app is using the microphone. Close it, then tap again.' }
          : refused && soon && e.tapped === false ? null : refused && soon && late ? { kind: 'mic', text: 'Tap once more, and I\u2019ll listen.' } : 'mic');
      }
      if (e.over) return hangUp();
      const kind = (apple ? ['audio/mp4', 'audio/webm;codecs=opus'] : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']).find(k => attempt(() => w.MediaRecorder.isTypeSupported(k)));
      const done = () => {
        if (e.over || e.writing) return;
        e.writing = e.done = true; unhook(tape, TAPE); e.t.clear(); e.free = null; hangUp(); session(); chime(false);
        const blob = new (w.Blob || Blob)(parts, { type: tape.mimeType || kind || parts[0]?.type || '' });
        if (!blob.size) return close(e, '', 'failed');
        if (!hear.spoke && !hear.deaf && hear.peak < .004) return close(e, '', 'no-speech');
        go('captured'); write(e, blob);
      };
      hear = level(e, ctx, () => attempt(() => { source = ctx.createMediaStreamSource(stream); const a = ctx.createAnalyser(); a.fftSize = 2048; source.connect(a); return a; }));
      try {
        try { tape = new w.MediaRecorder(stream, { audioBitsPerSecond: 64e3, ...(kind && { mimeType: kind }) }); } catch (x) { tape = new w.MediaRecorder(stream); }
        tape.ondataavailable = ev => { if (ev.data?.size) parts.push(ev.data); }; tape.onstop = done; tape.onerror = () => settle(e);
        tape.start(); begun(e);
      } catch (x) { return close(e, '', 'failed'); }
      e.finish = () => { e.t.off('pulse'); e.t.at('last', 2e3, done); try { tape.stop(); } catch (x) { done(); } };
      e.t.at('cap', CAP, () => settle(e)); alive();
    }
    // Measures how loud it is, and knows when you have finished: speech, and then a silence. How loud speech is depends on the room.
    function level(e, ctx, connect) {
      const it = { spoke: false, deaf: true, peak: 0 }, meter = ctx && connect(), wave = meter && new Float32Array(meter.fftSize), began = clock();
      let floor = .006, talk = 0, still = 0, was = began; if (!meter) return it;      // deaf: he can't tell, so it is up to you to say when you are done
      const measure = () => {
        e.t.at('pulse', 50, measure);
        const ms = clock() - was; was = clock();
        if (ctx.state !== 'running') return tell('level', { level: .08 });
        meter.getFloatTimeDomainData(wave); let sum = 0; for (const x of wave) sum += x * x;
        const rms = Math.sqrt(sum / wave.length), loud = rms > Math.min(.06, Math.max(.012, floor * 3));
        if (rms > 0) it.deaf = false;
        it.peak = Math.max(it.peak, rms); floor += (rms - floor) * (rms < floor ? .3 : loud ? .002 : .05);
        talk = loud ? talk + ms : Math.max(0, talk - ms / 2); still = loud ? 0 : still + ms; if (talk >= 150) it.spoke = true;
        tell('level', { level: rms > 0 ? thousandth(Math.min(1, Math.max(0, (20 * Math.log10(rms) + 52) / 42))) : 0 }); if (e.over) return;
        if (it.spoke && still >= PAUSE) settle(e);
        else if (!it.spoke && clock() - began > NOTHING) {
          if (it.deaf) { attempt(() => sound.close()); sound = null; }      // perhaps it is this one that is broken, so next time there is a new one
          close(e, '', it.deaf ? { kind: 'silent', text: 'The microphone gives no sound. Check that it isn\u2019t muted, then tap again.' } : 'no-speech');
        }
      };
      measure(); return it;
    }
    async function write(e, blob) {
      e.t.at('write', 60e3, () => close(e, '', { kind: 'network', text: 'Writing out what you said takes too long. Tap and try again.' }));
      try { const text = squeeze(String(await conf.transcribe(blob) ?? '')); if (text && !e.over) tell('partial', { text }); close(e, text, text ? null : 'no-speech'); }
      catch (x) { close(e, '', x?.kind === 'stopped' ? null : { kind: x?.kind === 'offline' ? 'network' : 'failed', text: x?.kind ? x.message : '' }); }      // an error with a kind comes from ai.js and is fit to show
    }

    /* ---------- waiting for his name ----------
       Only on a computer, and only while he has nothing else to do and you can see him. */
    let sleeper = null, misses = 0, tired = '';      // tired: why he has stopped waiting. 'tap' means until you touch the page
    const drowsy = () => conf.wake && !tired && !gone && state === 'idle' && !busy && !ear && !job && !hidden() && canWake();
    function nap() {
      if (drowsy()) { if (!sleeper && !own.has('nap')) own.at('nap', Math.min(60e3, 600 * 2 ** misses), doze); return; }
      own.off('nap', 'fresh'); if (!sleeper) return;
      const rec = sleeper; sleeper = null; unhook(rec, EARS); attempt(() => rec.abort());
    }
    function doze() {
      if (!drowsy()) return;
      const rec = attempt(() => new Recogniser()), began = clock(); if (!rec) { tired = 'broken'; return; }
      let e = null, first = 0, why = '', good = false; sleeper = rec;
      const over = () => {
        sleeper = null; own.off('fresh'); unhook(rec, EARS);
        if (/not-allowed/.test(why) && nav.userActivation && !nav.userActivation.hasBeenActive) { tired = 'tap'; return; }      // some browsers want a tap on the page first
        if (/not-allowed|audio-capture/.test(why)) { tired = why; problem(why === 'audio-capture' ? NONE : 'mic'); return; }
        // To end is normal, no browser listens for ever. To end at once, again and again, is not.
        misses = good || (clock() - began > 5e3 && (!why || why === 'no-speech')) ? 0 : misses + 1;
        if (misses < 6) return nap();
        tired = why || 'broken'; problem({ kind: 'failed', text: 'I\u2019ve stopped waiting for my name, because the speech recognition of this browser keeps failing. Tap the microphone instead.' });
      };
      Object.assign(rec, {
        lang, continuous: true, interimResults: true, maxAlternatives: 1,
        onresult(ev) {
          const all = Array.from(ev.results || []); good = true;
          if (!e) {
            first = ev.resultIndex || 0; if (wakeWord(heardIn(all.slice(first))) === null) return;
            // Somebody calls him. From here on it is ordinary listening, only nobody asked for it, so it ends in an event.
            sleeper = null; own.off('fresh'); calls++; misses = 0;
            e = ear = Object.assign(attention(), { called: true, free() { unhook(rec, EARS); attempt(() => rec.abort()); }, finish() { e.t.at('last', LAST, () => close(e, e.text)); attempt(() => rec.stop()); } });
            go('listen'); pulse(e); e.t.at('cap', CAP, () => settle(e)); e.t.at('pause', PAUSE, () => close(e, e.text));
          }
          if (e.over) return;
          const heard = all.slice(first), was = e.text; alive(); heardSo(e, wakeWord(heardIn(heard)));
          if (e.text && isFinal(heard)) close(e, e.text); else if (e.text !== was && !e.done) e.t.at('pause', PAUSE, () => settle(e));
        },
        onerror(ev) { why = ev?.error || 'failed'; },
        onend: () => e ? close(e, e.text) : over(),
      });
      own.at('fresh', 4 * 60e3, () => attempt(() => rec.stop()));      // after a long time they go deaf
      try { rec.start(); } catch (x) { why = 'aborted'; attempt(() => rec.abort()); over(); }
    }

    /* ---------- speaking ----------
       sung: a voice has been heard to start. shy: this browser speaks, but never says that it does. settled: by now the list of voices is there, or it never will be.
       faint: no voice wanted to speak last time. unlocked: an iPhone lets him talk. cancelled: when he was last cut off. blank: the silent word of unlock(). duds: voices that stayed silent. */
    const duds = new Set(), raw = () => attempt(() => Array.from(synth?.getVoices?.() || [])) || [];
    function refresh() {
      const now = rank(raw()); if (gone || (now.length === list.length && now.every((v, i) => v.uri === list[i].uri && v.lang === list[i].lang))) return;
      list = now; faint = false; duds.clear(); tell('voices'); changed();
    }
    function hushed() { if (synth && (synth.speaking || synth.pending)) { cancelled = clock(); attempt(() => synth.cancel()); } blank = null; }
    const able = () => !gone && !conf.mute && !hidden() && canSpeak();
    const between = (x, low, high, other) => x !== null && x !== '' && Number.isFinite(+x) ? Math.min(high, Math.max(low, +x)) : other;
    // The voice you chose, or the best one. If that stays silent: the best one on the device itself, and then whatever the device takes.
    function pick(tries) {
      const ok = list.filter(v => !duds.has(v.uri) && (v.local || nav.onLine !== false)), mine = tries ? null : ok.find(v => v.uri === conf.uri);
      return tries > 1 ? null : mine || (tries && ok.find(v => v.local)) || ok[0] || null;
    }
    function speech(pitch) {
      const j = { queue: [], open: false, u: null, waiting: false, over: false, t: timers(), rate: between(conf.rate, .5, 2, 1.02), pitch: between(pitch, .1, 2, between(conf.pitch, .1, 2, .95)) };
      j.promise = new Promise(done => { j.resolve = done; }); return j;
    }
    // Newest first: what he was saying or hearing makes way.
    function take(j) {
      if (job) finish(job, false);
      if (ear) close(ear, null);
      job = j; session('playback'); nap(); go('speak'); ready(j, 0);
    }
    // Right after the page has opened the list of voices can still be empty. It gets a second.
    function ready(j, n) {
      if (j.over) return;
      if (!list.length) refresh();
      j.waiting = !(list.length || settled || n > 9);
      if (j.waiting) j.t.at('voices', 100, () => ready(j, n + 1)); else next(j);
    }
    function next(j, tries = faint ? 2 : 0) {
      if (j.over || j.u || j.waiting) return;
      if (!j.queue.length) {
        if (!j.open) return finish(j, true);
        j.t.at('dry', 400, () => go('spoken')); j.t.at('lost', 120e3, () => finish(j, false)); return;      // the rest is still being written
      }
      j.t.off('dry', 'lost'); if (synth.speaking || synth.pending) hushed();
      const begin = () => {
        j.waiting = false; const v = pick(tries);
        utter(j, j.queue[0], v, (ok, why) => {
          if (j.over) return;
          if (ok) { j.queue.shift(); return next(j); }
          if (/not-allowed/.test(why)) unlocked = false;
          // On an iPhone the microphone or a chime that ends can cut him off. He begins that sentence once more.
          if (ios && !j.again && /cancell?ed|interrupted|audio-busy/.test(why)) { j.again = j.waiting = true; j.t.at('gap', 350, begin); return; }
          if (/not-allowed|cancell?ed|interrupted/.test(why)) return finish(j, false);      // it needs a tap first, or something else on the page or the phone took over
          if (v) { duds.add(v.uri); if (tries < 2) return next(j, tries + 1); }
          faint = true; finish(j, false);
        });
      };
      if (leaving) { j.waiting = true; j.held = () => { if (!j.over) { j.waiting = false; next(j, tries); } }; return; }
      const wait = GAP - (clock() - cancelled); if (wait > 0) { j.waiting = true; j.t.at('gap', wait, begin); } else begin();
    }
    // One sentence. done(true) when it was said, done(false, why) when nothing came out.
    function utter(j, text, v, done) {
      const u = j.u = new Utterance(text), map = beats(text, j.rate), limit = !v || v.local ? 3e3 : 5e3; let from = null, seen = null, twice = false, skew = 0, mark = -1e9, still = 0; const asked = clock();      // j.u also keeps it from being cleared away in mid-sentence
      const end = (ok, why) => { if (j.u !== u) return; j.u = null; unhook(u, MOUTH); j.t.off('start', 'nudge', 'end', 'look'); done(ok, why); };
      const start = () => { if (from !== null) return; from = clock(); sung = unlocked = true; faint = false; j.t.off('start', 'nudge'); j.t.at('end', (map.long * 2 + 4) * 1e3, late); alive(); };
      const late = () => { if (clock() - mark < 3e3) j.t.at('end', 3e3, late); else end(true); };      // no word about the end, and by now it must be over
      // It can be over without a word about it. And when there was no word about the beginning either: a dead voice never gets to an end, or it is there at once.
      const look = () => {
        if (synth.speaking || synth.pending) { seen ??= clock(); still = 0; } else if (seen !== null && ++still > 12) { const said = from !== null || clock() - seen - 600 > map.long * 400; if (said && from === null) shy = sung = true; return end(said, 'silent'); }
        if (ios && !twice && from === null && seen === null && clock() - asked > 500) { twice = true; attempt(() => synth.speak(u)); }      // it was lost without a word
        if (from !== null) tell('level', { level: loudness(map, (clock() - from) / 1e3 + skew) }); if (j.u === u) j.t.at('look', 50, look);
      };
      const voice = v && raw().find(x => (x.voiceURI || x.name) === v.uri && String(x.lang).replace(/_/g, '-') === v.lang); if (voice) u.voice = voice;
      Object.assign(u, {
        lang: v?.lang || 'en-GB', rate: j.rate, pitch: j.pitch, volume: 1,
        onstart: start, onend: () => end(true), onerror: ev => end(false, ev?.error || 'failed'),
        onboundary(ev) { start(); mark = clock(); const h = map.hills.find(h => h.at >= (ev?.charIndex || 0)); if (h) skew = h.t - (clock() - from) / 1e3; },
      });
      j.t.at('nudge', limit / 2, () => attempt(() => synth.resume()));
      j.t.at('start', limit, () => shy && synth.speaking ? start() : end(false, 'silent'));
      try { if (synth.paused) synth.resume(); synth.speak(u); look(); } catch (e) { end(false, 'failed'); }
    }
    function finish(j, ok) {
      if (j.over) return;
      j.over = true; j.t.clear(); if (j.u) { unhook(j.u, MOUTH); j.u = null; }
      if (job === j) { hushed(); job = null; session(); go('spoken'); }
      j.resolve(ok);
    }
    function silence() { if (job) finish(job, false); if (blank) hushed(); }

    function say(text, { pitch } = {}) {
      calls++; silence();
      const parts = sentences(plain(text)); if (!parts.length) return Promise.resolve(true); if (!able()) return Promise.resolve(false);
      const j = speech(pitch); j.queue = parts; take(j); return j.promise;
    }
    // Speaks while the answer is still arriving. speakable: turns each sentence into words, if the page has its own way for that.
    function stream({ pitch, speakable = plain } = {}) {
      const j = speech(pitch), mine = calls, cutter = splitter(); let ended = false; j.open = true;
      const add = parts => {
        for (const p of parts) { const t = squeeze(String(speakable(p) ?? '')); if (SAYABLE.test(t)) j.queue.push(t); }
        if (!j.queue.length || j.over) return;
        if (job !== j) take(j); else if (!j.u && !j.waiting) { go('speak'); next(j); }
      };
      const fine = () => { if (!j.over && mine === calls && able()) return true; finish(j, false); return false; };
      return {
        push(chunk) { if (!ended && fine()) add(cutter.push(chunk)); },
        end() {
          if (!ended) { ended = true; if (fine()) { add(cutter.end()); j.open = false; if (job !== j) finish(j, true); else next(j); } }
          return j.promise;
        },
        stop() { ended = true; finish(j, false); },
      };
    }
    // An iPhone only talks when it began to in a tap. A silent word in the first one is enough for the rest of the visit.
    function unlock() {
      if (gone) return;
      if (!ear) { tuned(); own.at('rest', 1500, rest); }      // the chimes need the same tap
      if (unlocked || job || (ear && !ear.writing) || !synth || !Utterance || synth.speaking || synth.pending) return;
      attempt(() => { const u = blank = new Utterance(' '); u.volume = 0; u.onstart = u.onend = () => { unlocked = true; if (blank === u) blank = null; }; u.onerror = ev => { if (ev?.error !== 'not-allowed') unlocked = true; if (blank === u) blank = null; }; synth.speak(u); });      // cut off is fine: it was the tap that counts
    }

    /* ---------- the page ---------- */
    function set(o = {}) {
      const woke = conf.wake;
      for (const k in conf) if (o[k] !== undefined) conf[k] = o[k];
      if (o.recognition === true) { faults = 0; keep({}); }      // asked for again: forget that it was blocked
      if (conf.wake && !woke) { misses = 0; tired = ''; }
      if (conf.mute) silence();
      changed();
    }
    const hush = () => { calls++; silence(); };
    function cancel() { calls++; busy = false; if (ear) close(ear, null); silence(); go('stop'); }
    function think(on) { busy = !!on; if (on || !ear) go(on ? 'think' : 'thought'); }      // a recording that is being written out is thinking as well
    // Out of sight everything stops. A phone would freeze it halfway, and go on with it much later.
    function leave() { calls++; if (ear && !ear.writing) close(ear, null); silence(); nap(); }
    const look = () => {
      if (hidden()) return leave();
      if (note.blocked && !shut && clock() - noted < 600e3) jot({});      // back from the settings, perhaps with dictation switched on: a new chance
      faint = false; duds.clear(); refresh(); nap();
    };
    const online = () => { duds.clear(); if (/network|broken/.test(tired)) { tired = ''; misses = 0; } nap(); }, touched = () => { if (tired === 'tap') { tired = ''; nap(); } };
    const wired = [[doc, 'visibilitychange', look], [w, 'pagehide', leave], [w, 'pageshow', look], [w, 'online', online], [w, 'pointerup', touched], [synth, 'voiceschanged', refresh]];
    for (const [thing, type, f] of wired) thing?.addEventListener?.(type, f);
    if (synth && !synth.addEventListener) attempt(() => { synth.onvoiceschanged = refresh; });
    list = rank(raw()); last = JSON.stringify(can());
    // The voices come late, and an iPhone doesn't always say when. Three seconds without any means that there are none.
    for (const ms of [60, 250, 700, 1500, 3e3, 6e3, 12e3]) own.at('voices ' + ms, ms, () => { refresh(); if (ms === 3e3) { settled = true; changed(); } });
    function dispose() {
      cancel(); gone = true; nap(); own.clear();
      for (const [thing, type, f] of wired) thing?.removeEventListener?.(type, f);
      attempt(() => sound?.close?.()?.catch?.(() => {})); sound = null;
    }

    return {
      get state() { return state; }, can, set, unlock, listen, cancel, think, say, stream, hush, dispose,
      voices: () => list.map(v => ({ ...v })), stopListening() { if (ear) settle(ear); },
    };
  }

  const Voice = { create, reduce, LIMITS, sentences, splitter, plain, wakeWord, rank, beats, loudness };
  if (typeof module === 'object' && module.exports) module.exports = Voice; else root.Voice = Voice;
})(globalThis);
