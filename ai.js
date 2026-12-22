// The optional AI key. With a key of your own for Grok, ChatGPT or Claude, Jarvis can also answer open questions
// and, with the first two, turn a recording of your voice into text.
// The key is kept on this device and goes to the company it belongs to, nowhere else. It is never shown again,
// logged, or repeated in a message. Which model answers is picked from the company's own live list, so none is
// named in here. Nothing touches the page or the network until it is asked, so tests/ can load it in Node.
(root => {
  const PROVIDERS = {
    grok: { name: 'Grok', host: 'api.x.ai', hint: 'xai-...', speech: true },
    gpt: { name: 'ChatGPT', host: 'api.openai.com', hint: 'sk-...', speech: true },
    claude: { name: 'Claude', host: 'api.anthropic.com', hint: 'sk-ant-...', speech: false },
  };
  const SLOT = 'command-center.ai';
  const SILENCE = 45e3, LONGEST = 5 * 60e3;      // give up when nothing arrives for this long, and on an answer that never ends
  const PAUSE = 1500, PATIENCE = 8e3;            // before the one retry, and the longest wait a company may ask for
  const TURNS = 12, ROOM = 16000;                // how much of the conversation goes along, and the room for an answer. A model's thinking has to fit in it too, so it is wide
  const RESCUE = 'server-side-fallback-2026-07-01';      // lets another Claude answer when the first one's safety check stops a harmless question

  // An error with a kind, and a message that can be shown and read out as it is.
  const fault = (kind, message, more) => Object.assign(new Error(message), { name: 'AIError', kind }, more);

  /* ---------- keys ---------- */
  // A key is often pasted with something around it: quotes, "Bearer", the name of a setting, a line break from an email.
  function clean(key) {
    const bare = t => t.trim().replace(/^["'`\u2018\u2019\u201c\u201d]+|["'`\u2018\u2019\u201c\u201d,;]+$/g, '').trim();
    let k = bare(String(key ?? '').replace(/[\u200b-\u200f\u2060\ufeff]/g, ''));
    k = bare(k.replace(/^(?:export\s+)?[\w-]+\s*[:=]\s*/i, ''));
    return bare(k.replace(/^bearer\s+/i, '')).replace(/\s+/g, '');
  }
  // Which company made this key, or '' when it doesn't show.
  function guess(key) {
    const k = clean(key);
    return /^sk-ant-/i.test(k) ? 'claude' : /^xai-/i.test(k) ? 'grok' : /^sk-(?!or-)/i.test(k) ? 'gpt' : '';
  }
  // The key and its company, or an error that says what is wrong with them. A key is never tried out on another company.
  function checked(provider, key) {
    const k = clean(key), who = PROVIDERS[provider], owner = guess(k);
    if (!who) throw fault('key', 'Choose which company the key belongs to.');
    if (!/^[\x21-\x7e]{8,500}$/.test(k)) throw fault('key', 'That doesn\u2019t look like an API key. Copy the whole key and paste it again.');
    if (owner && owner !== provider) throw fault('key', `That is a key for ${PROVIDERS[owner].name}, not for ${who.name}.`);
    return { provider, key: k };
  }

  /* ---------- which model ----------
     The list of each company also holds models for pictures, sound and search. These are rules on how the names are built,
     without a single name in them, so that a newer model is found by itself. */
  const OTHER_WORK = /embed|audio|realtime|transcri|tts|speech|voice|imag|video|vision|moderat|guard|search|instruct|code|computer|agent/i;
  const undated = id => id.replace(/-(?:\d{4}-\d\d-\d\d|\d{8}|\d{6}|\d{4})(?=$|-)/, '');
  // [major, minor]: a date such as -0123 is not a version.
  const version = id => { const m = /-(\d{1,3})(?:[.-](\d{1,2})(?!\d))?(?=$|[^\d.])/.exec(undated(id)); return m ? [+m[1], +(m[2] || 0)] : [0, 0]; };
  // The full model first, then the small and quick ones, then what is still being tried out.
  const size = id => /preview|beta|alpha|\bexp/i.test(id) ? 2 : /mini|nano|fast|lite|small|flash/i.test(id) ? 1 : 0;
  const title = (provider, id) => provider === 'gpt' ? provider.toUpperCase() + id.slice(provider.length).replace(/-(?=[a-z])/g, ' ') : id.replace(/-/g, ' ').replace(/(^| )([a-z])/g, (_, gap, c) => gap + c.toUpperCase());
  // [{ id, name, made, effort, room, rescue }] of the models you can talk to, the best default first.
  function rank(provider, list) {
    const all = (Array.isArray(list) ? list : []).filter(m => m && typeof m.id === 'string' && !OTHER_WORK.test(m.id));
    if (provider === 'claude') {
      const found = all.map(m => ({
        id: m.id, name: m.display_name || title(provider, m.id), made: Date.parse(m.created_at) || 0, room: m.max_tokens || 0,
        effort: !!m.capabilities?.effort?.supported && m.capabilities.effort.low?.supported !== false, rescue: !!m.allowed_fallback_models?.length,
      })).sort((a, b) => b.made - a.made);
      // What is meant for everything keeps coming out in new versions. So the family with the most versions gives the default, and of two equals the newest one.
      const family = m => m.name.replace(/\([^)]*\)|[\d.]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase(), versions = m => new Set(found.filter(x => family(x) === family(m)).map(x => x.name)).size;
      const best = found.reduce((a, b) => a && versions(a) >= versions(b) ? a : b, null);      // the newest comes first, so it also wins from its equals
      return found.filter(m => m === best).concat(found.filter(m => m !== best));
    }
    const kept = new Map();
    for (const m of all) {
      if (!m.id.startsWith(provider + '-') || (provider === 'gpt' && /-pro\b/.test(m.id))) continue;      // those only answer in another way
      // The same model is often listed twice, with and without a date. Without is the one that keeps working.
      const alias = undated(m.id), was = kept.get(alias);
      if (!was || (was.id !== alias && (m.id === alias || (m.created || 0) > was.made))) kept.set(alias, { id: m.id, name: title(provider, m.id), made: m.created || 0 });
    }
    const bare = m => /^[a-z]+-\d+(?:[.-]\d{1,2})?$/i.test(undated(m.id));
    return [...kept.values()].sort((a, b) => {
      const [x, y] = [version(a.id), version(b.id)];
      return size(a.id) - size(b.id) || y[0] - x[0] || bare(b) - bare(a) || b.made - a.made || y[1] - x[1] || a.id.length - b.id.length;
    });
  }
  // The model that turns speech into text, or ''.
  function ears(list) {
    const quick = id => /mini|nano|lite|small/i.test(id);      // the full one makes fewer mistakes, and a question is short
    return (Array.isArray(list) ? list : []).filter(m => /transcri/i.test(m?.id) && !/realtime|diari[sz]e/i.test(m.id))
      .sort((a, b) => quick(a.id) - quick(b.id) || undated(a.id).length - undated(b.id).length || a.id.length - b.id.length || (b.created || 0) - (a.created || 0))[0]?.id || '';
  }

  /* ---------- the conversation ----------
     Every company wants the same: it starts with you, it ends with you, and you take turns. */
  const sound = text => String(text ?? '').replace(/\p{Cs}/gu, '\ufffd').trim();      // half an emoji makes the whole request invalid
  function turns(messages) {
    const list = [];
    for (const m of Array.isArray(messages) ? messages : []) {
      const role = m?.role === 'assistant' ? 'assistant' : 'user', content = sound(m?.text ?? m?.content), last = list[list.length - 1];
      if (!content) continue;
      if (last?.role === role) last.content += '\n\n' + content; else list.push({ role, content });
    }
    while (list.length && list[list.length - 1].role !== 'user') list.pop();
    const recent = list.slice(-TURNS); while (recent.length && recent[0].role !== 'user') recent.shift();
    return recent;
  }

  /* ---------- an answer that arrives bit by bit ----------
     Server-sent events. The network cuts them anywhere, also in the middle of a letter or a line end. */
  function sse(onEvent) {
    const decoder = new TextDecoder(); let rest = '', name = '', data = [];
    const line = l => {
      if (!l) { if (data.length) onEvent({ event: name || 'message', data: data.join('\n') }); name = ''; data = []; return; }
      const i = l.indexOf(':'), field = i < 0 ? l : l.slice(0, i), value = i < 0 ? '' : l.slice(i + 1).replace(/^ /, '');
      if (field === 'data') data.push(value); else if (field === 'event') name = value;      // no field: a comment, sent to keep the line open
    };
    const feed = (text, last) => {
      rest += text; let from = 0;
      for (const m of rest.matchAll(/\r\n|\r|\n/g)) {
        if (m[0] === '\r' && m.index === rest.length - 1 && !last) break;      // the other half of this line end may still come
        line(rest.slice(from, m.index)); from = m.index + m[0].length;
      }
      rest = rest.slice(from);
      if (last) { if (rest) line(rest); rest = ''; line(''); }
    };
    return { push: bytes => feed(typeof bytes === 'string' ? bytes : decoder.decode(bytes, { stream: true })), end: () => feed(decoder.decode(), true) };
  }

  /* ---------- what went wrong ---------- */
  const STATUS = { invalid_request_error: 400, authentication_error: 401, billing_error: 402, permission_error: 403, not_found_error: 404, request_too_large: 413, rate_limit_error: 429, rate_limit_exceeded: 429, insufficient_quota: 429, overloaded_error: 529, timeout_error: 504 };
  // Turns what a company answers into one of our own errors. Its own words can repeat part of the key, so they are only used to see what is wrong.
  function trouble(provider, status, body, headers) {
    const who = PROVIDERS[provider].name, err = body?.error && typeof body.error === 'object' ? body.error : {};
    const says = [typeof body?.error === 'string' && body.error, err.message, err.type, err.code, err.details?.error_code, body?.code, body?.message].filter(x => typeof x === 'string').join(' ').toLowerCase();
    if (status === 402 || /insufficient_quota|exceeded your current quota|credit balance|spend(ing)?[_ ]limit|(out of|no|any|more|used all available) credits|billing_/.test(says))
      return fault('credit', `The ${who} account behind this key has no credit left, or has reached its spending limit. Top it up at the company, then ask me again.`);
    if (status === 401 || /(incorrect|invalid|missing) (x-)?api[- ]?key/.test(says)) return fault('key', `${who} doesn\u2019t accept this key. Check it in the settings, or make a new one.`);
    if (/content[_ ](policy|filter)|usage (policy|policies|guidelines)|safety (check|system|reasons|policy)/.test(says)) return fault('refused', `${who} declined to answer that one.`);
    if (status === 403) return fault('key', `${who} doesn\u2019t let this key do that. Check what the key is allowed to do, or make a new one.`);
    if (status === 413 || /too long|too large|context[_ ]length|context window/.test(says)) return fault('other', 'That is too much text for one question. Ask it a bit shorter.');
    if (status === 404) return fault('other', `${who} no longer offers the model you picked. Choose another one in the settings.`, { gone: true });
    // Only what passes by itself is worth a second try.
    const asked = headers?.get?.('retry-after') || NaN, wait = isNaN(asked) ? Date.parse(asked) - Date.now() : asked * 1e3;      // in seconds, or a date
    const again = headers?.get?.('x-should-retry') !== 'false' && !(wait > PATIENCE), more = { again, wait: isNaN(wait) ? PAUSE : Math.max(0, wait) };
    const when = !(wait > 0) ? 'in a minute' : wait < 90e3 ? `in about ${Math.ceil(wait / 1e3)} seconds` : wait < 90 * 60e3 ? `in about ${Math.ceil(wait / 60e3)} minutes` : 'later today';
    if (status === 429) return fault('limit', `${who} gets more questions from this key than it allows. Try again ${when}.`, more);
    if (status === 408 || status >= 500) return fault('busy', `${who} is too busy to answer right now. Try again ${when}.`, more);
    return fault('other', `${who} could not answer that (error ${status}).`, { odd: /effort|output_config|fallback|beta|extra inputs|not (permitted|supported|allowed)/.test(says) });
  }

  /* ---------- asking ----------
     create() exists for the tests, which bring their own network, storage and clock. The page uses the one made below. */
  function create(env) {
    const w = env || root;
    let known = {};      // what the companies' lists said, per company: { models, ears }

    const slot = () => {
      try { const s = JSON.parse(w.localStorage.getItem(SLOT)); return PROVIDERS[s?.provider] && typeof s.key === 'string' && s.key ? s : null; } catch (e) { return null; }
    };
    const keep = s => {
      try { w.localStorage.setItem(SLOT, JSON.stringify(s)); } catch (e) { throw fault('other', 'This browser doesn\u2019t let the page save the key. Private browsing does that.'); }
    };
    const facts = (provider, model) => { const m = known[provider]?.models.find(m => m.id === model); return m ? { effort: m.effort, room: m.room, rescue: m.rescue } : {}; };

    function saved() {
      const s = slot();
      return s && { provider: s.provider, model: s.model || '', modelName: s.modelName || '', has: true, tail: s.key.length > 12 ? s.key.slice(-4) : '' };
    }
    // Saves a key, or only another model for the key that is there.
    function save({ provider, key, model, modelName } = {}) {
      const old = slot(), k = checked(provider || (key != null && guess(key)) || old?.provider, key ?? old?.key);
      const same = old?.provider === k.provider && old.key === k.key, to = model ?? (same ? old.model : '');
      keep({ ...(same && old.model === to && old), ...k, model: to, modelName: modelName ?? (same && old.model === to ? old.modelName : ''), ears: known[k.provider]?.ears || (same && old.ears) || '', ...facts(k.provider, to) });
      return saved();
    }
    function forget() { known = {}; try { w.localStorage.removeItem(SLOT); } catch (e) {} }
    // An answer takes a while, and by then the key it was asked with may be removed or replaced. What it said is only written down for that same key.
    const still = who => { const now = slot(); return now && now.provider === who.provider && now.key === who.key ? now : null; };
    const note = (who, more) => { const now = still(who); if (now) try { keep({ ...now, ...more }); } catch (e) {} };

    // The page only gets a TypeError when a request fails, whether the internet is gone or the company doesn't answer web pages.
    // A look at the same company without the key tells them apart.
    async function unreachable(provider, started) {
      const { name, host } = PROVIDERS[provider];
      if (w.navigator?.onLine === false) return fault('offline', `There is no internet connection right now, so I can\u2019t ask ${name}.`);
      if (started) return fault('offline', `The connection with ${name} broke off in the middle of the answer.`);
      let timer;
      try {
        await Promise.race([w.fetch('https://' + host + '/', { mode: 'no-cors', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' }), new Promise((_, no) => { timer = w.setTimeout(() => no(new Error('slow')), 6e3); })]);
      } catch (e) { return fault('offline', `I can\u2019t reach ${name}. Check the internet connection.`); }
      finally { w.clearTimeout(timer); }
      return fault('blocked', `${name} may not take questions straight from a web page. Use a key from another company in the settings, or let me copy the question and open ${name}.`);
    }

    // One request. The address is always the company's own, so a key can't end up anywhere else.
    async function call({ provider, key }, path, { body, headers, signal, eat }) {
      const { name, host } = PROVIDERS[provider], ctl = new AbortController(); let why = '', idle, started = false;
      const stop = reason => { why ||= reason; ctl.abort(); }, quit = () => stop('stopped');
      const alive = () => { w.clearTimeout(idle); idle = w.setTimeout(() => stop('slow'), SILENCE); };
      if (signal?.aborted) throw fault('stopped', 'Stopped.');
      const total = w.setTimeout(() => stop('slow'), LONGEST), halted = new Promise((_, no) => ctl.signal.addEventListener('abort', () => no(new Error('halted')), { once: true }));
      halted.catch(() => {});
      signal?.addEventListener('abort', quit, { once: true }); alive();
      try {
        const work = (async () => {
          const res = await w.fetch('https://' + host + '/v1/' + path, {
            method: body ? 'POST' : 'GET', body, signal: ctl.signal, redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
            headers: { ...(provider === 'claude' ? { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' } : { Authorization: 'Bearer ' + key }), ...(typeof body === 'string' && { 'content-type': 'application/json' }), ...headers },
          });
          alive();
          if (!res.ok) { let said = null; try { said = JSON.parse(await res.text()); } catch (e) {} throw trouble(provider, res.status, said, res.headers); }
          started = true;
          return eat(res, alive, () => !why);
        })();
        work.catch(() => {});      // when it was stopped, nobody is waiting for this any more
        return await Promise.race([work, halted]);
      } catch (e) {
        if (why === 'stopped') throw fault('stopped', 'Stopped.');
        if (why === 'slow') throw fault('busy', `${name} takes too long to answer. Try again in a moment.`);
        throw e?.kind ? e : e instanceof SyntaxError ? fault('other', `${name} sent an answer I can\u2019t read. Try again.`) : await unreachable(provider, started);
      } finally { w.clearTimeout(idle); w.clearTimeout(total); signal?.removeEventListener('abort', quit); ctl.abort(); }      // also hangs up when the answer had an error in it
    }
    // The same, with a second try when the company was only busy. fresh() says if nothing of an answer has arrived yet.
    async function send(who, path, options, fresh = () => true) {
      try { return await call(who, path, options); } catch (e) {
        if (!e.again || !fresh()) throw e;
        await rest(e.wait, options.signal);
        return call(who, path, options);
      }
    }
    const rest = (ms, signal) => new Promise((yes, no) => {
      const quit = () => { w.clearTimeout(timer); no(fault('stopped', 'Stopped.')); }, timer = w.setTimeout(() => { signal?.removeEventListener('abort', quit); yes(); }, ms);
      if (signal?.aborted) quit(); else signal?.addEventListener('abort', quit, { once: true });
    });
    const json = async res => JSON.parse(await res.text());

    // The models you can talk to with this key (or the saved one), the best default first.
    async function models({ provider, key } = {}) {
      const who = key != null ? checked(provider || guess(key), key) : slot();
      if (!who) throw noKey();
      const claude = who.provider === 'claude', list = headers => send(who, claude ? 'models?limit=100' : 'models', { eat: json, headers }); let data;
      try { ({ data } = await list(claude ? { 'anthropic-beta': RESCUE } : {})); }      // with this header the list also says which models have a stand-in
      catch (e) { if (!claude || e.kind !== 'other') throw e; ({ data } = await list({})); }
      known[who.provider] = { models: rank(who.provider, data), ears: ears(data) };
      const now = still(who); if (now?.model) note(who, facts(now.provider, now.model));
      return known[who.provider].models.map(({ id, name }) => ({ id, name }));
    }
    const noKey = () => fault('key', 'There is no AI key on this device yet. You can add one in the settings.');

    // Asks the saved AI, and hands over the answer while it is still being written.
    async function ask({ system, messages, onText, signal } = {}) {
      let s = slot(), text = '', bare = false, moved = false; if (!s) throw noKey();
      const list = turns(messages), rules = sound(system); if (!list.length) throw fault('other', 'There is no question to ask.');
      const newest = async () => {
        const [best] = await models(); if (!best) throw fault('other', `${PROVIDERS[s.provider].name} has no model that can answer questions with this key.`);
        if (!still(s)) throw noKey();
        save({ model: best.id, modelName: best.name }); s = slot();
      };
      if (signal?.aborted) throw fault('stopped', 'Stopped.');
      if (!s.model) await newest();
      const more = chunk => {
        if (typeof chunk !== 'string' || !chunk) return;
        text += chunk; try { onText?.(chunk, text); } catch (e) { (w.console || console).warn(e); }      // a fault in the page doesn't cost you the answer
      };
      for (;;) {
        const claude = s.provider === 'claude', extras = claude && !bare && s.bare !== s.model && (s.effort || s.rescue), name = PROVIDERS[s.provider].name;
        const body = claude ? {
          model: s.model, max_tokens: Math.min(ROOM, s.room || ROOM), stream: true, ...(rules && { system: rules }), messages: list,
          ...(extras && s.effort && { output_config: { effort: 'low' } }), ...(extras && s.rescue && { fallbacks: 'default' }),      // low effort: in a conversation a quick answer is worth more than a deep one
        } : { model: s.model, stream: true, messages: [...(rules ? [{ role: 'system', content: rules }] : []), ...list] };
        try {
          const stopped = await send(s, claude ? 'messages' : 'chat/completions', {
            body: JSON.stringify(body), signal, headers: extras && s.rescue ? { 'anthropic-beta': RESCUE } : {}, eat: (res, alive, going) => (claude ? hearClaude : hearOpen)(res, alive, c => { if (going()) more(c); }, s.provider),
          }, () => !text);
          if (bare && s.bare !== s.model) note(s, { bare: s.model });
          if (!text.trim() && stopped === 'refused') throw fault('refused', `${name} declined to answer that one.`);
          if (!text.trim()) throw fault('other', stopped === 'length' ? `${name} was still thinking when it ran out of room. Ask it a bit simpler.` : `${name} gave an empty answer. Ask it again.`);
          return { text: text.trim(), stopped };
        } catch (e) {
          if (!text && e.odd && extras) { bare = true; continue; }                    // this model doesn't take one of the extras: ask it without them
          if (!text && e.gone && !moved) { moved = true; const was = s.model; await newest(); if (s.model !== was) continue; }      // models retire. The best one of today takes over
          if (text) e.text = text.trim();                                             // what did arrive, for who wants to keep it
          throw e;
        }
      }
    }
    // Reads the events until the answer is complete. each() gives back true when it is.
    async function read(res, alive, each) {
      let done = false; const events = sse(e => { if (!done) done = !!each(e); }), reader = res.body?.getReader?.();
      if (!reader) { events.push(await res.text()); events.end(); return; }
      while (!done) { const bit = await reader.read(); if (bit.done) { events.end(); break; } alive(); events.push(bit.value); }
      if (done) reader.cancel().catch(() => {});
    }
    const parsed = data => { try { return JSON.parse(data); } catch (e) { return null; } };
    const cut = provider => fault('busy', `The answer from ${PROVIDERS[provider].name} broke off. Try again.`, { again: true, wait: PAUSE });
    async function hearClaude(res, alive, more, provider) {
      let why = '';
      await read(res, alive, e => {
        const d = parsed(e.data); if (!d) return;
        if (d.type === 'error') throw trouble(provider, STATUS[d.error?.type] || 500, d);
        if (d.type === 'content_block_start' && d.content_block?.type === 'text') more(d.content_block.text);
        if (d.type === 'content_block_delta' && d.delta?.type === 'text_delta') more(d.delta.text);
        if (d.type === 'message_delta' && d.delta?.stop_reason) why = d.delta.stop_reason;
        return d.type === 'message_stop';
      });
      if (!why) throw cut(provider);
      return why === 'refusal' ? 'refused' : why === 'max_tokens' || why === 'model_context_window_exceeded' ? 'length' : 'end';
    }
    // Grok and ChatGPT speak the same language.
    async function hearOpen(res, alive, more, provider) {
      let why = '', no = false;
      await read(res, alive, e => {
        if (e.data.trim() === '[DONE]') return true;
        const d = parsed(e.data), c = d?.choices?.[0]; if (d?.error) throw trouble(provider, STATUS[d.error.type] || STATUS[d.error.code] || 500, d);
        if (!c) return;
        more(c.delta?.content); if (c.delta?.refusal) { no = true; more(c.delta.refusal); }
        if (c.finish_reason) why = c.finish_reason;
      });
      if (!why) throw cut(provider);
      return no || why === 'content_filter' ? 'refused' : why === 'length' ? 'length' : 'end';
    }

    /* ---------- speech into text ---------- */
    const canTranscribe = () => { const s = slot(); return !!s && PROVIDERS[s.provider].speech; };
    async function transcribe(blob, { signal } = {}) {
      const s = slot(); if (!s) throw noKey();
      const { name, speech } = PROVIDERS[s.provider]; if (!speech) throw fault('other', `${name} can\u2019t turn speech into text. Type your question, or use a key for Grok or ChatGPT.`);
      if (!blob?.size) return '';
      const form = new FormData(), kind = /mp4|m4a|aac/.test(blob.type) ? 'mp4' : (/ogg|wav|mpeg|mp3/.exec(blob.type)?.[0] || 'webm').replace('mpeg', 'mp3');
      if (s.provider === 'gpt') {
        if (!s.ears) { await models(); if (!still(s)) throw noKey(); s.ears = known.gpt.ears; if (!s.ears) throw fault('other', `${name} has no model that turns speech into text with this key.`); note(s, { ears: s.ears }); }
        form.append('model', s.ears);
      }
      form.append('language', 'en');
      form.append('file', blob, 'speech.' + kind);      // last: Grok only looks at what comes before the recording
      try { return String((await send(s, s.provider === 'grok' ? 'stt' : 'audio/transcriptions', { body: form, signal, eat: json })).text ?? '').trim(); }
      catch (e) { if (e.gone && s.provider === 'gpt') note(s, { ears: '' }); throw e; }      // look for another one next time
    }

    return { PROVIDERS, saved, save, forget, models, ask, canTranscribe, transcribe, guess };
  }

  const AI = Object.assign(create(), { create, clean, rank, ears, turns, sse });
  if (typeof module === 'object' && module.exports) module.exports = AI; else root.AI = AI;
})(globalThis);
