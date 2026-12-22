// Tests the optional AI key: ai.js. Run with: node --test tests/ai.test.mjs
// Nothing is sent anywhere: the network, the storage and the clock are stand-ins. All keys and models in here are made up.
// Two rules are checked with every single request and every single error: a key only travels in a header to its own company, and never shows up in an error.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const AI = createRequire(import.meta.url)('../ai.js');
const { ok, equal, deepEqual, match, doesNotMatch } = assert;
globalThis.fetch = () => { throw new Error('A test tried to use the real network.'); };

const KEYS = { grok: 'xai-made-up-1', gpt: 'sk-made-up-22', claude: 'sk-ant-made-3' }, HOSTS = { grok: 'api.x.ai', gpt: 'api.openai.com', claude: 'api.anthropic.com' }, WHO = Object.keys(KEYS);
const MODELS = { grok: 'grok-80', gpt: 'gpt-91', claude: 'claude-large-3-2' }, SLOT = 'command-center.ai';
const holds = text => WHO.filter(who => text.includes(KEYS[who])), settled = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };

/* ---------- stand-ins ---------- */
// Each answer is a function that gives a Response, or throws the way fetch() does. They are used in order.
function page({ answers = [], store = new Map(), online = true, full = false } = {}) {
  let now = 0, id = 0; const due = new Map(), box = { answers, store, requests: [], warned: [], now: () => now, waiting: () => due.size };
  const setTimeout = (f, ms = 0) => { due.set(++id, { at: now + ms, f }); return id; }, clearTimeout = n => { due.delete(n); };
  const next = () => { const [n, t] = [...due].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0] || []; if (t) { due.delete(n); now = Math.max(now, t.at); t.f(); } };
  const fetch = (url, o = {}) => new Promise((yes, no) => {
    const body = o.body instanceof FormData ? [...o.body] : o.body, headers = o.headers || {}, u = new URL(url);
    for (const who of holds(JSON.stringify([url, body ?? null, headers]))) { equal(u.origin, 'https://' + HOSTS[who], 'a key at another address'); deepEqual(holds(url + JSON.stringify(body ?? null)), [], 'a key outside the header'); }
    box.requests.push({ url, body, headers, o, json: () => JSON.parse(body) });
    o.signal?.addEventListener('abort', () => no(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    const answer = box.answers.shift(); if (!answer) return no(new Error('nobody expected this request: ' + url));
    Promise.resolve().then(() => answer(url, o)).then(yes, no);
  });
  // A body in pieces: text or bytes, a number to wait so many milliseconds, 'break' for a lost connection, 'hang' for silence.
  box.flow = (...parts) => () => new Response(new ReadableStream({ async pull(c) {
    let p = parts.shift(); while (typeof p === 'number') { const ms = p; await new Promise(r => setTimeout(r, ms)); p = parts.shift(); }
    if (p === undefined) c.close(); else if (p === 'break') c.error(new TypeError('network error')); else if (p === 'hang') await new Promise(() => {}); else c.enqueue(typeof p === 'string' ? new TextEncoder().encode(p) : p);
  } }));
  box.navigator = { onLine: online };
  box.ai = AI.create({ fetch, setTimeout, clearTimeout, navigator: box.navigator, console: { warn: e => box.warned.push(e) },
    localStorage: { getItem: k => store.get(k) ?? null, setItem(k, v) { if (full) throw new Error('QuotaExceededError ' + v); store.set(k, String(v)); }, removeItem: k => { store.delete(k); } } });
  // What comes of a promise, with the clock moving on as long as it takes.
  box.come = async promise => {
    let r = null; const from = now; promise.then(value => { r = { value }; }, error => { r = { error }; });
    for (let i = 0; i < 80 && !r; i++) { await settled(); if (!r) next(); }
    ok(r, 'it never came back'); r.took = now - from;
    if (r.error) { const e = r.error; ok(e.kind, e.stack); match(e.message, /^[A-Z].*[.]$/); deepEqual(holds([e.message, e.stack, e.text, JSON.stringify(e), e.cause].join()), [], 'the key is in the error'); }
    return r;
  };
  box.pass = async ms => { const end = now + ms; await settled(); while (due.size && Math.min(...[...due.values()].map(t => t.at)) <= end) { next(); await settled(); } now = end; };
  return box;
}
// A page with a key and a model already saved.
const ready = (who, answers = [], more = {}) => { const p = page({ answers, ...more }); p.ai.save({ provider: who, key: KEYS[who], model: MODELS[who], modelName: 'Test' }); return p; };
const said = (status, body = {}, headers = {}) => () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
const lost = () => { throw new TypeError('Failed to fetch'); }, hello = { messages: [{ role: 'user', text: 'Hello' }] };

// What each company sends for an answer in these pieces.
const event = d => `event: ${d.type}\ndata: ${JSON.stringify(d)}\n\n`, open = (delta, finish_reason = null) => 'data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\n\n';
const delta = text => event({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } });
const SAYS = {
  claude: (pieces, why = 'end_turn') => [event({ type: 'message_start', message: { content: [] } }), event({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }), event({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'not for you' } }),
    event({ type: 'ping' }), event({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }), ...pieces.map(delta), event({ type: 'content_block_stop', index: 1 }), event({ type: 'message_delta', delta: { stop_reason: why } }), event({ type: 'message_stop' })],
  gpt: (pieces, why = 'stop') => [': keep-alive\n\n', open({ role: 'assistant', content: '' }), ...pieces.map(content => open({ content })), open({}, why), 'data: {"choices":[],"usage":{}}\n\n', 'data: [DONE]\n\n'],
};
SAYS.grok = SAYS.gpt;
const answer = (who, ...rest) => SAYS[who](...rest).join(''), fine = who => said(200, answer(who, ['Good evening.']));

/* ---------- keys ---------- */
describe('the key', () => {
  test('is cleaned up after pasting, and shows whose it is', () => {
    for (const messy of [' xai-made-up-1 \n', '"xai-made-up-1"', 'Bearer xai-made-up-1', 'Authorization: Bearer xai-made-up-1', 'export SOME_KEY="xai-made-up-1"', '\u201cxai-made-up-1\u201d,', 'xai-made-\nup-1', '\u200bxai-made-up-1']) equal(AI.clean(messy), KEYS.grok, JSON.stringify(messy));
    for (const who of WHO) equal(AI.guess(`"${KEYS[who]}" `), who);
    for (const other of ['', null, 'hello', 'sk-or-made-up']) equal(AI.guess(other), '', String(other));
  });
  test('stays in one place on this device, and is never given back', () => {
    const p = page(), { ai, store } = p; equal(ai.saved(), null); equal(ai.canTranscribe(), false);
    const mine = ai.save({ provider: 'claude', key: `  Bearer ${KEYS.claude}\n`, model: 'claude-large-3-2', modelName: 'Claude Large 3.2' });
    deepEqual(mine, { provider: 'claude', model: 'claude-large-3-2', modelName: 'Claude Large 3.2', has: true, tail: 'de-3' }); deepEqual(ai.saved(), mine);
    deepEqual([...store.keys()], [SLOT]); equal(JSON.parse(store.get(SLOT)).key, KEYS.claude); deepEqual(holds(JSON.stringify([mine, ai])), []);
    equal(page({ store }).ai.saved().provider, 'claude', 'it is still there the next time'); ai.forget(); equal(ai.saved(), null); equal(store.size, 0); equal(p.requests.length, 0);
    equal(ai.save({ provider: 'grok', key: 'xai-short1' }).tail, '', 'of a short one nothing is shown at all');
  });
  test('another model keeps the key, another key drops the model', () => {
    const { ai, store } = ready('gpt'); deepEqual([ai.save({ model: 'gpt-90', modelName: 'GPT-90' }).model, JSON.parse(store.get(SLOT)).key], ['gpt-90', KEYS.gpt]); equal(ai.save({ key: KEYS.gpt }).model, 'gpt-90');
    deepEqual(ai.save({ key: KEYS.grok }), { provider: 'grok', model: '', modelName: '', has: true, tail: 'up-1' });
  });
  test('is refused when it can\u2019t be right, and never tried out on another company', async () => {
    const p = page(), wrong = [[{ provider: 'gpt', key: KEYS.claude }, /key for Claude, not for ChatGPT/], [{ provider: 'grok', key: 'short' }, /look like an API key/], [{ provider: 'grok', key: 'xai-m\u00e4de-up-1' }, /look like/], [{ key: 'who-knows-this' }, /which company/], [{ provider: 'other', key: KEYS.gpt }, /which company/], [{ model: 'gpt-91' }, /which company/]];
    for (const [what, says] of wrong) { assert.throws(() => p.ai.save(what), e => e.kind === 'key' && says.test(e.message) && !holds(e.message + e.stack).length); if (what.key) equal((await p.come(p.ai.models(what))).error.kind, 'key'); }
    equal(p.requests.length, 0); equal(p.store.size, 0);
  });
  test('removed or replaced while an answer is still on its way, it stays removed or replaced', async () => {
    const list = who => said(200, { data: [{ id: MODELS[who], created: 5 }, { id: 'gpt-91-transcribe' }] }), other = { provider: 'claude', key: KEYS.claude, model: MODELS.claude, modelName: 'Mine' }, sound = () => new Blob(['abc'], { type: 'audio/webm' });
    const CALLS = {      // everything that writes something down after a wait
      'the list of models': [[list('gpt')], p => p.ai.models()], 'a model that is not chosen yet': [[list('gpt'), fine('gpt')], p => { p.ai.save({ provider: 'gpt', key: KEYS.gpt, model: '' }); return p.ai.ask(hello); }],
      'a model that retired': [[said(404, { error: { code: 'model_not_found' } }), list('gpt'), fine('gpt')], p => p.ai.ask(hello)], 'a recording': [[list('gpt'), said(200, { text: 'Hello' })], p => p.ai.transcribe(sound())],
    };
    for (const [what, [answers, call]] of Object.entries(CALLS)) for (const change of ['removed', 'replaced']) {
      const p = ready('gpt', [...answers]), inner = p.answers.map((a, i) => async (...x) => { if (i === (what.includes('retired') ? 1 : 0)) { if (change === 'removed') p.ai.forget(); else p.ai.save(other); } return a(...x); }); p.answers.splice(0, p.answers.length, ...inner);
      const r = await p.come(call(p)); if (what !== 'the list of models') equal(r.error?.kind, 'key', `${what}, ${change}`);
      if (change === 'removed') { equal(p.store.size, 0, what + ' brought the key back'); equal(p.ai.saved(), null); } else { const s = JSON.parse(p.store.get(SLOT)); deepEqual([s.provider, s.key, s.model, s.modelName], [other.provider, other.key, other.model, other.modelName], what); }
    }
  });
  test('broken or full storage', () => {
    for (const bad of ['{oops', 'null', '{"provider":"other","key":"x"}', '{"provider":"gpt"}']) equal(page({ store: new Map([[SLOT, bad]]) }).ai.saved(), null, bad);
    assert.throws(() => ready('gpt', [], { full: true }), e => e.kind === 'other' && !holds(e.message + e.stack).length);
  });
});

/* ---------- which model ---------- */
describe('which model answers', () => {
  const claude = (name, day, more) => ({ id: name.toLowerCase().replace(/[ .]/g, '-'), display_name: name, created_at: `90${day}T00:00:00Z`, ...more }), ids = (who, list) => AI.rank(who, list).map(m => m.id);
  test('Claude: the newest of the family with the most versions, then the rest by date', () => {
    const list = [claude('Claude Special 9', '30-05-01'), claude('Claude Small 4', '30-03-01'), claude('Claude Large 3.2', '30-02-01'), claude('Claude Large 3.1', '29-02-01'), claude('Claude Small 3', '28-02-01'), claude('Claude Large 3', '28-01-01')];
    const order = ['claude-large-3-2', 'claude-special-9', 'claude-small-4', 'claude-large-3-1', 'claude-small-3', 'claude-large-3'];
    deepEqual(ids('claude', list), order); deepEqual(ids('claude', [...list].reverse()), order, 'whatever order they come in');
    deepEqual(ids('claude', list.slice(0, 3)), ['claude-special-9', 'claude-small-4', 'claude-large-3-2'], 'one of each: the newest');
    equal(AI.rank('claude', [{ id: 'claude-large-4' }])[0].name, 'Claude Large 4');
  });
  test('ChatGPT and Grok: the newest full one first, small ones later, and nothing for pictures or sound', () => {
    const at = (id, created) => ({ id, created });
    deepEqual(ids('gpt', [at('gpt-90', 5), at('gpt-91-mini', 9), at('gpt-91', 7), at('gpt-91-9025-03-04', 7), at('gpt-91-pro', 8), at('gpt-91-preview', 9), at('gpt-image-7', 9), at('gpt-91-transcribe', 9), at('gpt-91-realtime', 9), at('gpt-91-search', 9), at('text-embedding-9', 9), at('other-12', 9)]), ['gpt-91', 'gpt-90', 'gpt-91-mini', 'gpt-91-preview']);
    deepEqual(ids('grok', [at('grok-79', 3), at('grok-81-fast', 8), at('grok-80', 6), at('grok-imagine-video', 9), at('grok-80-vision', 9)]), ['grok-80', 'grok-79', 'grok-81-fast']);
    deepEqual(AI.rank('gpt', [at('gpt-91-mini', 1)]).map(m => m.name), ['GPT-91 mini']); equal(AI.rank('grok', [at('grok-81-fast', 1)])[0].name, 'Grok 81 Fast');
    deepEqual(ids('gpt', [at('gpt-91-9025-03-04', 1)]), ['gpt-91-9025-03-04'], 'only with a date: then that one');
    for (const who of WHO) for (const odd of [null, {}, [null, {}, { id: 7 }]]) deepEqual(AI.rank(who, odd), []);
  });
  test('the one that writes out speech', () => {
    equal(AI.ears([{ id: 'gpt-91-mini-transcribe' }, { id: 'gpt-91-transcribe-9025-03-04' }, { id: 'gpt-91-transcribe' }, { id: 'gpt-91-realtime-transcribe' }, { id: 'gpt-91-transcribe-diarize' }, { id: 'gpt-91' }]), 'gpt-91-transcribe');
    equal(AI.ears([{ id: 'gpt-91-mini-transcribe' }]), 'gpt-91-mini-transcribe'); equal(AI.ears([{ id: 'gpt-91' }]), ''); equal(AI.ears(null), '');
  });
  test('the list comes from the company itself, also for a key that isn\u2019t saved yet', async () => {
    for (const [who, path, headers] of [['grok', 'models', { Authorization: 'Bearer ' + KEYS.grok }], ['gpt', 'models', { Authorization: 'Bearer ' + KEYS.gpt }], ['claude', 'models?limit=100', { 'x-api-key': KEYS.claude, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true', 'anthropic-beta': 'server-side-fallback-2026-07-01' }]]) {
      const p = page({ answers: [said(200, { data: [{ id: MODELS[who], display_name: 'Test' }] })] }), r = await p.come(p.ai.models({ key: KEYS[who] })); equal(r.value.length, 1); deepEqual(Object.keys(r.value[0]), ['id', 'name']); equal(r.value[0].id, MODELS[who]);
      deepEqual([p.requests[0].url, p.requests[0].o.method, p.requests[0].headers], [`https://${HOSTS[who]}/v1/${path}`, 'GET', headers]); equal(p.store.size, 0, 'and nothing is saved');
    }
    const p = page({ answers: [said(400, { error: { type: 'invalid_request_error', message: 'Unexpected value for anthropic-beta' } }), said(200, { data: [{ id: 'claude-large-3-2' }] })] }); equal((await p.come(p.ai.models({ key: KEYS.claude }))).value.length, 1); ok(!('anthropic-beta' in p.requests[1].headers), 'without the extra header when it isn\u2019t known');
    equal((await page().come(page().ai.models())).error.kind, 'key');
  });
});

/* ---------- the conversation ---------- */
test('the conversation: taking turns, from you to you, the last twelve', () => {
  const t = (role, text) => ({ role, text });
  deepEqual(AI.turns([t('assistant', 'At your service.'), t('user', 'One'), t('user', ' Two '), t('assistant', ''), t('assistant', 'Yes'), t('other', 'Three'), t('assistant', 'Late')]), [{ role: 'user', content: 'One\n\nTwo' }, { role: 'assistant', content: 'Yes' }, { role: 'user', content: 'Three' }]);
  const long = AI.turns([...Array(41)].map((_, i) => t(i % 2 ? 'assistant' : 'user', 'n' + i))); ok(long.length <= 12 && long.length >= 11); equal(long[0].role, 'user'); equal(long.at(-1).content, 'n40'); ok(long.every((m, i) => i === 0 || m.role !== long[i - 1].role));
  equal(AI.turns([t('user', 'half \ud83c emoji')])[0].content, 'half \ufffd emoji'); deepEqual(AI.turns(null), []); deepEqual(AI.turns([null, {}]), []);
});
describe('what is sent', () => {
  const talk = { system: 'You are Jarvis.', messages: [{ role: 'user', text: 'Hello' }, { role: 'assistant', text: 'Hi' }, { role: 'user', text: 'What now?' }] }, list = [{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Hi' }, { role: 'user', content: 'What now?' }];
  test('to each company in its own way, and to nobody else', async () => {
    const wants = { claude: ['https://api.anthropic.com/v1/messages', { 'x-api-key': KEYS.claude, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json' }, { model: 'claude-large-3-2', max_tokens: 16000, stream: true, system: 'You are Jarvis.', messages: list }] };
    for (const [who, host] of [['grok', 'api.x.ai'], ['gpt', 'api.openai.com']]) wants[who] = [`https://${host}/v1/chat/completions`, { Authorization: 'Bearer ' + KEYS[who], 'content-type': 'application/json' }, { model: MODELS[who], stream: true, messages: [{ role: 'system', content: 'You are Jarvis.' }, ...list] }];
    for (const who of WHO) {
      const p = ready(who, [fine(who), fine(who)]); deepEqual((await p.come(p.ai.ask(talk))).value, { text: 'Good evening.', stopped: 'end' }); const [q] = p.requests; deepEqual([q.url, q.headers, q.json()], wants[who]); equal(p.requests.length, 1);
      deepEqual([q.o.method, q.o.redirect, q.o.credentials, q.o.cache, q.o.referrerPolicy], ['POST', 'error', 'omit', 'no-store', 'no-referrer']); equal(p.waiting(), 0, 'no timer is left');
      await p.come(p.ai.ask(hello)); const bare = p.requests[1].json(); ok(!('system' in bare) && bare.messages.length === 1);
    }
  });
  test('no question or no key: nothing', async () => { const p = ready('gpt'); equal((await p.come(p.ai.ask({ messages: [{ role: 'assistant', text: 'Hi' }] }))).error.kind, 'other'); equal(p.requests.length, 0); const q = page(); equal((await q.come(q.ai.ask(hello))).error.kind, 'key'); equal(q.requests.length, 0); });
  test('no model chosen yet: the best one of today', async () => {
    const p = page({ answers: [said(200, { data: [{ id: 'gpt-90' }, { id: 'gpt-91' }] }), fine('gpt')] }); p.ai.save({ provider: 'gpt', key: KEYS.gpt }); equal((await p.come(p.ai.ask(hello))).value.text, 'Good evening.'); equal(p.requests[1].json().model, 'gpt-91'); deepEqual([p.ai.saved().model, p.ai.saved().modelName], ['gpt-91', 'GPT-91']);
    const q = page({ answers: [said(200, { data: [{ id: 'gpt-image-7' }] })] }); q.ai.save({ provider: 'gpt', key: KEYS.gpt }); match((await q.come(q.ai.ask(hello))).error.message, /no model/);
  });
  test('a model that has retired makes way for the best one of today, once', async () => {
    const gone = said(404, { error: { type: 'not_found_error', message: 'model: claude-large-3-2' } }), p = ready('claude', [gone, said(200, { data: [{ id: 'claude-large-4', display_name: 'Claude Large 4' }] }), fine('claude')]);
    equal((await p.come(p.ai.ask(hello))).value.text, 'Good evening.'); equal(p.requests[2].json().model, 'claude-large-4'); equal(p.ai.saved().modelName, 'Claude Large 4');
    const q = ready('claude', [gone, said(200, { data: [{ id: 'claude-large-3-2' }] })]); match((await q.come(q.ai.ask(hello))).error.message, /no longer offers/); equal(q.requests.length, 2);
  });
});
describe('a stand-in for a declined question, and less effort', () => {
  const list = [{ id: 'claude-large-3-2', display_name: 'Claude Large 3.2', created_at: '9030-02-01T00:00:00Z', max_tokens: 9000, allowed_fallback_models: ['claude-large-3-1'], capabilities: { effort: { supported: true, low: { supported: true } } } }, { id: 'claude-large-3-1', display_name: 'Claude Large 3.1', created_at: '9029-02-01T00:00:00Z', max_tokens: 64000, allowed_fallback_models: [], capabilities: { effort: { supported: false } } }, { id: 'claude-small-4', created_at: '9028-01-01T00:00:00Z' }];
  const chosen = async (model, answers, more) => { const p = page({ answers: [said(200, { data: list }), ...answers], ...more }); p.ai.save({ provider: 'claude', key: KEYS.claude }); await p.come(p.ai.models()); p.ai.save({ model }); return p; };
  const beta = q => q.headers['anthropic-beta'];
  test('only for a model that offers them', async () => {
    const p = await chosen('claude-large-3-2', [fine('claude')]); await p.come(p.ai.ask(hello)); let q = p.requests[1]; deepEqual(q.json(), { model: 'claude-large-3-2', max_tokens: 9000, stream: true, messages: [{ role: 'user', content: 'Hello' }], output_config: { effort: 'low' }, fallbacks: 'default' }); equal(beta(q), 'server-side-fallback-2026-07-01');
    for (const model of ['claude-large-3-1', 'claude-small-4']) { const p = await chosen(model, [fine('claude')]); await p.come(p.ai.ask(hello)); q = p.requests[1]; deepEqual(q.json(), { model, max_tokens: 16000, stream: true, messages: [{ role: 'user', content: 'Hello' }] }); ok(!('anthropic-beta' in q.headers), model); }
    const again = page({ store: p.store, answers: [fine('claude')] }); await again.come(again.ai.ask(hello)); equal(again.requests[0].json().fallbacks, 'default', 'remembered for the next visit');
  });
  test('and when it turns out not to take them, it is asked without, and that is remembered', async () => {
    const no = said(400, { error: { type: 'invalid_request_error', message: 'fallbacks: Extra inputs are not permitted' } }), p = await chosen('claude-large-3-2', [no, fine('claude'), fine('claude')]); equal((await p.come(p.ai.ask(hello))).value.text, 'Good evening.'); await p.come(p.ai.ask(hello)); equal(p.requests.length, 4);
    for (const q of p.requests.slice(2)) { const b = q.json(); ok(!('fallbacks' in b) && !('output_config' in b) && !('anthropic-beta' in q.headers)); }
    const q = await chosen('claude-large-3-2', [said(400, { error: { type: 'invalid_request_error', message: 'messages: at least one is needed' } })]); equal((await q.come(q.ai.ask(hello))).error.kind, 'other'); equal(q.requests.length, 2, 'any other complaint is not');
  });
});

/* ---------- the answer ---------- */
describe('an answer that arrives bit by bit', () => {
  const pieces = ['Good ', 'evening \u{1f319}, ', 'caf\u00e9\nand "more"', '. ', '\u00bfYes?'], whole = pieces.join('');
  for (const who of WHO) test(`${who}: cut at any byte, with both kinds of line ends`, async () => {
    for (const text of [answer(who, pieces), answer(who, pieces).replace(/\n/g, '\r\n')]) {
      const bytes = new TextEncoder().encode(text), p = ready(who);
      for (let at = 0; at <= bytes.length; at++) {
        p.answers.push(p.flow(bytes.slice(0, at), bytes.slice(at))); let heard = ''; const r = await p.ai.ask({ ...hello, onText: (chunk, all) => { heard += chunk; equal(all, heard); } });
        if (r.text !== whole || heard !== whole || r.stopped !== 'end') assert.fail(`cut at ${at}: ${JSON.stringify(r)}`);
      }
      p.answers.push(p.flow(...[...bytes].map(b => Uint8Array.of(b)))); const got = []; equal((await p.ai.ask({ ...hello, onText: c => got.push(c) })).text, whole, 'and byte by byte'); deepEqual(got, pieces, 'each piece is handed over as soon as it is there');
    }
  });
  test('comments, several data lines, single returns and a missing last line', () => {
    const got = [], s = AI.sse(e => got.push([e.event, e.data])); s.push(': hello\r\revent: a\rdata: 1\rdata:2\r\rid: 5\ndata\n\n\n'); s.push('data: last'); deepEqual(got, [['a', '1\n2'], ['message', '']]); s.end(); deepEqual(got.at(-1), ['message', 'last']);
    const cut = [], t = AI.sse(e => cut.push([e.event, e.data])); for (const x of ['event: b\r', '\ndata: 3\r', '\ndata: 4\r', '\n\r', '\n']) t.push(x); deepEqual(cut, [['b', '3\n4']], 'a line end that was cut in two is still one');
  });
  test('why it stopped', async () => {
    for (const [who, why, stopped] of [['claude', 'end_turn', 'end'], ['claude', 'max_tokens', 'length'], ['claude', 'model_context_window_exceeded', 'length'], ['claude', 'refusal', 'refused'], ['gpt', 'length', 'length'], ['gpt', 'content_filter', 'refused'], ['grok', 'stop', 'end']]) { const p = ready(who, [said(200, answer(who, ['Half an'], why))]); deepEqual((await p.come(p.ai.ask(hello))).value, { text: 'Half an', stopped }, why); }
  });
  test('declined, or nothing at all', async () => {
    let p = ready('claude', [said(200, answer('claude', [], 'refusal'))]), e = (await p.come(p.ai.ask(hello))).error; equal(e.kind, 'refused'); match(e.message, /^Claude declined/); equal(p.requests.length, 1);
    p = ready('gpt', [said(200, open({ refusal: 'I can\u2019t help with that.' }) + open({}, 'stop') + 'data: [DONE]\n\n')]); deepEqual((await p.come(p.ai.ask(hello))).value, { text: 'I can\u2019t help with that.', stopped: 'refused' });
    p = ready('gpt', [said(200, answer('gpt', [], 'content_filter'))]); equal((await p.come(p.ai.ask(hello))).error.kind, 'refused');
    p = ready('claude', [said(200, answer('claude', [], 'max_tokens'))]); e = (await p.come(p.ai.ask(hello))).error; equal(e.kind, 'other'); match(e.message, /ran out of room/);
    p = ready('grok', [said(200, answer('grok', [' ']))]); e = (await p.come(p.ai.ask(hello))).error; equal(e.kind, 'other'); match(e.message, /empty answer/);
  });
  test('a fault in the page doesn\u2019t cost you the answer', async () => { const p = ready('gpt', [fine('gpt')]); equal((await p.come(p.ai.ask({ ...hello, onText() { throw new Error('page'); } }))).value.text, 'Good evening.'); equal(p.warned.length, 1); });
});

/* ---------- what can go wrong ---------- */
describe('errors', () => {
  const bad = (message, type = 'invalid_request_error', more) => ({ error: { message, type, ...more } });
  test('each has a kind and a message to show, and the words of the company are not repeated', async () => {
    for (const [who, status, body, kind, says, tries = 1] of [
      ['claude', 401, bad('invalid x-api-key ' + KEYS.claude, 'authentication_error'), 'key', /accept this key/], ['gpt', 401, bad('Incorrect API key provided: ' + KEYS.gpt, undefined, { code: 'invalid_api_key' }), 'key', /accept this key/], ['grok', 400, { code: 'Client specified an invalid argument', error: 'Incorrect API key provided: ' + KEYS.grok }, 'key', /accept this key/],
      ['claude', 403, bad('Your API key does not have permission', 'permission_error'), 'key', /allowed to do/], ['claude', 402, bad('Payment is needed', 'billing_error'), 'credit', /no credit left/], ['claude', 400, bad('Your credit balance is too low to access this API.'), 'credit', /no credit left/],
      ['gpt', 429, bad('You exceeded your current quota, please check your plan.', 'insufficient_quota', { code: 'insufficient_quota' }), 'credit', /no credit left/], ['grok', 403, { code: 'The caller does not have permission', error: 'Your team has used all available credits or reached its monthly spending limit.' }, 'credit', /no credit left/],
      ['gpt', 429, bad('Rate limit reached', 'rate_limit_exceeded'), 'limit', /in a minute/, 2], ['claude', 529, bad('Overloaded', 'overloaded_error'), 'busy', /too busy/, 2], ['grok', 503, '<html>Bad gateway</html>', 'busy', /too busy/, 2], ['gpt', 500, bad('The server had an error', 'server_error'), 'busy', /too busy/, 2],
      ['gpt', 400, bad('Rejected by our safety system: content_policy_violation'), 'refused', /declined/], ['claude', 413, bad('Request exceeds the maximum size', 'request_too_large'), 'other', /too much text/], ['gpt', 400, bad('This model\u2019s maximum context length is 9 tokens', undefined, { code: 'context_length_exceeded' }), 'other', /too much text/], ['grok', 418, 'tea', 'other', /error 418/],
    ]) {
      const p = ready(who, [said(status, body), said(status, body)]), { error } = await p.come(p.ai.ask(hello)), what = `${who} ${status} ${JSON.stringify(body)}`;
      equal(error.kind, kind, what); match(error.message, says); match(error.message, new RegExp(AI.PROVIDERS[who].name + '|too much text')); equal(p.requests.length, tries, what); equal(error.text, undefined); equal(p.waiting(), 0, 'no timer is left');
    }
  });
  test('busy: one second try, when the company says so, but not when that takes long', async () => {
    const busy = headers => said(429, bad('Rate limit reached', 'rate_limit_error'), headers), soon = new Date(Date.now() + 5000).toUTCString();
    for (const [headers, low, high] of [[{}, 1500, 1500], [{ 'retry-after': '3' }, 3000, 3000], [{ 'retry-after': '0' }, 0, 0], [{ 'retry-after': soon }, 2000, 5000]]) { const p = ready('claude', [busy(headers), fine('claude')]), r = await p.come(p.ai.ask(hello)); equal(r.value.text, 'Good evening.'); ok(r.took >= low && r.took <= high, r.took); }
    for (const [headers, says] of [[{ 'retry-after': '20' }, /in about 20 seconds/], [{ 'retry-after': '600' }, /in about 10 minutes/], [{ 'retry-after': '99999' }, /later today/], [{ 'x-should-retry': 'false' }, /in a minute/]]) { const p = ready('claude', [busy(headers)]), r = await p.come(p.ai.ask(hello)); equal(r.error.kind, 'limit'); match(r.error.message, says); equal(r.took, 0); }
  });
  test('trouble in the middle of an answer: a new try only when nothing has arrived yet', async () => {
    const half = { claude: event({ type: 'message_start', message: {} }), gpt: open({ role: 'assistant', content: '' }) }, fault = { claude: event({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }), gpt: 'data: ' + JSON.stringify(bad('The server had an error', 'server_error')) + '\n\n' }, some = { claude: delta('Half an'), gpt: open({ content: 'Half an' }) };
    for (const who of ['claude', 'gpt']) for (const end of [fault[who], '']) {
      let p = ready(who, [said(200, half[who] + end), fine(who)]); equal((await p.come(p.ai.ask(hello))).value.text, 'Good evening.'); equal(p.requests.length, 2);
      p = ready(who, [said(200, half[who] + some[who] + end), fine(who)]); const { error } = await p.come(p.ai.ask(hello)); equal(error.kind, 'busy'); equal(error.text, 'Half an', 'what did arrive is kept'); equal(p.requests.length, 1);
    }
    const p = ready('gpt', [said(200, 'data: ' + JSON.stringify(bad('You exceeded your current quota', 'insufficient_quota')) + '\n\n')]); equal((await p.come(p.ai.ask(hello))).error.kind, 'credit');
  });
  test('no internet, a company that doesn\u2019t answer web pages, and a connection that breaks', async () => {
    let p = ready('gpt', [lost], { online: false }); equal((await p.come(p.ai.ask(hello))).error.kind, 'offline'); equal(p.requests.length, 1);
    p = ready('gpt', [lost, said(200)]); let e = (await p.come(p.ai.ask(hello))).error; equal(e.kind, 'blocked'); match(e.message, /ChatGPT/); deepEqual([p.requests[1].url, p.requests[1].headers, p.requests[1].o.mode], ['https://api.openai.com/', {}, 'no-cors'], 'it looks once more, without the key');
    p = ready('gpt', [lost, lost]); equal((await p.come(p.ai.ask(hello))).error.kind, 'offline'); p = ready('gpt', [lost, () => new Promise(() => {})]); equal((await p.come(p.ai.ask(hello))).error.kind, 'offline'); equal(p.waiting(), 0);
    p = ready('claude'); p.answers.push(p.flow(delta('Half an'), 'break')); e = (await p.come(p.ai.ask(hello))).error; deepEqual([e.kind, e.text], ['offline', 'Half an']); match(e.message, /in the middle/);
    p = ready('gpt', [said(200, '<html>not a list</html>')]); equal((await p.come(p.ai.models())).error.kind, 'other');
  });
  test('silence: 45 seconds is enough, but slow is not silent, and nothing goes on for ever', async () => {
    let p = ready('gpt', [() => new Promise(() => {})]), r = await p.come(p.ai.ask(hello)); deepEqual([r.error.kind, r.took], ['busy', 45e3]); match(r.error.message, /too long/); ok(p.requests[0].o.signal.aborted, 'the line is hung up');
    p = ready('claude'); p.answers.push(p.flow(delta('Half an'), 'hang')); r = await p.come(p.ai.ask(hello)); deepEqual([r.error.kind, r.error.text, r.took], ['busy', 'Half an', 45e3]);
    p = ready('gpt'); p.answers.push(p.flow(...SAYS.gpt(['Good ', 'evening.']).flatMap(x => [30e3, x]))); r = await p.come(p.ai.ask(hello)); equal(r.value.text, 'Good evening.'); ok(r.took > 150e3);
    p = ready('gpt'); p.answers.push(p.flow(...Array(40).fill(open({ content: 'and ' })).flatMap(x => [20e3, x]))); r = await p.come(p.ai.ask(hello)); deepEqual([r.error.kind, r.took], ['busy', 5 * 60e3]);
  });
  test('stopped by you: at once, whenever that is', async () => {
    let p = ready('gpt', [fine('gpt')]), c = new AbortController(); c.abort(); equal((await p.come(p.ai.ask({ ...hello, signal: c.signal }))).error.kind, 'stopped'); equal(p.requests.length, 0);
    c = new AbortController(); p = ready('claude'); p.answers.push(p.flow(delta('Half an'), 1000, delta(' answer'), 'hang')); const heard = []; let job = p.come(p.ai.ask({ ...hello, signal: c.signal, onText: t => { heard.push(t); c.abort(); } })), r = await job; deepEqual([r.error.kind, r.error.text, r.took], ['stopped', 'Half an', 0]); ok(p.requests[0].o.signal.aborted); await p.pass(5000); deepEqual(heard, ['Half an'], 'and nothing comes after it');
    c = new AbortController(); p = ready('gpt', [said(500), fine('gpt')]); const o = {}; p.ai.ask({ ...hello, signal: c.signal }).catch(e => { o.error = e; }); await p.pass(700); equal(p.requests.length, 1); c.abort(); await p.pass(5000); equal(o.error.kind, 'stopped'); equal(p.requests.length, 1, 'also while he waits for the second try'); equal(p.waiting(), 0);
  });
});

/* ---------- speech into text ---------- */
describe('writing out a recording', () => {
  const blob = (type = 'audio/webm;codecs=opus') => new Blob(['sound'], { type }), fields = q => q.body.map(([name, v]) => typeof v === 'string' ? [name, v] : [name, v.name, v.type, v.size]);
  test('Grok: straight away, with the recording as the last thing', async () => {
    for (const [type, name] of [['audio/webm;codecs=opus', 'speech.webm'], ['audio/mp4', 'speech.mp4'], ['audio/ogg', 'speech.ogg'], ['', 'speech.webm']]) {
      const p = ready('grok', [said(200, { text: ' What needs my review? ' })]); equal(p.ai.canTranscribe(), true); equal((await p.come(p.ai.transcribe(blob(type)))).value, 'What needs my review?'); const [q] = p.requests; equal(q.url, 'https://api.x.ai/v1/stt'); deepEqual(q.headers, { Authorization: 'Bearer ' + KEYS.grok }, 'the browser itself adds the kind of form');
      deepEqual(fields(q), [['language', 'en'], ['file', name, type, 5]]);
    }
  });
  test('ChatGPT: with the model for it from the list, which is looked up once', async () => {
    const list = said(200, { data: [{ id: 'gpt-91' }, { id: 'gpt-91-transcribe' }] }), text = said(200, { text: 'Hello' }), p = ready('gpt', [list, text, text]); equal(p.ai.canTranscribe(), true); for (let i = 0; i < 2; i++) equal((await p.come(p.ai.transcribe(blob('audio/mp4')))).value, 'Hello');
    deepEqual(p.requests.map(q => q.url), ['https://api.openai.com/v1/models', ...Array(2).fill('https://api.openai.com/v1/audio/transcriptions')]); deepEqual(fields(p.requests[1]), [['model', 'gpt-91-transcribe'], ['language', 'en'], ['file', 'speech.mp4', 'audio/mp4', 5]]); equal(p.ai.saved().model, 'gpt-91', 'the model for questions stays');
    const again = page({ store: p.store, answers: [said(404, { error: { message: 'no such model' } }), list, text] }); equal((await again.come(again.ai.transcribe(blob()))).error.kind, 'other'); equal((await again.come(again.ai.transcribe(blob()))).value, 'Hello', 'retired: another one is looked up'); equal(again.requests.length, 3);
    const none = ready('gpt', [said(200, { data: [{ id: 'gpt-91' }] })]); match((await none.come(none.ai.transcribe(blob()))).error.message, /no model that turns speech into text/);
  });
  test('Claude can\u2019t, and an empty recording is no question', async () => {
    const p = ready('claude'); equal(p.ai.canTranscribe(), false); const { error } = await p.come(p.ai.transcribe(blob())); equal(error.kind, 'other'); match(error.message, /Grok or ChatGPT/); equal(p.requests.length, 0);
    const q = ready('grok'); equal((await q.come(q.ai.transcribe(new Blob([])))).value, ''); equal((await q.come(q.ai.transcribe(null))).value, ''); equal(q.requests.length, 0); const r = page(); equal((await r.come(r.ai.transcribe(blob()))).error.kind, 'key');
  });
  test('the same errors, the same second try, and it can be stopped', async () => {
    let p = ready('grok', [said(503), said(200, { text: 'Hello' })]); equal((await p.come(p.ai.transcribe(blob()))).value, 'Hello'); equal(p.requests.length, 2);
    p = ready('grok', [said(401)]); equal((await p.come(p.ai.transcribe(blob()))).error.kind, 'key'); p = ready('grok', [said(200, 'oops')]); equal((await p.come(p.ai.transcribe(blob()))).error.kind, 'other'); p = ready('grok', [said(200, {})]); equal((await p.come(p.ai.transcribe(blob()))).value, '');
    const c = new AbortController(), o = {}; p = ready('grok', [() => new Promise(() => {})]); p.ai.transcribe(blob(), { signal: c.signal }).catch(e => { o.error = e; }); await p.pass(10); c.abort(); await p.pass(10); equal(o.error.kind, 'stopped');
  });
});

test('the source stays fit for Safari and for the page\u2019s security rule', () => {
  const code = readFileSync(new URL('../ai.js', import.meta.url), 'utf8'); doesNotMatch(code, /\(\?<[=!]|AbortSignal\.(any|timeout)/); doesNotMatch(code, /\beval\b|new Function|innerHTML|\bimport\b\s*[({'"]|console\.(log|info|debug|error)/);
  deepEqual([...code.matchAll(/host: '([^']+)'/g)].map(m => m[1]).sort(), Object.values(HOSTS).sort(), 'three companies and nobody else'); equal(code.match(/https?:\/\/[^']/g), null, 'every address is put together from those');
});
