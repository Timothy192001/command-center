// Opens the real page in a browser and uses it the way you would: on a phone and on a computer, at
// /command-center/ (GitHub Pages) and at / (any other host).
//   node tests/smoke.cjs            everything
//   node tests/smoke.cjs export     only the checks with "export" in their name
//   node tests/smoke.cjs 1/3        a third of them, so that three of these can run at the same time (2/3 and 3/3 are the rest)
// Nothing leaves this machine. A small server stands in for the site, GitHub, the weather and the AI
// sites, and a request to any other address is a failure.
process.env.TZ = 'America/Chicago';      // where the pages in here are as well: which projects are current depends on what day it is
const assert = require('node:assert/strict'), crypto = require('node:crypto'), fs = require('node:fs'), https = require('node:https');
const os = require('node:os'), path = require('node:path');
const { execSync, spawnSync } = require('node:child_process');
const Board = require('../board.js'), Crew = require('../crew.js'), Jarvis = require('../jarvis.js');
const { chromium, expect: patient } = (() => {
  const from = where => ({ ...require(where), ...require(where + '/test') });
  try { return from('playwright'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
  try { return from(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')); } catch (e) {}
  console.error('This needs Playwright, a program that drives a browser. It is not part of this repository. Get it once with:\n  npm install -g playwright\n  npx playwright install chromium');
  process.exit(1);
})();
// The 3D is drawn without a graphics card here, by several browsers at once, so now and then a page needs a while to answer.
const SLOW = 30e3, expect = patient.configure({ timeout: SLOW });

const ROOT = path.join(__dirname, '..'), TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-smoke-')), KEY = 'command-center.v2';
const file = name => fs.readFileSync(path.join(ROOT, name), 'utf8');
const copy = x => JSON.parse(JSON.stringify(x));
const text = board => typeof board === 'string' ? board : JSON.stringify(board, null, 2) + '\n';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const AGENT = { jarvis: 'grok', chatgpt: 'gpt', claude: 'claude' };                             // queue -> its name on the page
const SITE = { grok: 'grok.com/', gpt: 'chatgpt.com/', claude: 'claude.ai/new' };               // and where that opens

/* ---------- boards ----------
   REAL is the file in this repository. The checks work out what to expect from it, so it can change.
   Anything that needs a particular situation uses the small made-up board. */
const REAL = JSON.parse(file('projects.json'));
// Counted from today, because the page opens with the projects of the last four days.
const daysAgo = n => { const d = new Date(); return Board.today(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n)); };
const project = (id, more) => ({
  id, name: id[0].toUpperCase() + id.slice(1), status: 'In Progress', owners: [], next: '', blocker: '', notes: '',
  steps: [], progress: null, repo: '', updated: daysAgo(1), ...more,
});
const task = (id, status = 'queued') => ({ id, project: 'rocket', title: 'Title of ' + id, prompt: `The whole prompt of ${id},\nwith a second line.`, status });
const SMALL = {
  schema: 1, name: 'Test board', updated: daysAgo(1), updatedBy: 'ChatGPT', howToUpdate: ['Edit this file.'],
  projects: [
    project('rocket', {
      owners: ['ChatGPT', 'Claude Max'], next: 'Paint the fins', notes: 'Second try.', repo: 'somebody/rocket',
      steps: [{ text: 'Design', done: true }, { text: 'Build', done: false }, { text: 'Fly', done: false }],
    }),
    project('garden', { status: 'Active', owners: ['Timothy'], next: 'Buy seeds', progress: 40, repo: 'https://example.com/garden' }),
    project('band', { name: 'Band & "friends"', status: 'Blocked', owners: ['Timothy', 'Astro'], next: 'Book a room', blocker: 'No drummer yet' }),
    project('podcast', { status: 'Automated', owners: ['Grok'], progress: 100 }),
    project('novel', { status: 'Queued', owners: ['Jarvis', 'Claude Max'], progress: 0 }),
    project('attic', { status: 'Paused', owners: ['Uncle Bob'] }),
  ],
  queues: { jarvis: [task('j1'), task('j2')], chatgpt: [task('g1'), task('g2', 'done')], claude: [task('c1', 'working'), task('c2'), task('c3')] },
};
// With two that nobody has touched for more than four days, and two that are completed. The regatta is still current.
const AGED = { ...SMALL, projects: [...SMALL.projects,
  project('cabin', { status: 'Automated', owners: ['Claude Max'], next: 'Fell a tree', updated: daysAgo(5) }),
  project('museum', { status: 'Completed', owners: ['ChatGPT'], updated: daysAgo(60) }),
  project('regatta', { status: 'Active', owners: ['Jarvis'], updated: daysAgo(4), steps: [{ text: 'Sail', done: true }, { text: 'Win', done: true }] }),
] };
const MIXED = { ...AGED, projects: [...AGED.projects, ...REAL.projects.filter(p => !AGED.projects.some(s => s.id === p.id))] };
// The same world the page works out from a board, before anything is changed on the device.
const worldOf = board => { const shared = Board.read(board), queues = Object.fromEntries(Board.QUEUES.map(k => [k, Board.syncTasks([], shared.queues[k])])); return { shared, projects: Crew.projects({ shared, mine: Board.blank(), queues }), queues }; };
const having = (id, fields, board = SMALL) => { board = copy(board); Object.assign(board.projects.find(p => p.id === id), fields); return board; };

/* ---------- the outside world ----------
   Every address leads to this one server. Playwright's own way to fake answers (context.route) switches
   the browser's cache off, and the cache is exactly what the "next visit" checks are about. */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2' };
const days = [0, 1, 2, 3, 4, 5].map(n => `2026-12-${21 + n}`);
const FORECAST = {
  current: { temperature_2m: 71.4, apparent_temperature: 70, relative_humidity_2m: 40, weather_code: 2, wind_speed_10m: 5, wind_direction_10m: 200 },
  daily: { time: days, weather_code: days.map(() => 0), temperature_2m_max: days.map(() => 75), temperature_2m_min: days.map(() => 55) },
};
const WEATHER = 'api.open-meteo.com/v1/forecast', KEY_HOST = 'api.anthropic.com', AI_KEY = 'sk-ant-this-is-not-a-real-key-7Q2x';
const OUTSIDE = {
  [WEATHER]: FORECAST,
  'geocoding-api.open-meteo.com/v1/search': { results: [{ name: 'Testville', admin1: 'Texas', latitude: 30, longitude: -97 }] },
  'api.bigdatacloud.net/data/reverse-geocode-client': { city: 'Testville', principalSubdivisionCode: 'US-TX' },
  'get.geojs.io/v1/ip/geo.json': { city: 'Testville', region: 'Texas', latitude: '30', longitude: '-97' },
  'ipapi.co/json/': { city: 'Testville', region_code: 'TX', latitude: 30, longitude: -97 },
};
class World {
  constructor(base, identity) {
    this.base = new URL(base);
    this.server = https.createServer(identity, (req, res) => this.answer(req, res)).on('connection', s => this.down && s.destroy());
  }
  // board: what GitHub has. site: files that differ from this folder, as text, or as a number for an error page.
  // github: 'on', 'off' (cannot be reached), 'silent' (never answers) or 'limited' (too many questions from this address).
  // font: 'on' or 'silent'. down: no internet at all. outside: answers that differ from OUTSIDE.
  // ai: what the company your key belongs to answers (at KEY_HOST), or a number for an error. aiAsked: what it was sent. aiTakes: how long it thinks.
  // slow: how long a file of the site takes, in milliseconds. A list is for one request each, and after that it is quick again.
  reset(board) { Object.assign(this, { board, site: {}, github: 'on', font: 'on', down: false, outside: {}, asked: [], strangers: [], missing: [], ai: '', aiAsked: [], aiTakes: 0, slow: {} }); }
  unplug() { this.down = true; this.server.closeAllConnections(); }

  answer(req, res) {
    const url = new URL(req.url, 'https://' + req.headers.host), at = url.hostname + url.pathname; this.asked.push(at);
    const send = (body, type = '.json', headers = {}, status = 200) => {
      res.writeHead(status, { 'Content-Type': TYPES[type] || 'text/plain; charset=utf-8', ...headers }); res.end(body);
    };
    const open = { 'Access-Control-Allow-Origin': '*' };
    if (url.origin === this.base.origin) return this.page(url, req, send);
    if (OUTSIDE[at]) return send(JSON.stringify(this.outside[at] || OUTSIDE[at]), '.json', open);
    if (url.hostname === KEY_HOST && this.ai) return this.company(req, res, url.pathname, send);
    if (Object.values(SITE).includes(at) || /^(grok\.com|chatgpt\.com|claude\.ai)\/favicon\.ico$/.test(at)) return send('<title>AI</title>', '.html');
    const api = at === 'api.github.com/repos/Timothy192001/command-center/contents/projects.json';
    const mirror = at === 'raw.githubusercontent.com/Timothy192001/command-center/main/projects.json';
    if (!api && !mirror) { this.strangers.push(url.href); return send('', '.html', open, 500); }
    if (this.github === 'off') return req.socket.destroy();
    if (this.github === 'silent') return;
    if (mirror) return send(text(this.board), '.txt', { ...open, 'Cache-Control': 'max-age=300' });
    if (this.github === 'limited') return send('{"message":"API rate limit exceeded"}', '.json', open, 403);
    const content = Buffer.from(text(this.board)).toString('base64').replace(/.{60}/g, '$&\n');
    send(JSON.stringify({ name: 'projects.json', encoding: 'base64', content }), '.json', { ...open, 'Cache-Control': 'public, max-age=60, s-maxage=60' });
  }
  // The company an AI key belongs to. The browser first asks it whether a page may call it at all, and an answer arrives word by word.
  company(req, res, at, send) {
    const open = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '*' };
    if (req.method === 'OPTIONS') return send(undefined, '.json', open, 204);
    let body = '';
    req.on('data', part => { body += part; }).on('end', async () => {
      this.aiAsked.push({ at, key: req.headers['x-api-key'], body }); await sleep(this.aiTakes);
      if (typeof this.ai === 'number') return send('{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}', '.json', open, this.ai);
      if (req.method === 'GET') return send(JSON.stringify({ data: ['Large', 'Small'].map(n => ({ type: 'model', id: 'test-' + n.toLowerCase(), display_name: 'Test ' + n, created_at: '2026-01-01T00:00:00Z' })), has_more: false }), '.json', open);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', ...open });
      const event = (type, more) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`);
      event('message_start', { message: { id: 'm1', type: 'message', role: 'assistant', content: [], stop_reason: null, usage: {} } });
      event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      for (const text of this.ai.match(/\S+\s*/g)) event('content_block_delta', { index: 0, delta: { type: 'text_delta', text } });
      event('content_block_stop', { index: 0 });
      event('message_delta', { delta: { stop_reason: 'end_turn' }, usage: {} });
      event('message_stop'); res.end();
    });
  }
  // The site itself, with the headers GitHub Pages sends: a browser may use its own copy for ten minutes without asking.
  page(url, req, send) {
    const name = url.pathname.startsWith(this.base.pathname) ? decodeURIComponent(url.pathname.slice(this.base.pathname.length)) || 'index.html' : '../';
    let body = this.site[name] ?? (name === 'projects.json' ? text(this.board) : undefined);
    if (name.endsWith('.woff2') && this.font === 'silent') return;
    if (body === undefined && !name.includes('..')) try { body = fs.readFileSync(path.join(ROOT, name)); } catch (e) {}
    if (body === undefined) { this.missing.push(url.pathname); return send('Not found', '.html', {}, 404); }
    if (typeof body === 'number') return send('Try again later', '.html', {}, body);
    const ETag = `"${crypto.createHash('md5').update(body).digest('hex')}"`, same = req.headers['if-none-match'] === ETag, slow = this.slow[name];
    setTimeout(() => send(same ? undefined : body, path.extname(name), { 'Cache-Control': 'max-age=600', ETag }, same ? 304 : 200), (Array.isArray(slow) ? slow.shift() : slow) || 0);
  }
}
// The server's certificate, made for this run only. The browser is told to accept this one and no other.
function identity() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const der = (tag, ...parts) => {
    const b = Buffer.concat(parts), n = b.length;
    return Buffer.concat([Buffer.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), b]);
  };
  const oid = hex => der(6, Buffer.from(hex, 'hex')), seq = (...parts) => der(0x30, ...parts);
  const date = days => der(0x17, Buffer.from(new Date(Date.now() + days * 864e5).toISOString().replace(/^..|[-:T]|\.\d+/g, '')));
  const algorithm = seq(oid('2a8648ce3d040302')), name = seq(der(0x31, seq(oid('550403'), der(0x0c, Buffer.from('tests')))));
  const pub = publicKey.export({ type: 'spki', format: 'der' });
  const body = seq(der(0xa0, der(2, Buffer.from([2]))), der(2, Buffer.from([1])), algorithm, name, seq(date(-1), date(1)), name, pub);
  const cert = seq(body, algorithm, der(3, Buffer.from([0]), crypto.sign('sha256', body, privateKey)));
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64')}\n-----END CERTIFICATE-----`,
    pin: crypto.createHash('sha256').update(pub).digest('base64'),
  };
}

/* ---------- one visitor ---------- */
const DEVICES = {
  phone: {
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    geolocation: { latitude: 30, longitude: -97 }, permissions: ['geolocation', 'clipboard-read', 'clipboard-write'],
  },
  computer: { viewport: { width: 1400, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] },      // and it may not know where it is
};
class Visitor {
  constructor(world, browser, device) { Object.assign(this, { world, browser, device, phone: device === 'phone', trouble: [] }); }
  // A new browser profile: nothing saved, nothing cached. `saved` is what an earlier version left on the device.
  async arrive({ saved, motion, ...more } = {}) {
    const { origin } = this.world.base, local = saved && [{ name: KEY, value: JSON.stringify(saved) }];
    this.context = await this.browser.newContext({
      ...DEVICES[this.device], locale: 'en-US', timezoneId: 'America/Chicago', reducedMotion: motion ? 'no-preference' : 'reduce', acceptDownloads: true,
      storageState: { cookies: [], origins: local ? [{ origin, localStorage: local }] : [] }, ...more,
    });
    this.context.setDefaultTimeout(SLOW);
    this.context.on('console', m => m.type() === 'error' && this.trouble.push('error in the console: ' + m.text()));
    this.context.on('weberror', e => this.trouble.push('error on the page: ' + (e.error().stack || e.error().message)));
    const lost = (r, why) => r.url().startsWith(origin) && why !== 'net::ERR_ABORTED' && this.trouble.push(`could not load ${r.url()}: ${why}`);
    this.context.on('requestfailed', r => lost(r, r.failure()?.errorText));
    this.context.on('response', r => r.status() >= 400 && lost(r, r.status()));
    this.page = await this.context.newPage(); return this;
  }
  $(selector, that) { return this.page.locator(selector, that); }
  press(what) { what = typeof what === 'string' ? this.$(what) : what; return this.phone ? what.tap() : what.click(); }
  // A visit from a bookmark, and a reload. Both wait for the board; `from` is where it has to come from this time.
  // at: where the bookmark leads. Most checks are about the projects page; '' is the front screen.
  async open(from = 'GitHub', at = '#projects') {
    const since = Date.now();
    await this.page.goto('about:blank');
    await this.page.goto(this.world.base.href + at);
    await this.ready(from, since);
  }
  // To another page, with the bar under your thumb or the tabs at the top.
  async go(page) { await this.press(`${!this.phone ? '#tabs' : '#nav'} [data-goto="${page}"]`); await this.on(page); }
  async on(page) {
    await expect(this.$('main')).toHaveAttribute('data-page', page);
    await expect.poll(() => this.page.evaluate(() => [...document.querySelectorAll('.page')].filter(p => !p.inert).map(p => p.dataset.page)), { message: 'only this page can be reached' }).toEqual([page]);
  }
  // A finger that slides quickly over what is there. It does not wait for the page, however busy that is.
  async swipe(selector, dx) {
    const box = await this.$(selector).boundingBox(), y = box.y + box.height / 2, from = box.x + (box.width - dx) / 2, cdp = await this.context.newCDPSession(this.page), sent = [];
    const touch = (type, x) => sent.push(cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }));
    touch('touchStart', from);
    for (let i = 1; i <= 8; i++) { await sleep(12); touch('touchMove', from + dx * i / 8); }
    await sleep(12); touch('touchEnd');
    await Promise.all(sent); await cdp.detach();
  }
  // A device that can't draw in 3D. Checks that have nothing to do with 3D are also much quicker this way.
  no3D() { return this.context.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/.test(type) ? null : get.call(this, type, ...rest); }; }); }
  async reload(from = 'GitHub') { const since = Date.now(); await this.page.reload(); await this.ready(from, since); }
  async ready(from, since) {
    await expect(this.$('#projGrid .proj, #projGrid .pempty [data-pv]').first()).toBeVisible();      // the real board may have nothing from the last four days
    if (from) await this.saved(s => s.board?.from === from && s.board.at >= since);
  }
  // Somebody else changes the board, and the page notices by itself, as it does when the phone gets its signal back.
  async refresh(board) {
    const since = Date.now(); this.world.board = board;
    await this.page.evaluate(() => { dispatchEvent(new Event('online')); });
    await this.saved(s => s.board.at >= since);
  }
  state() { return this.page.evaluate(key => JSON.parse(localStorage.getItem(key)), KEY); }
  // Waits until what is saved on the device is as it should be.
  async saved(test) {
    for (const end = Date.now() + SLOW; ; await sleep(50)) {
      const s = await this.state(); if (s && test(s)) return s;
      if (Date.now() > end) throw new Error('This was not saved on the device: ' + test);
    }
  }
  async installed(timeout = SLOW) {
    const takenOver = () => this.page.evaluate(() => !!navigator.serviceWorker.controller);
    await expect.poll(takenOver, { message: 'the service worker takes over', timeout }).toBe(true);
  }
  // Without the browser's own copies, which last ten minutes: only what the page saved for this counts.
  async goOffline() {
    this.world.unplug();
    await this.context.setOffline(true);
    await (await this.context.newCDPSession(this.page)).send('Network.clearBrowserCache');
  }
  clipboard() { return this.page.bringToFront().then(() => this.page.evaluate(() => navigator.clipboard.readText())); }

  // The projects page opens with the current projects. Checks that are about every project ask for all of them first.
  async list(which) { await this.press(`#projLists [data-pv="${which}"]`); await this.lists(which); }
  async lists(which) { await expect.poll(() => this.$('#projLists [aria-pressed=true]').evaluateAll(lit => lit.map(b => b.dataset.pv)), { message: 'the list on screen' }).toEqual([which]); }
  card(id) { return this.$(`.proj[data-pid="${id}"]`); }
  ids() { return this.$('#projGrid .proj').evaluateAll(list => list.map(c => c.dataset.pid)); }
  async form(id) {
    await this.press(id ? this.card(id).locator('[data-pedit]') : '#projAdd');
    const form = this.card(id).locator('form.pform'); await expect(form).toBeVisible(); return form;
  }
  async fill(form, fields) {
    for (const [name, value] of Object.entries(fields)) {
      const control = form.locator(`[name="${name}"]`);
      if (name === 'status') await control.selectOption(value);
      else if (name !== 'owners') await control.fill(String(value));
      else for (const box of await control.all()) if (await box.isChecked() !== value.includes(await box.getAttribute('value'))) await this.press(box);
    }
  }
  async submit(form) { await this.press(form.locator('[type=submit]')); await expect(form).toHaveCount(0); }
  async removeProject(id) {
    const button = (await this.form(id)).locator('[data-premove]');
    await this.press(button); await this.press(button);      // the first tap only asks if you are sure
    await expect(this.card(id)).toHaveCount(0);
  }
  async change(id, fields) { const form = await this.form(id); await this.fill(form, fields); await this.submit(form); }
  async details(id) {
    const more = this.card(id).locator('details.pmore');
    if (await more.getAttribute('open') === null) await this.press(more.locator('summary'));
    return more;
  }
  // Presses Export and returns the file that comes out.
  async exported() {
    const [download] = await Promise.all([this.page.waitForEvent('download'), this.press('#projExport')]);
    assert.equal(download.suggestedFilename(), 'projects.json');
    const name = path.join(TEMP, crypto.randomUUID() + '.json'); await download.saveAs(name);
    return { name, text: fs.readFileSync(name, 'utf8') };
  }
  // What a card has to say about a project.
  async shows(id, { name, status, next, blocker, progress, link }) {
    const c = this.card(id); if (name !== undefined) await expect(c).toContainText(name);
    if (status !== undefined) await expect(c.locator('.pstat')).toHaveText(status);
    if (next !== undefined) await expect(c.locator('.pnext')).toHaveText(next);
    if (blocker) await expect(c.locator('.pblock')).toHaveText(blocker); else if (blocker === '') await expect(c.locator('.pblock')).toHaveCount(0);
    const bar = c.locator('[role=progressbar]');
    if (progress === null) await expect(bar).not.toHaveAttribute('aria-valuenow'); else if (progress !== undefined) await expect(bar).toHaveAttribute('aria-valuenow', String(progress));
    if (link) await expect(c.locator('a.prepo')).toHaveAttribute('href', link); else if (link === '') await expect(c.locator('a.prepo')).toHaveCount(0);
  }
}

const checks = [], check = (name, options, run = options) => checks.push({ name, run, ...(run === options ? {} : options) });
/* What a check can ask for: board (what GitHub has, SMALL unless it says so), saved and motion (see arrive),
   only ('phone' or 'computer'), and trouble (errors in the console that belong to what it tries out). */

/* ---------- the page ---------- */
check('a first and a second visit load everything without an error', { board: REAL, motion: true }, async t => {
  await t.open();
  await expect(t.$('#wxTemp')).toHaveText('71\u00b0');
  await expect(t.$('#wxCond')).toContainText('Testville, TX');
  await expect(t.$('#projMeta')).not.toBeEmpty();
  const manifest = await t.page.evaluate(async () => {
    const link = document.querySelector('link[rel=manifest]').href, m = await (await fetch(link)).json(), at = u => new URL(u, link).href;
    const icons = await Promise.all(m.icons.map(async i => {
      const img = new Image(); img.src = at(i.src); await img.decode();
      return `${img.naturalWidth}x${img.naturalHeight}` === i.sizes;
    }));
    return { start: at(m.start_url), scope: at(m.scope), display: m.display, icons: icons.length > 1 && icons.every(Boolean) };
  });
  assert.deepEqual(manifest, { start: t.world.base.href, scope: t.world.base.href, display: 'standalone', icons: true });
  assert.ok(await t.page.evaluate(() => document.fonts.load('16px "JetBrains Mono"').then(f => f.length)), 'the letters come with the page');
  await t.installed();
  await t.open();
  await expect(t.$('#wxTemp')).toHaveText('71\u00b0');
  await t.$('#loc').fill('Testville, TX');
  await t.$('#loc').press('Enter');
  await expect(t.$('#wxNote')).toContainText('Set city');
});

check('the next 24 hours of weather are there as a graph, in words and as a table', async t => {
  // Getting warmer for ten hours and then colder, with a shower in the seventh hour. The times are those of London.
  const start = Math.floor(Date.now() / 36e5) * 36e5, hours = Array.from({ length: 48 }, (_, i) => i), name = i => new Date(start + i * 36e5).toLocaleTimeString('en-US', { hour: 'numeric', timeZone: 'America/Chicago' });
  t.world.outside[WEATHER] = { ...FORECAST, utc_offset_seconds: 0, hourly: { time: hours.map(i => new Date(start + i * 36e5).toISOString().slice(0, 16)), temperature_2m: hours.map(i => 70 - Math.abs(i - 10)), weather_code: hours.map(i => i === 6 ? 61 : 2), precipitation_probability: hours.map(i => i === 6 ? 90 : 10) } };
  await t.open();
  const words = t.$('#wxAt'), graph = t.$('#wxGraph'), all = `Next 24 hours: high 70\u00b0 at ${name(10)}, low 57\u00b0 at ${name(23)}. Rain most likely at ${name(6)}, 90%.`;
  await expect(words).toHaveText(all);
  await expect(graph).toHaveAttribute('aria-label', all);
  await expect(graph.locator('rect')).toHaveCount(24);
  await graph.scrollIntoViewIfNeeded();
  const box = await graph.boundingBox(), at = { x: box.width / 2, y: box.height / 2 };
  if (t.phone) await graph.tap({ position: at }); else await graph.hover({ position: at });
  await expect(words).toHaveText(new RegExp(`^(${name(11)}|${name(12)}): (69|68)\u00b0, .+, 10% chance of rain$`));
  await t.press('#weather summary');
  await expect(t.$('#wxHours tr')).toHaveCount(24);
  await expect(t.$('#wxHours tr').nth(6)).toHaveText(new RegExp(`^${name(6)}\\s*66\u00b0.*90%$`));
});

check('letters that never arrive do not keep the page blank, or without a copy for offline use', async t => {
  t.world.font = 'silent';
  await t.page.goto(t.world.base.href, { waitUntil: 'commit' });      // the page never counts as loaded now
  await expect(t.$('#projGrid .proj').first()).toBeVisible({ timeout: 5e3 });
  const painted = () => t.page.evaluate(() => performance.getEntriesByName('first-contentful-paint').length);
  await expect.poll(painted, { message: 'something is painted' }).toBe(1);
  await t.installed(15e3);
});

check('every project is there with its status, progress, next step, blocker and link', { board: MIXED }, async t => {
  await t.open();
  await t.list('all');
  const { projects } = Board.read(MIXED);
  assert.deepEqual(await t.ids(), projects.map(p => p.id));
  for (const p of projects) {
    const done = p.steps.filter(s => s.done).length, progress = p.status === 'Completed' ? 100 : p.steps.length ? Math.round(done / p.steps.length * 100) : p.progress;
    const link = p.repo && (p.repo.includes('://') ? p.repo : 'https://github.com/' + p.repo);
    await t.shows(p.id, { name: p.name, status: p.status, blocker: p.blocker, progress, link, ...(p.next && { next: p.next }) });
    for (const owner of p.owners) await expect(t.card(p.id)).toContainText(owner);
    const more = await t.details(p.id);
    await expect(more).toContainText(p.notes);
    await expect(more.locator('[data-step]')).toHaveCount(p.steps.length);
    await expect(more.locator('[data-step]:checked')).toHaveCount(done);
  }
});

check('every filter, and every pair of filters, shows exactly the right projects in each of the three lists', { board: MIXED }, async t => {
  await t.open();
  const { projects } = worldOf(MIXED), who = { All: /^/, Claude: /claude/i, ChatGPT: /chatgpt|astro/i, Jarvis: /jarvis|grok/i, Timothy: /^timothy/i };
  const ANY = ['All', 'In Progress', 'Blocked', 'Automated', 'Queued'], numbers = where => t.$(`${where} button:not([hidden]) b`).allTextContents();
  for (const [list, of, statuses] of [['all', () => true, ANY], ['current', p => p.current, ANY], ['completed', p => p.completed, ['All']]]) {
    await t.list(list);
    for (const st of statuses) {
      if (list !== 'completed') await t.press(`#projStatus [data-st="${st}"]`);
      const fits = (p, st, ow) => of(p) && (st === 'All' || p.status === st || (st === 'In Progress' && p.status === 'Active')) && (ow === 'All' || p.owners.some(o => who[ow].test(o)));
      for (const ow of Object.keys(who)) {
        await t.press(`#projOwner [data-ow="${ow}"]`);
        await expect.poll(() => t.ids(), { message: `${list}: ${st} + ${ow}` }).toEqual(projects.filter(p => fits(p, st, ow)).map(p => p.id));
        const pressed = t.$('#projStatus:not([hidden]) [aria-pressed=true], #projOwner [aria-pressed=true]');
        assert.deepEqual(await pressed.evaluateAll(list => list.map(b => b.dataset.st || b.dataset.ow)), list === 'completed' ? [ow] : [st, ow]);
      }
      // The number on a filter is what it would show, together with the other one.
      assert.deepEqual(await numbers('#projOwner'), Object.keys(who).map(ow => String(projects.filter(p => fits(p, st, ow)).length)), `${list}: ${st}`);
      await t.press('#projOwner [data-ow="All"]');
    }
  }
  assert.deepEqual(await numbers('#projLists'), [p => p.current, () => true, p => p.completed].map(of => String(projects.filter(of).length)));
});

/* ---------- the three lists of projects ---------- */
check('the projects page opens with what was worked on in the last 4 days, and all or the completed ones are one press away', { board: AGED }, async t => {
  const all = AGED.projects.map(p => p.id), now = all.filter(id => !['cabin', 'museum'].includes(id)), done = ['museum', 'regatta'];
  const shows = async (list, ids) => { await t.lists(list); await expect.poll(() => t.ids()).toEqual(ids); };
  await t.open();
  await shows('current', now);
  assert.deepEqual(await t.$('#projLists button').evaluateAll(list => list.map(b => [...b.childNodes].map(n => n.textContent.trim().toLowerCase()).join(' '))), ['current 7', 'all 9', 'completed 2']);
  await expect(t.$('.polder')).toContainText('2 more weren\u2019t worked on in the last 4 days');
  await t.list('all');
  await shows('all', all);
  await expect(t.$('.polder')).toHaveCount(0);
  await expect(t.$('.pold')).toHaveText([/^last worked on \w+ \d+/, /^last worked on \w+ \d+/]);
  await t.list('completed');
  await shows('completed', done);
  await expect(t.$('#projStatus')).toBeHidden();      // they all have the same one
  await t.shows('museum', { status: 'Completed', progress: 100 });
  await t.list('current');
  await shows('current', now);
  // The line below the last card leads to all of them too. It goes away with that, so you go on at the buttons.
  await t.press('.polder [data-pv]');
  await shows('all', all);
  await expect(t.$('#projLists [data-pv=all]')).toBeFocused();
  await expect(t.$('#projLists [data-pv=all]')).toBeInViewport();
  // The app starts with the current ones, and coming back to it after a while is a start as well. A look at another app is not.
  await t.reload();
  await shows('current', now);
  await t.list('completed');
  const away = minutes => t.page.evaluate(minutes => {
    const real = Date.now, hidden = on => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => on }); document.dispatchEvent(new Event('visibilitychange')); };
    hidden(true); Date.now = () => real() + minutes * 60e3; hidden(false); Date.now = real; delete document.hidden;
  }, minutes);
  await away(5);
  await shows('completed', done);
  await away(31);
  await shows('current', now);
});

check('a list with nothing in it says why, and one press leads on', { board: { ...SMALL, projects: SMALL.projects.map((p, i) => ({ ...p, updated: daysAgo(10 + i) })), queues: {} } }, async t => {
  const ids = SMALL.projects.map(p => p.id), empty = t.$('.pempty'), day = new Date(daysAgo(10) + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  await t.open();
  await expect(empty).toContainText('Nothing worked on in the last 4 days');
  await expect(empty).toContainText('Latest: Rocket, ' + day);
  await expect(t.$('#projFilt')).toBeHidden();      // there is nothing to choose from
  await t.press(empty.locator('button', { hasText: 'Show all 6 projects' }));
  await t.lists('all');
  assert.deepEqual(await t.ids(), ids);
  await t.list('completed');
  await expect(empty).toContainText('Nothing is completed yet');
  // The front screen and the systems say the same, and the projects are still in there.
  await t.go('neural');
  const area = t.$('#dlabels [data-domain="memory-cortex"]');
  await t.press(area);
  await expect(t.$('#shBody .note', { hasText: 'Nothing in the last 4 days.' })).toBeVisible();
  await expect(t.$('#shBody [data-go="project:rocket"]').first()).toBeHidden();
  await t.press(t.$('#shBody .older summary', { hasText: '5 older projects' }));
  await t.press(t.$('#shBody [data-go="project:rocket"]').first());
  await t.on('projects');
  await t.lists('all');
  await expect(t.card('rocket')).toBeInViewport();
  // Somebody works on them again: they are back by themselves.
  await t.list('current');
  await expect(empty).toBeVisible();
  await t.refresh(SMALL);
  await expect.poll(() => t.ids()).toEqual(ids);
  await expect(empty).toHaveCount(0);
});

check('a filter that leaves nothing says so, and offers the older ones or to clear it', { board: AGED }, async t => {
  const empty = t.$('.pempty');
  await t.open();
  await t.press('#projStatus [data-st="Automated"]');
  await t.press('#projOwner [data-ow="Claude"]');
  await expect(empty).toContainText('No Automated projects for Claude in the last 4 days.');
  await t.press(empty.locator('button', { hasText: 'Show 1 project from before' }));
  await t.lists('all');
  assert.deepEqual(await t.ids(), ['cabin']);
  await t.press('#projStatus [data-st="Blocked"]');
  await expect(empty).toContainText('No Blocked projects for Claude.');
  await t.press(empty.locator('button', { hasText: 'Clear the filter' }));
  assert.deepEqual(await t.ids(), AGED.projects.map(p => p.id));
  await t.list('completed');
  await t.press('#projOwner [data-ow="Timothy"]');
  await expect(empty).toContainText('No completed projects for Timothy.');
  await t.press(empty.locator('button', { hasText: 'Clear the filter' }));
  assert.deepEqual(await t.ids(), ['museum', 'regatta']);
});

check('what you work on here is current at once, and a card that leaves the list is one press away', { board: AGED }, async t => {
  const note = t.$('#projNote');
  await t.open();
  await t.list('all');
  await t.change('cabin', { next: 'Pour the floor' });
  await t.list('current');
  await t.shows('cabin', { next: 'Pour the floor' });
  await t.saved(s => s.board.mine.edits.cabin?.at > Date.now() - 6e4);
  await t.reload();
  await t.shows('cabin', { next: 'Pour the floor' });
  // Without that change nobody has worked on it for days.
  await t.press(t.card('cabin').locator('[data-pundo]'));
  await expect(t.card('cabin')).toHaveCount(0);
  await expect(note).toContainText('It is under All now.');
  await t.press(note.locator('button', { hasText: 'Put my changes back' }));
  await t.shows('cabin', { next: 'Pour the floor' });
  // The last tick completes a project, and taking it back opens it again.
  const count = t.$('#projLists [data-pv="completed"] b');
  for (const [step, n] of [[1, '2'], [2, '3']]) { await t.press((await t.details('rocket')).locator('[data-step]').nth(step)); await expect(count).toHaveText(n); }
  await t.shows('rocket', { progress: 100 });
  await t.list('completed');
  await t.press((await t.details('regatta')).locator('[data-step]').nth(1));
  await expect(t.card('regatta')).toHaveCount(0);
  await expect(note).toContainText('Regatta is under Current now.');
  await t.press(note.locator('button', { hasText: 'Show it' }));
  await t.lists('current');
  await expect(t.card('regatta')).toBeInViewport();
  // The same for a project that is added while another list is on screen.
  await t.list('completed');
  await t.change('', { name: 'Tree house' });
  await expect(note).toContainText('Saved. Tree house is under Current now.');
  await t.press(note.locator('button', { hasText: 'Show it' }));
  await expect(t.card('tree-house')).toBeInViewport();
});

check('Jarvis opens each of the lists when you ask for it', { board: AGED }, async t => {
  await t.no3D();
  await t.open('GitHub', '#neural');
  const ask = async (text, list, answer) => { await t.$('#prompt').fill(text); await t.$('#prompt').press('Enter'); await t.on('projects'); await t.lists(list); await expect(t.$('#answer')).toContainText(answer); };
  await ask('show me my completed projects', 'completed', 'Two are completed: Museum and Regatta.');
  await ask('show all projects', 'all', 'Nine on the board');
  await ask('only the current ones', 'current', 'Seven were worked on in the last four days');
});

check('the buttons for the three lists stay small, whole and easy to hit, however wide the screen is', { board: MIXED }, async t => {
  await t.open();
  for (const width of t.phone ? [320, 344, 360, 390, 430, 600, 768] : [900, 1024, 1180, 1280, 1440, 1920]) for (const systems of t.phone ? [false] : [true, false]) {
    await t.page.setViewportSize({ width, height: 820 });
    if (!t.phone && await t.$('#systems').isVisible() !== systems) await t.page.evaluate(() => Hud.act({ type: 'systems' }));
    await expect.poll(() => t.page.evaluate(() => [...document.querySelectorAll('#projLists button')].map(b => {
      b.scrollIntoView({ block: 'center' });
      const r = b.getBoundingClientRect(), x = r.left + r.width / 2, hit = y => b.contains(document.elementFromPoint(x, y)), first = b.parentNode.firstElementChild.getBoundingClientRect();
      return [r.height <= 36 ? '' : 'high', Math.abs(r.top - first.top) < 1 ? '' : 'not in one row', b.scrollWidth > b.clientWidth + 1 ? 'cut off' : '', r.left >= 0 && r.right <= innerWidth ? '' : 'off the screen', hit(r.top - 5) && hit(r.bottom + 5) ? '' : 'hard to hit'].filter(Boolean).join(', ');
    })), { message: `${width} wide${systems ? ', with SYSTEMS open' : ''}` }).toEqual(['', '', '']);
  }
});

check('the links at the top lead to their sections', async t => {
  await t.open();
  const links = await t.$('nav.jump a').all();
  assert.ok(links.length > 1, 'there are links');
  for (const link of links) {
    const to = await link.getAttribute('href');
    assert.match(to, /^#./);
    await t.press(link);
    await expect(t.$(to)).toBeInViewport();
  }
});

/* ---------- the three screens ---------- */
const unfold = async t => { const older = t.$('#shBody .older summary'); if (await older.count()) await t.press(older); };      // projects that nobody has touched for days are folded up
const CLOSED = async t => { await t.press('#shClose'); await expect(t.$('#sheet')).toBeHidden(); };

check('the neural map has its six domains, and each one opens its own live projects', { board: REAL }, async t => {
  await t.open('GitHub', '#neural');
  await t.on('neural');
  await expect(t.$('#neural')).not.toHaveClass(/flat/);      // it is really drawn
  const domains = Crew.domains(worldOf(REAL));
  await expect(t.$('#dlabels [data-domain]')).toHaveCount(6);
  for (const d of domains) {
    const label = t.$(`#dlabels [data-domain="${d.id}"]`);
    await expect(label.locator('b')).toHaveText(d.label);
    await expect(label.locator('small')).toHaveText(d.sub);
    await t.press(label);
    await expect(t.$('#shTitle')).toHaveText(d.label);
    await unfold(t);
    for (const p of REAL.projects) await expect(t.$(`#shBody [data-go="project:${p.id}"]`).first()).toBeVisible({ visible: d.projects.some(x => x.id === p.id) });
    for (const task of d.tasks.filter(x => x.status === 'working')) await expect(t.$('#shBody')).toContainText(task.title);
    await CLOSED(t);
  }
  const { id } = domains[0].projects[0];
  await t.press('#dlabels [data-domain="game-forge"]');
  await unfold(t);
  await t.press(t.$(`#shBody [data-go="project:${id}"]`).last());
  await t.on('projects');
  await expect(t.card(id)).toBeInViewport();
});

check('PAN, PAUSE and REVERSE steer the 3D, and the header says what is going on', { motion: true }, async t => {
  await t.open('GitHub', '#neural');
  const [word, pan, pause, reverse] = ['#hudWord', '#btnPan', '#btnPause', '#btnReverse'].map(id => t.$(id)), state = () => t.page.evaluate(() => Hud.scenes.neural.state());
  await expect(word).toHaveText('STANDING BY');
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
  await t.press(pause);
  await expect(pause).toHaveAttribute('aria-pressed', 'true');
  await expect(word).toHaveText('IDLE');
  assert.equal((await state()).paused, true);
  await t.press(pause);
  await expect(word).toHaveText('STANDING BY');
  await t.press(reverse);
  await expect(reverse).toHaveAttribute('aria-pressed', 'true');
  assert.deepEqual([(await state()).dir, (await state()).paused], [-1, false]);
  await t.press(reverse);
  await expect(reverse).toHaveAttribute('aria-pressed', 'false');
  await t.press(pan);
  await expect(pan).toHaveAttribute('aria-pressed', 'false');
  assert.equal((await state()).pan, false);
  // The clock runs, and the date reads like MON 21 DEC.
  const [time, date] = await t.page.evaluate(() => [document.getElementById('clock').textContent, new Date().toString().split(' ')]);
  assert.match(time, /^\d\d:\d\d:\d\d$/);
  await expect(t.$('#date')).toHaveText(`${date[0]} ${+date[2]} ${date[1]}`.toUpperCase());
  await expect(t.$('#clock')).not.toHaveText(time);
});

const NAMES = ['wake word', 'speech in', 'jarvis voice', 'claude max', 'game forge', 'projects board', 'real estate', 'trading desk', 'ai city', 'offline cache'];
check('SYSTEMS lists the ten systems: always there on a computer, a drawer on a phone', { board: REAL }, async t => {
  await t.open('GitHub', '');
  const panel = t.$('#systems'), open = t.$(t.phone ? '#navSystems' : '#btnSystems'), rows = t.$('#sysList li'), shown = on => expect(panel).toBeVisible({ visible: on });
  await shown(!t.phone);
  if (t.phone) await t.press(open);
  await shown(true);
  assert.deepEqual(await rows.locator('span').allTextContents(), NAMES);
  for (const badge of await rows.locator('.badge').allTextContents()) assert.match(badge, /^(LIVE|ON CALL|STANDBY)$/);
  await expect(rows.nth(5).locator('.badge')).toHaveText('LIVE');      // the board was just read from GitHub
  await expect(rows.nth(3).locator('.badge')).toHaveText({ working: 'LIVE', review: 'ON CALL', standby: 'STANDBY' }[Crew.robots(worldOf(REAL)).find(r => r.id === 'claude').state]);
  await t.press('#sysClose');
  await shown(false);
  await t.reload();
  await shown(false);      // a computer remembers that you closed it, and on a phone it starts closed
  await t.press(open);
  if (t.phone) { await t.page.touchscreen.tap(20, 300); await shown(false); await t.press(open); }      // next to the drawer
  await t.press(rows.nth(4).locator('button'));      // game forge
  await expect(t.$('#shTitle')).toHaveText('GAME FORGE');
  if (t.phone) await shown(false);
});

check('a swipe, the dots, the tabs and the arrow keys all lead from page to page', { motion: true }, async t => {
  await t.open('GitHub', '');
  await t.on('home');
  // Next to the dots it says what a swipe leads to.
  const beside = async (before, after) => { for (const [id, name] of [['#goPrev', before], ['#goNext', after]]) if (name) await expect(t.$(id)).toContainText(name); else await expect(t.$(id)).toBeHidden(); };
  if (t.phone) {
    await beside('', 'Neural Map');
    for (const [from, dx, to] of [['#voice', -300, 'neural'], ['#neuralCv', -300, 'projects'], ['#board', -300, 'office'], ['#officeCv', 300, 'projects'], ['#board', 300, 'neural'], ['#neuralCv', 300, 'home']]) { await t.swipe(from, dx); await t.on(to); }
    for (const [from, dx, to] of [['#tele', -240, 'neural'], ['#nav', -240, 'projects'], ['#nav', -240, 'office'], ['#nav', 240, 'projects']]) { await t.swipe(from, dx); await t.on(to); }
    await beside('Neural Map', 'AI City');
    await t.press('#goNext'); await t.on('office'); await beside('Projects', ''); await t.press('#goPrev'); await t.on('projects');
  } else {
    for (const [key, to] of [['ArrowRight', 'neural'], ['ArrowRight', 'projects'], ['ArrowRight', 'office'], ['ArrowRight', 'office'], ['ArrowLeft', 'projects'], ['ArrowLeft', 'neural'], ['ArrowLeft', 'home']]) { await t.page.keyboard.press(key); await t.on(to); }
  }
  for (const page of ['projects', 'home', 'neural', 'office']) await t.go(page);
  assert.deepEqual(await t.$('.page').evaluateAll(l => l.map(p => p.dataset.page)), ['home', 'neural', 'projects', 'office'], 'four pages, in this order'); await expect(t.$('#dots i')).toHaveCount(4);
  await expect(t.$('#dots .on')).toHaveCount(1);
  if (t.phone) await t.press(t.$('#dots i').nth(2)); else await t.go('projects');
  await t.on('projects');
  assert.match(t.page.url(), /#projects$/);
  if (!t.phone) { await t.page.keyboard.press('PageDown'); await expect.poll(() => t.page.evaluate(() => document.getElementById('board').scrollTop), { message: 'the keys scroll it, without a click on the page first' }).toBeGreaterThan(200); }
  await t.reload();
  await t.on('projects');      // it opens where you were
  await t.page.evaluate(() => { location.hash = '#neural'; }); await t.on('neural');      // people have bookmarks
});

// WebKit now and then forgets the second of two glides that overlap. Here every glide is forgotten, so that luck plays no part in it.
check('a button leads to its page even if the browser forgets to glide there, unless a finger decides otherwise', { motion: true }, async t => {
  await t.no3D();
  await t.open('GitHub', '');
  await t.on('home');
  await t.page.evaluate(() => { const p = document.getElementById('pager'), real = p.scrollTo; p.scrollTo = function (to) { if (to.behavior !== 'smooth') real.call(this, to); }; });
  const seen = () => t.page.evaluate(() => { const p = document.getElementById('pager'); return Math.round(p.scrollLeft / p.clientWidth * 100) / 100; });
  for (const [n, page] of [[3, 'office'], [2, 'projects'], [1, 'neural'], [0, 'home']]) { await t.go(page); assert.equal(await seen(), n, page + ' is the page you see'); }
  for (const type of ['touchstart', 'wheel']) {
    await t.page.evaluate(type => { document.querySelector('[data-goto="projects"]').click(); document.getElementById('pager').dispatchEvent(new Event(type)); }, type);
    await t.on('home'); assert.equal(await seen(), 0, 'nothing pulls it out of his hand');
  }
});

check('the priorities are the same everywhere: around Jarvis on the neural map, in their list and on the projects page', { board: MIXED }, async t => {
  await t.open('GitHub', '#neural');
  const lanes = Crew.triage(worldOf(MIXED));
  for (const id of ['review', 'running', 'ready']) {
    const chip = t.$(`#tri [data-tri="${id}"]`);
    await expect(chip.locator('b')).toHaveText(String(lanes[id].length));
    await t.press(chip);
    assert.deepEqual(await t.$('#shBody .info .item b').allTextContents(), lanes[id].map(x => x.title));
    await CLOSED(t);
  }
  await t.go('projects');
  const first = await t.$('#planList .prow b').allTextContents(); assert.deepEqual(first.slice(0, lanes.review.length), lanes.review.map(x => x.title), 'what needs you is at the top'); assert.deepEqual(first.slice(lanes.review.length, lanes.review.length + lanes.running.length), lanes.running.map(x => x.title), 'and then what is running');
});

/* ---------- the neural map ---------- */
check('on the neural map Jarvis is one tap away, one finger turns the map, two zoom it, and the instruments say so', { board: REAL, motion: true }, async t => {
  await talksWith(t, { hears: ['what needs my review'] });
  await t.open('GitHub', '#neural'); await t.on('neural');
  const map = f => t.page.evaluate(`(m => (${f})(m))(Hud.scenes.neural)`), az = () => map('m => m.gauges().az'), apart = (a, b) => Math.abs((a - b + 540) % 360 - 180);
  await expect.poll(() => map('m => m.stats().frames > 5')).toBe(true); await expect(t.$('#core')).toBeInViewport();
  if (t.page.viewportSize().height > 620) { await expect(t.$('#gAz')).toHaveText(/^\d{3}\u00b0$/); await expect(t.$('#gZoom')).toHaveText(/^\d\.\d\u00d7$/); await expect(t.$('#gNodes')).toHaveText(/^\d{3,4}$/); await expect(t.$('#gBoard')).toHaveText('LIVE'); }
  // The instruments never lie on a name or on a button.
  const boxes = await t.page.evaluate(() => { const at = q => [...document.querySelectorAll(q)].filter(e => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map(e => { const r = e.getBoundingClientRect(); return [e.className || e.id, r.left, r.top, r.right, r.bottom]; }); return [at('#hudfx .gauge'), at('#deck button, #nav button, #ctl button, #cmdForm')]; });
  for (const a of boxes[0]) for (const b of boxes[1]) assert.ok(a[1] >= b[3] || a[3] <= b[1] || a[2] >= b[4] || a[4] <= b[2], `${a} lies on ${b}`);
  await t.press('#btnPause'); await sleep(900); const was = await az();
  if (t.phone) {
    const cdp = await t.context.newCDPSession(t.page), touch = (type, ...at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
    await touch('touchStart', [110, 330]); for (let i = 1; i <= 12; i++) { await touch('touchMove', [110 + i * 13, 330 + i * 2]); await sleep(40); } await touch('touchEnd'); await t.on('neural');
    assert.ok(apart(await az(), was) > 25, 'one finger turned it from ' + was + ' to ' + await az());
    await touch('touchStart', [160, 330], [220, 330]); for (let i = 1; i <= 10; i++) { await touch('touchMove', [160 - i * 6, 330], [220 + i * 6, 330]); await sleep(16); } await touch('touchEnd'); await cdp.detach();
  } else {
    await t.page.mouse.move(420, 360); await t.page.mouse.down(); await t.page.mouse.move(640, 380, { steps: 10 }); await t.page.mouse.up(); assert.ok(apart(await az(), was) > 25, 'the mouse turned it from ' + was + ' to ' + await az());
    for (let i = 0; i < 3; i++) await t.page.mouse.wheel(0, -600);
  }
  await expect.poll(() => map('m => m.gauges().zoom')).toBeGreaterThan(1.3);
  await t.press('#core'); await t.on('home'); await expect(t.$('#vYou')).toHaveText('what needs my review'); await expect(t.$('#vSays')).not.toBeEmpty();
});

check('the projects page starts with everything in the chosen list, what needs you first, and each thing opens in place', { board: MIXED, motion: true }, async t => {
  await t.open('GitHub', '#projects');
  await t.on('projects');
  const w = worldOf(MIXED), rows = t.$('#planList .prow'), names = list => Crew.priorities(w, Crew.robots(w), list, Infinity).items.map(x => x.title), lit = () => t.$('#planLists [aria-pressed=true]').getAttribute('data-hv'), titles = () => t.$('#planList .prow b').allTextContents();
  assert.ok(names('all').length >= w.projects.length && names('all').length > 5, 'all of them, not only a few'); await expect(t.$('#hello')).toBeInViewport(); assert.deepEqual(await titles(), names('current')); assert.equal(await lit(), 'current');
  await expect(t.$('#planLine')).toContainText('working');
  // The three lists are the ones of the board further down.
  for (const list of ['all', 'completed', 'current']) {
    await t.press(`#planLists [data-hv="${list}"]`); assert.equal(await lit(), list); assert.deepEqual(await titles(), names(list), list);
    await expect(t.$(`#planLists [data-hv="${list}"] b`)).toHaveText(await t.$(`#projLists [data-pv="${list}"] b`).textContent());
    assert.equal(await t.$('#projLists [aria-pressed=true]').getAttribute('data-pv'), list, 'the board below follows');
  }
  // One is open at a time, it stays open when the board is read again, and it closes again.
  await t.press(rows.nth(0)); await expect(rows.nth(0)).toHaveAttribute('aria-expanded', 'true'); await expect(t.$('#planList li.open .chips').last()).toBeVisible();
  await t.press(rows.nth(1)); await expect(t.$('#planList li.open')).toHaveCount(1); await expect(rows.nth(1)).toHaveAttribute('aria-expanded', 'true');
  await t.refresh(MIXED); await expect(rows.nth(1)).toHaveAttribute('aria-expanded', 'true');
  await t.press(rows.nth(1)); await expect(t.$('#planList li.open')).toHaveCount(0);
  // From there to the project itself, and to Jarvis.
  const x = Crew.priorities(w, Crew.robots(w), 'current', Infinity).items.findIndex(x => x.kind === 'project'), item = Crew.priorities(w, Crew.robots(w), 'current', Infinity).items[x];
  await t.press(rows.nth(x)); await sleep(900);      // it unfolds, and moves up if it would end below the dock
  await t.press(t.$('#planList li.open [data-about]')); await t.on('home'); await expect(t.$('#vYou')).toHaveText('Tell me about ' + item.title); await expect(t.$('#vSays')).not.toBeEmpty(); await t.go('projects');
  await t.press(t.$(`#planList li.open [data-go="project:${item.id}"]`)); await t.on('projects'); await expect(t.card(item.id)).toBeInViewport();
  if (!t.phone) { await t.page.keyboard.press('Control+k'); await expect(t.$('#prompt')).toBeFocused(); await t.go('home'); await t.page.keyboard.press('Control+k'); await expect(t.$('#vText')).toBeFocused(); }
});

/* ---------- the AI City ---------- */
const OVERLAPS = require('./overlaps.cjs');
check('the city lives: everybody walks about, no name covers another one or a button, and pan, pinch and turn work', { board: REAL, motion: true }, async t => {
  await t.open('GitHub', '#office');
  const city = (f, a) => t.page.evaluate(`((c, a) => (${f})(c, a))(Hud.scenes.city, ${JSON.stringify(a)})`), actors = () => city('c => c.actors()');
  await expect.poll(() => city('c => c?.stats().frames > 5')).toBe(true);
  assert.deepEqual(await t.$('#rlabels [data-place]').evaluateAll(l => l.map(b => b.dataset.place).sort()), Crew.PLACES.map(p => p.id).sort());
  // For a few seconds, and in every shape of screen.
  const before = await actors(), looks = async (when, n = 6) => { for (let i = 0; i < n; i++) { assert.deepEqual(await t.page.evaluate(`(() => { ${OVERLAPS} return overlaps(); })()`), [], when); await sleep(250); } };
  await looks('at first', 14);
  const after = await actors(); assert.ok(after.filter((a, i) => Math.hypot(a.x - before[i].x, a.z - before[i].z) > .3).length >= 3, 'hardly anybody moves');
  const own = t.page.viewportSize(), drawn = async () => { const f = await city('c => c.stats().frames'); await expect.poll(() => city('c => c.stats().frames')).toBeGreaterThan(f + 2); };      // a computer without a graphics card takes its time
  for (const [width, height] of t.phone ? [[320, 568], [360, 640], [430, 932], [844, 390], [768, 1024]] : [[900, 700], [1180, 820], [1920, 1080]]) { await t.page.setViewportSize({ width, height }); await sleep(400); await drawn(); await looks(`${width} x ${height}`); }
  await t.page.setViewportSize(own); await sleep(400); await drawn();
  // The buttons.
  const view = () => city('c => c.view()');
  await expect(t.$('#cityFit')).toBeDisabled();
  await t.press('#cityIn'); await t.press('#cityIn'); await expect(t.$('#cityFit')).toBeEnabled(); assert.ok((await view()).zoom > 2.4); await looks('zoomed in');
  await t.press('#cityTurn'); assert.ok((await view()).yaw > .4); await looks('turned');
  await t.press('#cityFit'); await expect(t.$('#cityFit')).toBeDisabled();
  for (let i = 0; i < 3; i++) await t.press('#cityOut'); assert.ok((await view()).zoom < .97, 'further away than at first'); await looks('the whole city'); await t.press('#cityFit'); await sleep(500);
  const { calls, triangles } = await city('c => c.stats()'); assert.ok(calls < 60 && triangles < 160000, `${calls} calls and ${triangles} triangles are too much for a phone`);
  if (t.phone) {
    // Slowly, one finger moves the city even when it is not zoomed in. Only a quick flick turns the page.
    const pan = await t.context.newCDPSession(t.page), at = await view(); await pan.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 280, y: 420 }] }); for (let i = 1; i <= 14; i++) { await pan.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 280 - i * 11, y: 420 }] }); await sleep(45); } await pan.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await pan.detach();
    assert.ok(Math.abs((await view()).x - at.x) > 2, 'to the blocks beside it'); await t.on('office'); await t.press('#cityFit'); await sleep(500);

    const cdp = await t.context.newCDPSession(t.page), touch = (type, ...at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
    await touch('touchStart', [170, 420], [220, 420]); for (let i = 1; i <= 10; i++) await touch('touchMove', [170 - i * 7, 420 - i * 4], [220 + i * 7, 420 + i * 4]); await touch('touchEnd');
    const v = await view(); assert.ok(v.zoom > 2.2, 'pinched to ' + v.zoom); assert.ok(Math.abs(v.yaw) > .15, 'twisted to ' + v.yaw); await looks('pinched');
    await touch('touchStart', [200, 420]); for (let i = 1; i <= 10; i++) { await touch('touchMove', [200 + i * 12, 420]); await sleep(16); } await touch('touchEnd'); await cdp.detach();
    const moved = await view(); assert.ok(Math.hypot(moved.x - v.x, moved.z - v.z) > .5, 'one finger moves it'); await t.on('office');      // zoomed in, a swipe is no page turn
  } else {
    await t.page.mouse.move(700, 500); await t.page.mouse.wheel(0, -500); await expect.poll(async () => (await view()).zoom).toBeGreaterThan(1.3);
    const v = await view(); await t.page.mouse.down({ button: 'right' }); await t.page.mouse.move(800, 520, { steps: 6 }); await t.page.mouse.up({ button: 'right' }); assert.ok(Math.abs((await view()).yaw - v.yaw) > .3, 'the right button turns it');
  }
  await t.press('#cityFit');
});

check('tapping somebody who walks, or a building, looks closer at it, says what is going on there, and lets you ask', { board: REAL, motion: true }, async t => {
  await t.open('GitHub', '#office');
  await expect.poll(() => t.page.evaluate(() => Hud.scenes.city?.stats().frames > 5)).toBe(true);
  // Right on the little figure itself. It is on its way, so where it is and the tap go together.
  const id = await t.page.evaluate(() => { const free = document.elementFromPoint.bind(document), all = Hud.scenes.city.actors().filter(a => !a.inside && a.at && free(...a.at)?.id === 'officeCv'), a = all.find(a => all.every(b => a === b || Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) > 26)) || all[0]; if (!a) return null; const c = document.getElementById('officeCv'), more = { pointerId: 5, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: a.at[0], clientY: a.at[1], button: 0 }; c.dispatchEvent(new PointerEvent('pointerdown', more)); c.dispatchEvent(new PointerEvent('pointerup', more)); return a.id; });
  assert.ok(id, 'nobody is out in the open');
  const who = Crew.robots(worldOf(REAL)).find(r => r.id === id); await expect(t.$('#shTitle')).toHaveText(who.name); await expect(t.$('#shBody .where')).not.toBeEmpty(); await expect(t.$('#rlabels .rlabel:visible')).toHaveCount(1);      // only the one it is about
  await t.$('#shText').fill('what are you working on?'); await t.press('#shAsk [type=submit]'); await expect(t.$('#shBody .log p')).toHaveCount(2);
  await CLOSED(t);
  const places = Crew.city(Crew.robots(worldOf(REAL)), worldOf(REAL).projects).places.filter(p => !p.office);
  for (const p of places) {
    await t.page.evaluate(id => document.querySelector(`#rlabels [data-place="${id}"]`).click(), p.id);
    await expect(t.$('#shTitle')).toHaveText(p.label); await expect(t.$('#shSub')).toHaveText(p.line); await unfold(t);
    for (const x of p.projects) await expect(t.$(`#shBody [data-go="project:${x.id}"]`).first()).toBeVisible();
    await expect(t.$('#shText')).toHaveAttribute('placeholder', 'Ask ' + (p.robots[0]?.name || 'Jarvis'));
    await CLOSED(t);
  }
  await t.$('#home').evaluate(() => Hud.respond('open the code lab', { robot: () => '', asked() {}, says() {} })); await expect(t.$('#shTitle')).toHaveText('CODE LAB');      // Jarvis knows the way too
});

const POSTED = { ...REAL, agents: [...(REAL.agents || []).filter(a => !['quant', 'sermon-builder'].includes(a.id)),
  { id: 'quant', name: 'Quant', status: 'working', now: 'Backtesting the spread model', review: '', updated: '2026-12-20' }, { id: 'sermon-builder', status: 'review', review: 'Pick one of three outlines', updated: '2026-12-20' }] };
const inTown = async (t, board) => {
  for (const r of Crew.robots(worldOf(board))) {
    const label = t.$(`#rlabels [data-robot="${r.id}"]`);
    await expect(label).toHaveAttribute('data-state', r.state);
    await expect(label).toContainText(r.short);
  }
};
check('every AI walks around in the city and does what the board says, also when that changes', { board: REAL }, async t => {
  await t.open('GitHub', '#office');
  await t.on('office');
  await expect(t.$('#office')).not.toHaveClass(/flat/);
  await expect(t.$('#rlabels [data-robot]')).toHaveCount(10);
  await inTown(t, REAL);
  const count = board => { const r = Crew.robots(worldOf(board)), n = s => r.filter(x => x.state === s).length; return [n('working'), n('standby')]; };
  await expect(t.$('#teamLine')).toContainText(count(REAL)[0] + ' working');
  await t.refresh(POSTED);
  await inTown(t, POSTED);
  assert.equal(count(POSTED)[0], count(REAL)[0] + 1);
  await expect(t.$('#teamLine')).toContainText(count(POSTED)[0] + ' working');
});

// The sign on a headquarters leads to everybody who belongs there, and to somebody to ask. The same without 3D.
check('ChatGPT, Claude and Grok HQ show who belongs there and what each of them works on', { board: POSTED }, async t => {
  await t.open('GitHub', '#office');
  const list = Crew.offices(Crew.robots(worldOf(POSTED))), sign = id => t.$(`#rlabels [data-office="${id}"]`);
  await expect(t.$('#rlabels [data-office]')).toHaveCount(3);
  assert.deepEqual(list.map(o => o.label), ['CHATGPT HQ', 'CLAUDE HQ', 'GROK HQ']);
  for (const o of list) {
    await expect(sign(o.id)).toContainText(o.label); await expect(sign(o.id)).toContainText(o.line);
    await t.press(`#rlabels [data-office="${o.id}"]`);
    await expect(t.$('#shTitle')).toHaveText(o.label);
    await expect(t.$('#shBody .desk')).toHaveCount(o.robots.length);
    for (const r of o.robots) { const desk = t.$(`#shBody [data-go="robot:${r.id}"]`); await expect(desk).toContainText(r.name); for (const x of r.live.slice(0, 4)) await expect(desk).toContainText(x.title); if (r.review.length) await expect(desk).toContainText(r.review[0].text); }
    await expect(t.$('#shText')).toHaveAttribute('placeholder', 'Ask ' + o.robots[0].name);
    await CLOSED(t);
  }
  await t.press('#rlabels [data-office="claude"]');
  await t.$('#shText').fill('what are you working on?'); await t.press('#shAsk [type=submit]');
  await expect(t.$('#shBody .log p').first()).toHaveText('what are you working on?');
  await expect(t.$('#shBody .log p')).toHaveCount(2);
  await t.press('#shBody [data-go="robot:quant"]');
  await expect(t.$('#shTitle')).toHaveText('Quant'); await expect(t.$('#shSub')).toContainText('Claude HQ');
  await CLOSED(t);
});

check('tapping a robot shows what it is doing, and it answers questions about itself', { board: POSTED }, async t => {
  await t.open('GitHub', '#office');
  const robots = Crew.robots(worldOf(POSTED)), log = t.$('#shBody .log p');
  await t.press('#rlabels [data-robot="quant"]');
  await expect(t.$('#shTitle')).toHaveText('Quant');
  await expect(t.$('#shBody')).toContainText('Backtesting the spread model');
  await expect(t.$('#shText')).toHaveAttribute('placeholder', 'Ask Quant');
  await t.$('#shText').fill('what are you working on?');
  await t.press('#shAsk [type=submit]');
  await expect(log.first()).toHaveText('what are you working on?');
  await expect(log.nth(1)).toContainText(/backtesting the spread model/i);
  await t.refresh(having(REAL.projects[0].id, { next: 'Something new' }, POSTED));
  await expect(log).toHaveCount(2);      // a refresh in the background leaves the conversation alone
  await CLOSED(t);
  const claude = robots.find(r => r.id === 'claude');
  await t.press('#rlabels [data-robot="claude"]');
  for (const task of [...claude.live, ...claude.next].slice(0, 5)) await expect(t.$('#shBody')).toContainText(task.title);
  await CLOSED(t);
  // One that never posted anything says so, and hands you what to paste into it.
  const silent = robots.find(r => r.silent);
  await t.press(`#rlabels [data-robot="${silent.id}"]`);
  await t.press('#shBody [data-howto]');
  await expect(t.$('#toast')).toContainText('Copied');
  const howTo = await t.clipboard();
  assert.ok(howTo.includes(silent.id) && howTo.includes('projects.json'), howTo);
});

/* ---------- Jarvis ----------
   Stand-ins for what a browser offers for speech: voices that say nothing but write down what they were given,
   and ears that hear the lines in `hears`, one each time. slow: how long you wait before you say something.
   blocked: like an app on an iPhone's home screen. */
const SPEECH = ({ hears = [], blocked = false, slow = 0 } = {}) => {
  const fire = (on, type, more) => { const e = Object.assign(new Event(type), more); on.dispatchEvent(e); on['on' + type]?.(e); };
  const voice = (name, lang) => ({ name, lang, voiceURI: name, localService: true, default: false });
  const voices = [voice('Samantha', 'en-US'), voice('Martha', 'en-GB'), voice('Daniel', 'en-GB'), voice('Thomas', 'fr-FR')];
  window.spoken = []; let now = null, listened = 0;
  const synth = Object.assign(new EventTarget(), {
    speaking: false, pending: false, paused: false, getVoices: () => voices, pause() {}, resume() {},
    cancel() { const u = now; now = null; synth.speaking = false; if (u) setTimeout(() => fire(u, 'error', { error: 'canceled' })); },
    speak(u) {
      if (u.text.trim() && u.volume !== 0) spoken.push({ text: u.text, voice: u.voice?.name, rate: u.rate });
      now = u; synth.speaking = true; setTimeout(() => { if (now === u) fire(u, 'start'); });
      setTimeout(() => { if (now !== u) return; now = null; synth.speaking = false; fire(u, 'end'); }, 120);
    },
  });
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = class extends EventTarget { constructor(text = '') { super(); Object.assign(this, { text, rate: 1, pitch: 1, volume: 1, lang: '', voice: null }); } };
  window.SpeechRecognition = window.webkitSpeechRecognition = class extends EventTarget {
    start() {
      const line = hears[listened++] ?? '', result = (text, isFinal) => Object.assign([Object.assign([{ transcript: text, confidence: .9 }], { isFinal })], {});
      const steps = blocked ? [() => fire(this, 'error', { error: 'service-not-allowed' }), () => fire(this, 'end')] : [
        () => fire(this, 'start'), () => fire(this, 'audiostart'), () => fire(this, 'speechstart'),
        ...(line ? [() => fire(this, 'result', { resultIndex: 0, results: result(line.split(' ')[0], false) }), () => fire(this, 'result', { resultIndex: 0, results: result(line, true) })] : []),
        () => fire(this, 'speechend'), () => fire(this, 'end')];
      this.timers = steps.map((step, i) => setTimeout(step, 60 + i * 90 + (i > 1 ? slow : 0)));
    }
    stop() { this.timers?.forEach(clearTimeout); setTimeout(() => fire(this, 'end')); }
    abort() { this.stop(); }
  };
};
const talksWith = (t, options) => t.context.addInitScript(SPEECH, options);
const spoken = t => t.page.evaluate(() => window.spoken.map(s => s.text).join(' '));

check('Jarvis hears a question, answers it from the board, and says it with a British voice', { board: MIXED }, async t => {
  await talksWith(t, { hears: ['what needs my review', 'brief me'] });
  await t.open('GitHub', '');
  // Every word that is shown gets written down: some are gone again before a test has looked.
  await t.page.evaluate(() => { window.words = []; const w = document.getElementById('vWord'); new MutationObserver(() => words.push(w.textContent)).observe(w, { childList: true, characterData: true, subtree: true }); });
  const words = () => t.page.evaluate(() => words.filter(w => w !== 'STANDING BY').join(' ')), calm = () => expect(t.$('#vWord')).toHaveText('STANDING BY');
  await t.press(t.phone ? '#nav [data-voice]' : '#ctl [data-voice]');
  await expect(t.$('#voice')).toBeVisible();
  await expect(t.$('#vYou')).toHaveText('what needs my review');
  const { review } = Crew.triage(worldOf(MIXED));
  await expect(t.$('#vSays')).toContainText(review[0].title);
  await expect.poll(words).toBe('LISTENING SPEAKING');
  await calm();
  const said = await t.page.evaluate(() => window.spoken);
  assert.ok(said.length && said.every(s => s.voice === 'Daniel'), JSON.stringify(said));
  await t.press('#vMic');
  await expect(t.$('#vYou')).toHaveText('brief me');
  await expect(t.$('#vSays')).toContainText(/\d+\u00b0|degrees/);
  // Hands-free he listens again after an answer. Until you say something, the answer and its buttons stay.
  await calm();
  await t.page.evaluate(() => { App.state.voice.handsfree = true; words.length = 0; });
  await t.$('#vText').fill('write me a poem about the moon');
  await t.$('#vText').press('Enter');
  await expect.poll(words).toBe('SPEAKING LISTENING');
  await calm();
  await expect(t.$('#vYou')).toHaveText('write me a poem about the moon');
  await expect(t.$('#vActs button').first()).toContainText('Send');
  await t.page.evaluate(() => { App.state.voice.handsfree = false; });
  // The button for a conversation does the same, and begins right away.
  await expect(t.$('#vConv')).toHaveAttribute('aria-pressed', 'false');
  // Muted, he only writes.
  await expect(t.$('#vMute')).toHaveText('AUDIO ON');
  await t.press('#vMute'); await expect(t.$('#vMute')).toHaveText('AUDIO OFF'); await expect(t.$('#vHint')).toContainText('Audio is off');
  const before = (await t.page.evaluate(() => window.spoken)).length;
  await t.$('#vText').fill('what is running right now?');
  await t.$('#vText').press('Enter');
  await expect(t.$('#vYou')).toHaveText('what is running right now?');
  await expect(t.$('#vSays')).not.toBeEmpty();
  await sleep(400);
  assert.equal((await t.page.evaluate(() => window.spoken)).length, before);
  assert.equal((await t.saved(s => s.voice.mute)).voice.mute, true);
});

check('a robot you turn away from stops listening, and does not answer in the next one\u2019s place', { board: POSTED }, async t => {
  await talksWith(t, { hears: ['what are you working on', 'what are you working on', 'brief me'], slow: 2500 });
  await t.open('GitHub', '#office');
  const word = () => t.page.evaluate(() => Hud.voice.state), log = t.$('#shBody .log p');
  await t.press('#rlabels [data-robot="quant"]');
  await t.press('#shMic');
  await expect.poll(word).toBe('listening');
  await t.page.evaluate(() => Hud.act({ type: 'robot', id: 'claude' }));      // what a tap on another desk does
  await expect(t.$('#shTitle')).toHaveText('Claude Max');
  assert.notEqual(await word(), 'listening', 'the microphone is still on');
  await sleep(3200);
  await expect(log).toHaveCount(0);
  assert.equal(await spoken(t), '');
  // The one that is open now can be talked to as always.
  await t.press('#shMic');
  await expect(log.first()).toHaveText('what are you working on');
  await expect.poll(() => spoken(t)).not.toBe('');
  if (t.phone) return;
  // Next to the sheet the button for Jarvis is still there. He listens at the first tap, and hears it out.
  await t.press('#ctl [data-voice]');
  await expect(t.$('#sheet')).toBeHidden();
  await sleep(1000);
  assert.equal(await word(), 'listening');
  await expect(t.$('#vYou')).toHaveText('brief me');
  await expect(t.$('#vSays')).not.toBeEmpty();
});

check('where speech recognition is blocked, as in an iPhone home-screen app, you type or dictate and he still talks', async t => {
  await talksWith(t, { blocked: true });
  await t.open('GitHub', '');
  await t.press(t.phone ? '#nav [data-voice]' : '#ctl [data-voice]');
  await expect(t.$('#vSays')).toContainText('microphone key on your keyboard');
  await expect(t.$('#vText')).toBeFocused();
  await expect(t.$('#vMicText')).toHaveText(t.phone ? 'TAP TO DICTATE' : 'TYPE OR DICTATE');
  await t.$('#vText').evaluate(b => b.blur()); await t.press('#vMic'); await expect(t.$('#vText')).toBeFocused();      // no dead button: it brings up the keyboard
  await t.$('#vText').fill('what is rocket up to?');
  await t.$('#vText').press('Enter');
  await expect(t.$('#vSays')).toContainText(/paint the fins/i);
  await expect.poll(() => spoken(t)).toMatch(/paint the fins/i);
  await expect.poll(() => t.page.evaluate(() => document.querySelectorAll('#sysList .badge')[1].textContent)).toBe('ON CALL');      // speech in
  // The keyboard's microphone never presses Enter. A pause sends what was said, unless you have left by then.
  const before = await spoken(t), dictate = text => t.$('#vText').evaluate((el, text) => { el.value = text; el.dispatchEvent(Object.defineProperty(new InputEvent('input', { bubbles: true }), 'inputType', { value: 'insertDictationResult' })); }, text);      // Apple's own word for it
  await dictate('what needs my review');
  await expect(t.$('#vYou')).toHaveText('what needs my review');
  await expect.poll(() => spoken(t)).not.toBe(before);
  await dictate('add milk to my list');
  await t.go('projects');
  await sleep(2200);
  assert.ok(!(await t.state()).lists.daily.some(i => /milk/i.test(i.t)) && !(await spoken(t)).includes('milk'), 'it was still carried out after closing');
});

// The rules of an iPhone: nothing speaks, sounds or listens unless a tap has allowed it, and the voice list stays empty for a while.
const STRICT = () => {
  const inTap = () => !!window.inTap, synth = speechSynthesis, speak = synth.speak, start = SpeechRecognition.prototype.start, voices = synth.getVoices(); let free = false; window.early = []; window.notes = 0; window.late = false;
  synth.getVoices = () => window.late ? voices : [];
  setTimeout(() => { window.late = true; synth.dispatchEvent(new Event('voiceschanged')); }, 2200);      // the list comes late, by the clock of the page: how fast this computer draws must not matter
  synth.speak = function (u) { if (inTap()) free = true; if (!free) { early.push('spoke'); setTimeout(() => u.onerror?.({ error: 'not-allowed' })); return; } speak.call(this, u); };
  SpeechRecognition.prototype.start = function () { if (!inTap() && !window.heard) early.push('listened'); window.heard = true; start.call(this); };
  const osc = AudioContext.prototype.createOscillator; AudioContext.prototype.createOscillator = function () { window.notes++; return osc.call(this); };
  // Only what runs before the first await counts as the tap.
  for (const type of ['click', 'submit']) { window.addEventListener(type, () => { window.inTap = true; queueMicrotask(() => {}); setTimeout(() => { window.inTap = false; }); const end = e => { window.inTap = false; window.removeEventListener(type, end); }; window.addEventListener(type, end); }, true); }
};
check('on an iPhone the first tap opens the microphone and unlocks the voice, from every page, and typed questions are answered out loud', { board: MIXED }, async t => {
  await talksWith(t, { hears: Array(8).fill('what needs my review') });
  await t.context.addInitScript(STRICT);
  await t.open('GitHub', '');
  const bar = t.phone ? '#nav [data-voice]' : '#ctl [data-voice]';
  for (const [page, talk] of [['home', '#vMic'], ['neural', '#core'], ['home', bar], ['projects', bar], ['office', bar]]) {      // the large one on the front screen, and the one that is always there
    await t.go(page); await expect(t.$(talk)).toBeInViewport();
    const before = await spoken(t), notes = await t.page.evaluate(() => window.notes);
    await t.press(talk); await expect(t.$('#vYou')).toHaveText('what needs my review');
    await expect.poll(() => spoken(t)).not.toBe(before); assert.equal(await t.page.evaluate(() => window.notes) - notes, 4, 'two notes when he listens, two when he has heard it');
  }
  assert.deepEqual(await t.page.evaluate(() => window.early), [], 'too late for the tap'); assert.ok((await t.page.evaluate(() => window.spoken)).every(s => s.voice === 'Daniel'));
  // Typed in the command bar: also out loud, and with the sound off there is a button to turn it on.
  await t.go('neural'); const was = await spoken(t);
  await t.$('#prompt').fill('what is running right now?'); await t.$('#prompt').press('Enter'); await expect.poll(() => spoken(t)).not.toBe(was);
  await t.page.evaluate(() => Hud.act({ type: 'voice', set: { mute: true } }));
  await t.$('#prompt').fill('what needs my review'); await t.$('#prompt').press('Enter');
  await t.press(t.$('#replyActs button', { hasText: 'Audio is off' })); await expect.poll(() => spoken(t)).toContain('Audio on.');
  assert.equal(await t.page.evaluate(() => App.state.voice.mute), false);
});

/* ---------- home ---------- */
check('it opens on Jarvis himself: the microphone, the box and the sound are all in view, and every other page is one tap away', { board: MIXED, motion: true }, async t => {
  await talksWith(t, { hears: ['what needs my review'] });
  await t.open('GitHub', ''); await t.on('home');
  await expect.poll(() => t.page.evaluate(() => Hud.scenes.orb?.stats().frames > 3)).toBe(true);
  assert.equal(await t.page.evaluate(() => Hud.voice.state), 'idle', 'he waits for a tap');
  await expect(t.$('#vHello')).toBeVisible(); await expect(t.$('#vActs button')).toHaveCount(4);
  // Nothing sticks out or lies on something else, also in Safari with its bars and on the smallest phone.
  const own = t.page.viewportSize(), parts = ['#vOrb', '.vtalk', '#vMic', '#vForm', '.vtog', t.phone ? '#nav' : '#tabs'];
  for (const [width, height] of t.phone ? [[390, 844], [390, 664], [430, 932], [320, 568], [844, 390]] : [[1400, 1000], [900, 700]]) {
    await t.page.setViewportSize({ width, height }); await sleep(400);
    const boxes = await t.page.evaluate(list => list.map(q => { const r = document.querySelector(q).getBoundingClientRect(); return { q, l: r.left, r: r.right, t: r.top, b: r.bottom }; }), parts);
    for (const [i, a] of boxes.entries()) {
      assert.ok(a.l >= -1 && a.r <= width + 1 && a.t >= -1 && a.b <= height + 1 && a.b - a.t > 30, `${width} x ${height}: ${JSON.stringify(a)}`);
      for (const b of boxes.slice(0, i)) assert.ok(a.l >= b.r - 1 || b.l >= a.r - 1 || a.t >= b.b - 1 || b.t >= a.b - 1, `${width} x ${height}: ${a.q} lies on ${b.q}`);
    }
  }
  await t.page.setViewportSize(own);
  await t.press('#vMic'); await expect(t.$('#vYou')).toHaveText('what needs my review'); await expect(t.$('#vSays')).not.toBeEmpty(); await expect(t.$('#vHello')).toBeHidden();
  for (const page of ['neural', 'projects', 'office', 'home']) await t.go(page);
  // What he opens for you is there while he finishes his sentence. Leaving by yourself ends the conversation.
  const before = await spoken(t); await t.$('#vText').fill('open the neural map'); await t.$('#vText').press('Enter'); await t.on('neural'); await expect.poll(() => spoken(t)).not.toBe(before);
});

/* ---------- the small office ---------- */
check('the city page switches to the small office and back, remembers it, and never makes another WebGL context for that', { board: REAL, motion: true }, async t => {
  await t.context.addInitScript(() => { const all = window.contexts = new Set(), get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...rest) { const c = get.call(this, type, ...rest); if (c && /webgl/.test(type)) all.add(c); return c; }; });
  await t.open('GitHub', '#office'); await t.on('office');
  const frames = name => t.page.evaluate(name => Hud.scenes[name]?.stats().frames || 0, name), lit = () => t.$('#townView [aria-pressed=true]').getAttribute('data-town'), to = async name => { await t.press(`#townView [data-town=${name}]`); assert.equal(await lit(), name); };
  const drawn = async name => { const f = await frames(name); await expect.poll(() => frames(name)).toBeGreaterThan(f + 2); }, rests = async name => { await sleep(300); const f = await frames(name); await sleep(700); assert.equal(await frames(name), f, `the ${name} still moves`); };
  assert.equal(await lit(), 'city'); await drawn('city'); await expect(t.$('#cityCtl')).toBeVisible();
  await to('office'); await drawn('office'); await rests('city'); await expect(t.$('#cityCtl')).toBeHidden();
  const list = Crew.offices(Crew.robots(worldOf(REAL)));
  assert.deepEqual(await t.$('#desks .olabel b').allTextContents(), list.map(o => o.label.replace('HQ', 'OFFICE'))); await expect(t.$('#desks [data-robot]')).toHaveCount(10);
  const own = t.page.viewportSize();
  for (const [width, height] of t.phone ? [[390, 844], [390, 664], [320, 568], [844, 390]] : [[1400, 1000], [900, 700]]) {
    await t.page.setViewportSize({ width, height }); await sleep(500); await drawn('office');
    await expect.poll(() => t.page.evaluate(() => { const bar = document.getElementById('townView').getBoundingClientRect(), dock = document.querySelector(innerWidth < 900 ? '#nav' : '#cmdForm').getBoundingClientRect(); return [...document.querySelectorAll('#desks button')].filter(b => { const r = b.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || r.bottom > dock.top + 1 || (r.top < bar.bottom - 6 && r.right > bar.left && r.left < bar.right); }).map(b => b.innerText); }), { message: `${width} x ${height}: every name is in view` }).toEqual([]);
  }
  await t.page.setViewportSize(own); await sleep(400);
  // The names move along with the robots, so this waits until the picture has come to rest and taps where one is then, as a finger does.
  const tap = async q => {
    const box = async () => { const r = await t.$(q).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; }; let at = await box();
    await expect.poll(async () => { const was = at; await sleep(700); at = await box(); return Math.hypot(at[0] - was[0], at[1] - was[1]); }, { message: q + ' comes to rest' }).toBeLessThan(3);
    await (t.phone ? t.page.touchscreen.tap(...at) : t.page.mouse.click(...at));
  };
  for (const [q, title] of [['#desks [data-robot="claude"]', 'Claude Max'], ['#desks [data-office="claude"]', 'CLAUDE OFFICE']]) {
    await tap(q); await expect(t.$('#sheet')).toBeVisible(); await expect(t.$('#shTitle')).toHaveText(title); await tap('#shClose'); await expect(t.$('#sheet')).toBeHidden();
  }
  for (let i = 0; i < 3; i++) { await to('city'); await to('office'); }
  await to('city'); await drawn('city'); await rests('office'); const made = await t.page.evaluate(() => contexts.size); assert.ok(made <= 4, made + ' contexts for four canvases'); assert.equal(await t.page.evaluate(() => [...contexts].filter(c => c.isContextLost()).length), 0);
  await to('office'); await t.saved(s => s.hud.town === 'office'); await t.reload(); await t.on('office'); assert.equal(await lit(), 'office', 'it is remembered'); await drawn('office'); assert.equal(await frames('city'), 0, 'what you do not look at is not built');
  await to('city'); await drawn('city');
});

check('a conversation: he listens, answers out loud and listens again, until you stop it', { board: MIXED }, async t => {
  await talksWith(t, { hears: ['', 'what needs my review', 'what is running right now', 'brief me'] });
  await t.open('GitHub', '');
  await t.press(t.phone ? '#nav [data-voice]' : '#ctl [data-voice]'); await expect(t.$('#vSays')).toContainText('didn\u2019t hear anything');
  await t.page.evaluate(() => { window.turns = []; const y = document.getElementById('vYou'); new MutationObserver(() => turns.push(y.textContent)).observe(y, { childList: true, characterData: true, subtree: true }); });
  await t.press('#vConv'); await expect(t.$('#vConv')).toHaveText('CONVERSATION ON');
  for (const line of ['what needs my review', 'what is running right now', 'brief me']) await expect.poll(() => t.page.evaluate(() => window.turns)).toContain(line);      // three turns with one tap
  await t.press('#vConv'); await expect(t.$('#vConv')).toHaveAttribute('aria-pressed', 'false');
  assert.equal((await t.saved(s => !s.voice.handsfree)).voice.handsfree, false);
});

check('while he listens you see it, and your words as you say them; an answer that stays silent can be played with a tap', { board: MIXED }, async t => {
  await talksWith(t, { hears: ['what needs my review'], slow: 1500 });
  await t.context.addInitScript(() => { const s = speechSynthesis, speak = s.speak; window.broken = true; s.speak = function (u) { if (window.broken) return void setTimeout(() => u.onerror?.({ error: 'not-allowed' })); speak.call(this, u); }; });
  await t.open('GitHub', '');
  await t.press(t.phone ? '#nav [data-voice]' : '#ctl [data-voice]');
  await expect(t.$('#voice')).toHaveAttribute('data-ears', 'on'); await expect(t.$('#vMicText')).toContainText('LISTENING');
  await t.page.evaluate(() => { window.live = []; const y = document.getElementById('vYou'); new MutationObserver(() => live.push(y.textContent + ' ' + Hud.voice.state)).observe(y, { childList: true, characterData: true, subtree: true }); });
  await expect.poll(() => t.page.evaluate(() => window.live)).toContain('what listening');      // the first word, before the rest is said
  const again = t.$('#vActs button', { hasText: 'Play it aloud' }); await expect(again).toBeVisible(); assert.equal(await spoken(t), '');
  await t.page.evaluate(() => { window.broken = false; }); await t.press(again); await expect.poll(() => spoken(t)).not.toBe('');
});

check('a phone\u2019s keyboard never covers the box you type in', { only: 'phone' }, async t => {
  // A phone lays its keyboard over the page and only mentions it in visualViewport, so that is what is played here.
  await t.context.addInitScript(() => {
    const eye = Object.assign(new EventTarget(), { width: 390, height: 844, offsetTop: 0, offsetLeft: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: eye });
    window.keyboard = (height, pushed = 0) => { eye.height = innerHeight - height; eye.offsetTop = pushed; eye.dispatchEvent(new Event('resize')); };
  });
  await talksWith(t, { blocked: true });
  await t.open('GitHub', '');
  const inSight = async (what, top, bottom) => {
    const box = await t.$(what).boundingBox(); assert.ok(box && box.y >= top && box.y + box.height <= bottom, `${what} is at ${JSON.stringify(box)}, and only ${top} to ${bottom} can be seen`);
  };
  const types = async (...boxes) => {
    for (const [height, pushed] of [[336, 0], [336, 120], [336, 336]]) {      // an iPhone may also push the page up, a little or all the way
      await t.page.evaluate(([h, p]) => window.keyboard(h, p), [height, pushed]);
      await expect(t.$('body')).toHaveClass(/typing/);
      for (const box of boxes) await inSight(box, pushed, 844 - height + pushed);
    }
    await t.page.evaluate(() => window.keyboard(0));
    await expect(t.$('body')).not.toHaveClass(/typing/);
  };
  await t.go('neural');
  await t.press('#prompt');
  await types('#prompt', '#cmdForm [type=submit]');
  await inSight('#nav', 0, 844);      // and afterwards everything is back in its place
  await t.press('#nav [data-voice]');
  await t.press('#vText');
  await types('#vText', '#vForm [type=submit]');
  await t.go('office');
  await t.press('#rlabels [data-robot="claude"]');
  await t.press('#shText');
  await types('#shText', '#shAsk [type=submit]', '#shClose');
});

check('the command bar answers right there, takes orders, and hands the rest to an assistant', async t => {
  await t.open('GitHub', '#neural');
  const ask = async text => { await t.$('#prompt').fill(text); await t.$('#prompt').press('Enter'); await expect(t.$('#reply')).not.toHaveText('\u2026'); };
  await ask('what is blocked?');
  await expect(t.$('#reply')).toContainText('Band & "friends"');
  await ask('add buy milk to my list');
  await t.saved(s => s.lists.daily.some(i => /buy milk/i.test(i.t)));
  // What is only talked about changes nothing. A yes to his offer does.
  await ask('should I add stamps to my list');
  assert.ok(!(await t.state()).lists.daily.some(i => /stamps/i.test(i.t)));
  await ask('yes please');
  await t.saved(s => s.lists.daily.some(i => /stamps/i.test(i.t)));
  await ask('I have to buy milk');
  assert.ok((await t.state()).lists.daily.some(i => /milk/i.test(i.t) && !i.done), 'still to be done');
  await ask('I bought the milk');
  await t.saved(s => s.lists.daily.some(i => /milk/i.test(i.t) && i.done));
  await ask('show me the office');
  await t.on('office');
  await expect(t.$('#prompt')).toBeVisible({ visible: !t.phone });      // on a phone the city has the screen to itself, and Jarvis is one tap away
  await t.go('neural');
  await ask('open the garden project');
  await t.on('projects');
  await expect(t.card('garden')).toBeInViewport();
  // Something he cannot know becomes a button, because a phone opens another app only from a tap.
  await ask('write a poem about the moon');
  const [tab] = await Promise.all([t.context.waitForEvent('page'), t.press(t.$('#replyActs button').first())]);
  await tab.close();
  assert.match(await t.clipboard(), /poem about the moon/);
  await t.page.bringToFront();
  await t.press('#answerClose');
  await expect(t.$('#answer')).toBeHidden();
  assert.equal(await t.page.evaluate(() => document.activeElement.id === 'prompt'), !t.phone, 'on a phone the keyboard would come up');
  // Straight to one of the assistants, with what is going on in front of the question.
  await t.$('#target').selectOption('claude');
  await t.press(t.$('#ctxBox'));
  await t.$('#prompt').fill('What first?');
  const [site] = await Promise.all([t.context.waitForEvent('page'), t.$('#prompt').press('Enter')]);
  await site.close();
  const sent = await t.clipboard();
  assert.ok(sent.includes('Paint the fins') && sent.trim().endsWith('What first?'), sent);
  await expect(t.$('#reply')).toContainText('Claude opened');
});

check('with your own AI key he answers anything, and the key goes nowhere but to its company', { trouble: /status of 401/ }, async t => {
  await talksWith(t);
  t.world.ai = 'Two and two is four. Quite elementary.';
  await t.open('GitHub', '#neural');
  const ask = async text => { await t.$('#prompt').fill(text); await t.$('#prompt').press('Enter'); };
  const settings = async () => { if (t.phone) await t.press('#navSystems'); await t.press('#openSettings'); await expect(t.$('#shTitle')).toHaveText('SETTINGS'); };
  await ask('Tell me a joke about penguins');
  await expect(t.$('#replyActs button').first()).toBeVisible();      // without a key: hand it to an assistant
  assert.equal(t.world.aiAsked.length, 0);
  // A key that is refused is not kept.
  await settings();
  await t.$('#aiWho').selectOption('claude');
  t.world.ai = 401;
  await t.$('#aiKey').fill(AI_KEY);
  await t.press('#aiSave');
  await expect(t.$('#aiNoteSet')).toHaveClass(/warn/);
  assert.equal(await t.page.evaluate(() => localStorage.getItem('command-center.ai')), null);
  // A good one is, on this device only, and it is never shown again.
  t.world.ai = 'Two and two is four. Quite elementary.';
  await t.press('#aiSave');
  await expect(t.$('#shBody')).toContainText('Key ending in 7Q2x');
  assert.ok((await t.page.evaluate(() => localStorage.getItem('command-center.ai'))).includes(AI_KEY));
  await CLOSED(t);
  const before = t.world.aiAsked.length;
  await ask('what is blocked?');      // what he knows himself is not sent anywhere
  await expect(t.$('#reply')).toContainText(/no drummer yet/i);
  assert.equal(t.world.aiAsked.length, before);
  await ask('Tell me a joke about penguins');
  await expect(t.$('#reply')).toHaveText('Two and two is four. Quite elementary.');
  const { at, key, body } = t.world.aiAsked.at(-1);
  assert.deepEqual([at, key], ['/v1/messages', AI_KEY]);
  assert.ok(body.includes('joke about penguins') && body.includes('Paint the fins') && !body.includes(AI_KEY), 'the question goes there with a summary of the dashboard: ' + body);
  // Out loud too.
  await t.press(t.phone ? '#nav [data-voice]' : '#ctl [data-voice]');
  await t.$('#vText').fill('And another one');
  await t.$('#vText').press('Enter');
  await expect(t.$('#vSays')).toHaveText('Two and two is four. Quite elementary.');
  await expect.poll(() => spoken(t)).toContain('Quite elementary.');
  assert.deepEqual(JSON.parse(t.world.aiAsked.at(-1).body).messages.map(m => m.role), ['user', 'assistant', 'user'], 'he remembers what was said, in the command bar too');
  // The key is in none of the things that leave this device or are looked at.
  await t.go('projects');
  for (const [where, what] of [['the page', await t.page.content()], ['what is saved', JSON.stringify(await t.state())], ['the export', (await t.exported()).text], ['the addresses', t.world.asked.join()]]) assert.ok(!what.includes(AI_KEY), 'the key is in ' + where);
  // Removed is removed, also when the company only answers after that.
  t.world.aiTakes = 1200;
  const answered = t.page.waitForResponse(r => r.url().includes(KEY_HOST + '/v1/models') && r.request().method() === 'GET');
  await settings();
  await t.press('#aiForget');
  await expect(t.$('#aiKey')).toBeVisible();
  await (await answered).finished(); await sleep(300);
  assert.equal(await t.page.evaluate(() => localStorage.getItem('command-center.ai')), null);
  await t.reload();
  assert.ok(!JSON.stringify(await t.page.evaluate(() => ({ ...localStorage }))).includes(AI_KEY));
});

check('without 3D graphics everything is still there, as plain buttons', { board: REAL }, async t => {
  await t.no3D();
  await t.open('GitHub', '#neural');
  await t.press('#dlabels [data-domain="real-estate"]');
  await expect(t.$('#shTitle')).toHaveText('REAL ESTATE');
  await CLOSED(t);
  await t.go('office');
  await expect(t.$('#rlabels [data-robot]')).toHaveCount(10);
  const wrong = await t.page.evaluate(() => [...document.querySelectorAll('.flat .over > button')].filter(b => { const [name, ...rest] = [...b.children].filter(x => x.offsetHeight).map(x => x.getBoundingClientRect().top); return b.scrollHeight > b.clientHeight + 1 || rest.some(top => top <= name); }).map(b => b.innerText));
  assert.deepEqual(wrong, [], 'the name comes first, and there is room for all of the text');
  for (const [id, name] of [['jarvis', 'Jarvis'], ['claude', 'Claude Max'], ['ai-study-coach', 'AI Study Coach']]) {
    await t.press(`#rlabels [data-robot="${id}"]`);
    await expect(t.$('#shTitle')).toHaveText(name);
    await CLOSED(t);
  }
  await t.press('#townView [data-town=office]');
  await expect(t.$('#desks [data-robot]')).toHaveCount(10); await t.press('#desks [data-office=grok]'); await expect(t.$('#shTitle')).toHaveText('GROK OFFICE'); await CLOSED(t);
  await t.press(t.phone ? '#nav [data-voice]' : '#ctl [data-voice]');
  await expect(t.$('#vOrb')).toHaveClass(/flat/);
});

/* ---------- changing projects ---------- */
check('a new project stays after a reload', async t => {
  await t.open();
  await t.change('', { name: 'Tree house', status: 'Blocked', owners: ['Timothy', 'Jarvis'], next: 'Find a tree', blocker: 'No tree', repo: 'somebody/tree-house', notes: 'One\nTwo', steps: 'Plans\n\n  Wood  \nNails' });
  for (const again of [false, true]) {
    if (again) { await t.saved(s => s.board.mine.added.length === 1); await t.reload(); }
    await t.shows('tree-house', { name: 'Tree house', status: 'Blocked', next: 'Find a tree', blocker: 'No tree', progress: 0, link: 'https://github.com/somebody/tree-house' });
    await expect(t.card('tree-house')).toContainText('Jarvis');
    const more = await t.details('tree-house');
    await expect(more).toContainText('Two');
    await expect(more.locator('[data-step]')).toHaveCount(3);
  }
});

check('an edited project stays edited after a reload, and can be undone', async t => {
  await t.open();
  await t.change('garden', { name: 'Big garden', status: 'Blocked', owners: ['ChatGPT'], next: 'Dig', blocker: 'Frost', progress: 55, repo: '', notes: 'Cold' });
  const mine = { name: 'Big garden', status: 'Blocked', next: 'Dig', blocker: 'Frost', progress: 55, link: '' };
  await t.shows('garden', mine);
  await t.saved(s => s.board.mine.edits.garden);
  await t.reload();
  await t.shows('garden', mine);
  await t.press(t.card('garden').locator('[data-pundo]'));
  const shared = { name: 'Garden', status: 'Active', next: 'Buy seeds', blocker: '', progress: 40, link: 'https://example.com/garden' };
  await t.shows('garden', shared);
  await t.saved(s => !s.board.mine.edits.garden);
  await t.reload();
  await t.shows('garden', shared);
  await expect(t.card('garden').locator('[data-pundo]')).toHaveCount(0);
});

check('a project goes away only at the second tap, and stays away after a reload', async t => {
  await t.open();
  const button = (await t.form('garden')).locator('[data-premove]');
  await t.press(button);
  await sleep(300);
  await expect(button).toBeVisible();
  assert.ok(!(await t.state()).board.mine.removed.length);
  await t.press(button);
  await expect(t.card('garden')).toHaveCount(0);
  await t.saved(s => s.board.mine.removed.includes('garden'));
  await t.reload();
  assert.deepEqual(await t.ids(), ['rocket', 'band', 'podcast', 'novel', 'attic']);
});

check('a ticked step counts, keeps the details open and is still ticked after a reload', async t => {
  await t.open();
  await t.shows('rocket', { progress: 33 });
  await t.press((await t.details('rocket')).locator('[data-step]').nth(1));
  await t.shows('rocket', { progress: 67 });
  const more = t.card('rocket').locator('details.pmore');
  await expect(more).toHaveAttribute('open');
  await t.saved(s => s.board.mine.edits.rocket);
  await t.reload();
  await t.shows('rocket', { progress: 67 });
  await t.press((await t.details('rocket')).locator('[data-step]').nth(1));
  await t.shows('rocket', { progress: 33 });
  await t.saved(s => !s.board.mine.edits.rocket);
});

check('Cancel changes nothing, and neither does saving a form as it is', { board: MIXED }, async t => {
  await t.open();
  const form = await t.form('rocket');
  await t.fill(form, { next: 'Never mind', steps: '' });
  await t.press(form.locator('[data-pcancel]'));
  await expect(form).toHaveCount(0);
  await t.shows('rocket', { next: 'Paint the fins', progress: 33 });
  await t.list('all');
  for (const id of await t.ids()) await t.submit(await t.form(id));
  await sleep(600);
  assert.deepEqual((await t.state()).board.mine, Board.blank());
  assert.equal((await t.exported()).text, text(MIXED));
});

check('a form with a mistake in it stays open, and nothing is saved yet', async t => {
  await t.open();
  const form = await t.form('');
  await t.fill(form, { name: '  ', next: 'Typed' });
  await t.press(form.locator('[type=submit]'));
  await sleep(600);
  await expect(form.locator('[name=next]')).toHaveValue('Typed');
  assert.deepEqual((await t.state()).board.mine, Board.blank());
  await t.fill(form, { name: 'Named' });
  await t.submit(form);
  await t.shows('named', { next: 'Typed' });
});

check('a change is kept even if the page is closed right after it', async t => {
  await t.open();
  await t.change('garden', { next: 'Dig' });
  await t.reload();
  await t.shows('garden', { next: 'Dig' });
});

check('removed projects can be put back later on', async t => {
  await t.open();
  for (const id of ['garden', 'band']) await t.removeProject(id);
  await t.saved(s => s.board.mine.removed.length === 2);
  await t.reload();
  await expect(t.$('#projMeta')).toContainText('2 projects removed here');
  await t.press('[data-pback]');
  assert.deepEqual(await t.ids(), SMALL.projects.map(p => p.id));
  await t.saved(s => !s.board.mine.removed.length);
  await t.reload();
  assert.deepEqual(await t.ids(), SMALL.projects.map(p => p.id));
  await expect(t.$('[data-pback]')).toHaveCount(0);
});

/* ---------- sharing changes ---------- */
check('an untouched board is exported exactly as it is on GitHub', { board: REAL }, async t => {
  await t.open();
  const out = await t.exported();
  assert.equal(out.text, text(REAL));
  assert.equal(await t.clipboard(), text(REAL));
  await expect(t.$('#projNote')).toContainText('You have no changes of your own');
});

check('an export has my changes, passes the check for publishing, and nothing is left to share once it is on GitHub', async t => {
  await t.open();
  await t.change('garden', { next: 'Dig', blocker: 'Frost' });
  await t.change('', { name: 'Tree house', steps: 'Plans\nWood' });
  await t.removeProject('podcast');
  await t.press((await t.details('rocket')).locator('[data-step]').nth(1));
  await t.$('.agent[data-a=grok] [data-addq] input').fill('My private task');
  await t.$('.agent[data-a=grok] [data-addq] input').press('Enter');
  const out = await t.exported();
  const check = spawnSync(process.execPath, [path.join(__dirname, 'validate.mjs'), out.name], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stdout + check.stderr);
  const f = JSON.parse(out.text), p = Object.fromEntries(f.projects.map(p => [p.id, p]));
  assert.deepEqual(Object.keys(p), ['rocket', 'garden', 'band', 'novel', 'attic', 'tree-house']);
  assert.deepEqual([p.garden.next, p.garden.blocker, p.rocket.steps[1].done, p['tree-house'].steps.length], ['Dig', 'Frost', true, 2]);
  assert.deepEqual(f.queues, SMALL.queues);
  assert.doesNotMatch(out.text, /private/);
  assert.equal(await t.clipboard(), out.text);
  await t.refresh(out.text);
  const s = await t.saved(s => !s.board.mine.added.length);
  assert.deepEqual(s.board.mine, Board.blank());
  await t.shows('garden', { next: 'Dig' });
  await expect(t.$('[data-pundo]')).toHaveCount(0);
  assert.equal((await t.exported()).text, out.text);
  await expect(t.$('.agent[data-a=grok]')).toContainText('My private task');
});

check('on a phone the export goes to the share sheet, without waiting for a slow connection', { only: 'phone' }, async t => {
  await t.context.addInitScript(() => {
    navigator.canShare = d => d.files?.length === 1;
    navigator.share = async d => { window.shared = [d.files[0].name, await d.files[0].text()]; console.log('shared'); };
  });
  await t.open();
  await t.change('garden', { next: 'Dig' });
  t.world.github = 'silent';      // a phone allows sharing only for a moment after the tap
  await Promise.all([t.page.waitForEvent('console', { predicate: m => m.text() === 'shared', timeout: 2e3 }), t.press('#projExport')]);
  const [name, content] = await t.page.evaluate(() => window.shared);
  assert.equal(name, 'projects.json');
  assert.equal(JSON.parse(content).projects[1].next, 'Dig');
});

check('Reload brings in what is new on GitHub and keeps my changes', async t => {
  await t.open();
  await t.change('garden', { next: 'Dig' });
  const theirs = having('garden', { notes: 'Theirs', status: 'Blocked', blocker: 'Snow' });
  theirs.projects.push(project('kite', { next: 'Buy string' }));
  theirs.projects.splice(3, 1);
  theirs.queues.jarvis.unshift(task('j0'));
  t.world.board = theirs;
  await t.press('#projReload');
  await t.shows('kite', { next: 'Buy string' });
  await t.shows('garden', { next: 'Dig', status: 'Blocked', blocker: 'Snow' });
  await expect(t.card('podcast')).toHaveCount(0);
  await expect(t.$('.agent[data-a=grok] li[data-t]').first()).toContainText('Title of j0');
});

check('when both sides changed the same thing it asks, and both answers work', async t => {
  await t.open();
  const take = t.card('rocket').locator('[data-ptake]'), keep = t.card('rocket').locator('[data-pkeep]');
  await t.change('rocket', { next: 'Mine 1' });
  await expect(take).toHaveCount(0);
  await t.refresh(having('rocket', { next: 'Theirs 1' }));
  await t.shows('rocket', { next: 'Mine 1' });
  await expect(keep).toBeVisible();
  await t.press(take);
  await t.shows('rocket', { next: 'Theirs 1' });
  await expect(keep).toHaveCount(0);
  await t.saved(s => !s.board.mine.edits.rocket);
  await t.reload();
  await t.shows('rocket', { next: 'Theirs 1' });
  await t.change('rocket', { next: 'Mine 2' });
  await t.refresh(having('rocket', { next: 'Theirs 2' }));
  await t.press(keep);
  await expect(take).toHaveCount(0);
  await t.shows('rocket', { next: 'Mine 2' });
  await t.saved(s => s.board.mine.edits.rocket?.was.next === 'Theirs 2');
  await t.reload();
  await t.shows('rocket', { next: 'Mine 2' });
  await expect(take).toHaveCount(0);
  assert.equal(JSON.parse((await t.exported()).text).projects[0].next, 'Mine 2');
});

check('a refresh in the background does not disturb a half-typed form', async t => {
  await t.open();
  const add = await t.form('');
  await t.fill(add, { name: 'Half a na' });
  const form = await t.form('rocket'), notes = form.locator('[name=notes]');
  await notes.fill('Half a sent');
  await notes.evaluate(el => el.setSelectionRange(4, 4));
  const theirs = having('rocket', { next: 'Theirs', steps: [{ text: 'Design', done: true }, { text: 'Build', done: true }, { text: 'Fly', done: false }] });
  Object.assign(theirs.projects[1], { next: 'Water' });
  theirs.projects.unshift(project('kite'));
  theirs.queues.claude.push(task('c4'));
  await t.refresh(theirs);
  await t.shows('garden', { next: 'Water' });
  await expect(add.locator('[name=name]')).toHaveValue('Half a na');
  await expect(notes).toHaveValue('Half a sent');
  const typingAt = await t.page.evaluate(() => [document.activeElement.name, document.activeElement.selectionStart]);
  assert.deepEqual(typingAt, ['notes', 4], 'still typing at the same place');
  await t.submit(form);
  await t.shows('rocket', { next: 'Theirs', progress: 67 });
  const { projects } = JSON.parse((await t.exported()).text), rocket = projects.find(p => p.id === 'rocket');
  // Saving the form did not undo what somebody else did meanwhile.
  assert.deepEqual([rocket.notes, rocket.next, rocket.steps[1].done], ['Half a sent', 'Theirs', true]);
});

/* ---------- the assistants ---------- */
const OLD_TASKS = ['What are people saying about the latest tech news?', 'Brainstorm 5 weekend project ideas', 'Draft a weekly meal plan with a shopping list'];
check('the three queues show the real tasks', { board: REAL }, async t => {
  await t.open();
  const { queues } = Board.read(REAL), s = await t.state();
  for (const [queue, a] of Object.entries(AGENT)) {
    const rows = await t.$(`.agent[data-a="${a}"] li[data-t]`).evaluateAll(list => list.map(li => [li.textContent, [...li.classList]]));
    assert.equal(rows.length, queues[queue].length, queue);
    queues[queue].forEach((q, i) => {
      assert.ok(rows[i][0].includes(q.title), q.title);
      assert.ok(rows[i][1].includes(q.status), `${q.title}: ${q.status}`);
    });
    const want = queues[queue].map(q => [q.id, q.project, q.prompt, q.status, q.status === 'working']);
    assert.deepEqual(s.agents[a].map(q => [q.sid, q.pid, q.p, q.base, q.away]), want);
  }
  for (const old of OLD_TASKS) await expect(t.$('body')).not.toContainText(old);
});

const own = (id, t, more) => ({ id, t, s: 'queued', reply: '', ...more });
const OLD_STATE = {
  sample: false, place: null, useGPS: true, weather: null, panel: { open: true, tab: 'grok', full: false }, emails: [{ id: 'e1', from: 'Ann', sub: 'Invoice', p: 'h' }],
  lists: { daily: [{ id: 'd1', t: 'Water the plants', done: true }], weekly: [{ id: 'w1', t: 'Call Ann', done: false }], monthly: [] },
  agents: {
    grok: [own('a1', OLD_TASKS[0]), own('a2', 'My own question')],
    gpt: [own('b1', 'Mine, answered', { s: 'done', reply: 'My answer' }), own('b2', OLD_TASKS[1])],
    claude: [own('c1', OLD_TASKS[2], { s: 'done', reply: 'Soup on Monday' })],
  },
};
check('sample tasks from the first version are cleared away, my own things are not', { saved: OLD_STATE }, async t => {
  await t.open();
  for (const mine of ['My own question', 'Mine, answered', 'My answer', 'Soup on Monday', 'Water the plants', 'Invoice']) await expect(t.$('main')).toContainText(mine);
  for (const old of OLD_TASKS.slice(0, 2)) await expect(t.$('body')).not.toContainText(old);
  for (const [queue, a] of Object.entries(AGENT)) for (const q of SMALL.queues[queue]) await expect(t.$(`.agent[data-a="${a}"]`)).toContainText(q.title);
  const s = await t.saved(s => s.agents.grok.length === 3);
  await t.reload();
  assert.deepEqual((await t.state()).agents, s.agents);
  assert.ok(s.lists.daily[0].done);
});

check('Start takes the first task that waits, with its whole prompt, and none that already runs somewhere else', { board: REAL }, async t => {
  await t.open();
  for (const [queue, a] of Object.entries(AGENT)) {
    const waiting = Board.read(REAL).queues[queue].filter(q => q.status === 'queued'), start = t.$(`.pod[data-a="${a}"] [data-startq]`);
    if (!waiting.length) { await expect(start).toBeDisabled(); continue; }
    const [tab] = await Promise.all([t.context.waitForEvent('page'), t.press(start)]);
    await expect.poll(() => t.world.asked.includes(SITE[a]), { message: SITE[a] + ' opens' }).toBe(true);
    await tab.close();
    assert.equal(await t.clipboard(), waiting[0].prompt);
    const s = await t.saved(s => s.agents[a].some(q => q.s === 'working' && !q.away));
    assert.deepEqual(s.agents[a].filter(q => q.s === 'working' && !q.away).map(q => q.sid), [waiting[0].id]);
  }
});

check('you can hand out one task after the other, and it says so when there is none left', async t => {
  t.world.board = { ...copy(SMALL), queues: { claude: [task('c1'), task('c2'), task('c3')] } };
  await t.open();
  const start = t.$('.pod[data-a="claude"] [data-startq]');
  for (const id of ['c1', 'c2', 'c3']) {
    const [tab] = await Promise.all([t.context.waitForEvent('page'), t.press(start)]);
    await tab.close(); await t.page.bringToFront();
    assert.equal(await t.clipboard(), task(id).prompt);
  }
  await expect(start).toBeDisabled();
  await t.page.evaluate(() => Hud.act({ type: 'start', to: 'claude' }));      // a button in an answer from before
  await expect(t.$('#toast')).toHaveText('Claude has no task waiting.');
});

const BUSY = { ...SMALL, queues: { jarvis: [task('j1', 'working')], chatgpt: [task('g1', 'done')], claude: [task('c1', 'working'), task('c2', 'done')] } };
check('with everything running somewhere else or done there is nothing to start', { board: BUSY }, async t => {
  await t.open();
  for (const a of Object.values(AGENT)) {
    await expect(t.$(`.pod[data-a="${a}"] [data-startq]`)).toBeDisabled();
    await expect(t.$(`.agent[data-a="${a}"] [data-next]`)).toBeDisabled();
  }
});

check('an answer is kept on this device and only "done" is exported', async t => {
  await t.open();
  const row = t.$('.agent[data-a=gpt] li[data-t]').first(), [tab] = await Promise.all([t.context.waitForEvent('page'), t.press(row.locator('[data-run]'))]);
  await tab.close();
  await t.page.bringToFront();
  await t.page.evaluate(() => navigator.clipboard.writeText('SECRET answer'));
  await t.press(row.locator('[data-save]'));
  await expect(row).toContainText('SECRET answer');
  await t.saved(s => s.agents.gpt[0].s === 'done');
  await t.reload();
  await expect(row).toContainText('SECRET answer');
  const out = await t.exported();
  assert.doesNotMatch(out.text, /SECRET/);
  assert.equal(JSON.parse(out.text).queues.chatgpt[0].status, 'done');
});

check('a finished task that is asked again stays finished for everybody, and has its new answer in the end', async t => {
  await t.open();
  const row = t.$('.agent[data-a=gpt] li[data-t]').nth(1), task = s => s.agents.gpt.find(q => q.sid === 'g2'), meta = t.$('#projMeta');
  await t.change('garden', { next: 'Dig' });
  const [tab] = await Promise.all([t.context.waitForEvent('page'), t.press(row.locator('[data-redo]'))]);
  await tab.close();
  await t.page.bringToFront();
  await t.saved(s => task(s).s === 'working');
  await expect(meta).toContainText('1 change is only on this');      // the garden: asking again is nobody else's business
  const out = JSON.parse((await t.exported()).text);
  assert.deepEqual([out.projects[1].next, out.queues.chatgpt[1].status], ['Dig', 'done']);
  await t.page.evaluate(() => navigator.clipboard.writeText('The second answer'));
  await t.press(row.locator('[data-save]'));
  await t.saved(s => task(s).s === 'done');
  await t.refresh(out);      // that export reaches GitHub only now, after the answer
  await expect(row).toContainText('The second answer');
  await expect(row).not.toContainText('another session');
  await expect(meta).not.toContainText('only on this');
  const { s, away } = task(await t.state());
  assert.deepEqual([s, !!away], ['done', false]);
});

check('a deleted task stays away, and a task of my own stays, through refreshes and reloads', async t => {
  await t.open();
  const rows = t.$('.agent[data-a=grok] li[data-t]'), field = t.$('.agent[data-a=grok] [data-addq] input');
  await t.press(rows.first().locator('[data-tdel]'));
  await field.fill('My own');
  await field.press('Enter');
  await expect(rows).toHaveCount(2);
  const theirs = having('garden', { next: 'Water' });
  theirs.queues.jarvis.push(task('j3'));
  await t.refresh(theirs);
  await t.reload();
  const now = (await rows.allTextContents()).join();
  assert.doesNotMatch(now, /Title of j1/);
  for (const s of ['Title of j2', 'Title of j3', 'My own']) assert.ok(now.includes(s), s);
});

check('open in two tabs, what is changed in one is not undone by the other', async t => {
  await t.open();
  const other = Object.assign(new Visitor(t.world, t.browser, t.device), { context: t.context, page: await t.context.newPage(), trouble: t.trouble });
  await other.open();
  await t.page.evaluate(() => { App.add('daily', 'Call Ann'); App.state.voice.name = 'Tim'; });
  await other.saved(s => s.lists.daily.some(i => i.t === 'Call Ann'));
  await expect(other.$('#items')).toContainText('Call Ann');
  await other.refresh(having('garden', { next: 'Water' }));      // it saves something by itself
  const s = await t.state(); assert.ok(s.lists.daily.some(i => i.t === 'Call Ann') && s.voice.name === 'Tim', JSON.stringify(s.lists.daily));
  await t.shows('garden', { next: 'Water' });
  // A tab that slept and never heard of the change catches up when you come back to it.
  await other.page.evaluate(() => { window.asleep = true; addEventListener('storage', e => { if (window.asleep) e.stopImmediatePropagation(); }, true); });
  await t.page.evaluate(() => { localStorage.setItem('command-center.v2', JSON.stringify({ ...App.state, emails: [{ id: 'm1', from: 'Ann', sub: 'Dinner?', p: 'h' }] })); });
  await comeBack(other);
  await expect(other.$('#mailList')).toContainText('Dinner?');
});

check('when the device has no room left to save something, it says so', { trouble: /quota/i }, async t => {
  await t.open('GitHub', '');
  await t.page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); }; App.add('daily', 'One too many'); });
  await expect(t.$('#toast')).toContainText('couldn\u2019t save that');
});

check('a half-typed task survives a refresh in the background', async t => {
  await t.open();
  const field = t.$('.agent[data-a=claude] [data-addq] input');
  await field.fill('Half a ta');
  const theirs = copy(SMALL);
  theirs.queues.claude.push(task('c4'));
  await t.refresh(theirs);
  await expect(t.$('.agent[data-a=claude]')).toContainText('Title of c4');
  await expect(field).toHaveValue('Half a ta');
  await expect(field).toBeFocused();
});

/* ---------- new versions, and no internet ---------- */
const changed = n => ({
  'app.js': file('app.js') + `\ndocument.documentElement.dataset.app = ${n};`,
  'index.html': file('index.html').replace('</main>', `<i id="mark">${n}</i></main>`),
});
const version = async t => [await t.page.evaluate(() => document.documentElement.dataset.app), await t.$('#mark').textContent()];
check('a new version of the page and of the board shows at the next visit', { trouble: /Failed to load resource/ }, async t => {
  // GitHub Pages lets a browser use its own copy for ten minutes. First the proof that this browser does:
  // without the service worker the old page shows.
  const plain = await new Visitor(t.world, t.browser, t.device).arrive({ serviceWorkers: 'block' });
  Object.assign(t.world.site, changed(1));
  await plain.open();
  Object.assign(t.world.site, changed(2));
  await plain.open();
  assert.deepEqual(await version(plain), ['1', '1'], 'the cache is on in this test');
  await plain.context.close();
  t.world.github = 'off';
  await t.open('here');
  await t.installed();
  Object.assign(t.world.site, changed(3));
  t.world.board = { ...having('garden', { next: 'Water' }), updated: daysAgo(0) };
  await t.open(null);
  assert.deepEqual(await version(t), ['3', '3']);
  await t.shows('garden', { next: 'Water' });
});

const OFFLINE = /Failed to load resource|ERR_|could not load/;
check('without internet it still opens, with the board and my changes', { board: REAL, trouble: OFFLINE }, async t => {
  await t.open();
  await t.installed();
  const { projects } = Board.read(REAL), { id } = projects[0];
  await t.list('all');
  await t.change(id, { next: 'Typed before the tunnel' });
  await t.saved(s => s.board.mine.edits[id]);
  await t.goOffline();
  for (const visit of ['reload', 'open']) {
    await t[visit](null);
    await t.shows(id, { next: 'Typed before the tunnel' });      // changed just now, so it is a current one
    await t.list('all');
    assert.deepEqual(await t.ids(), projects.map(p => p.id));
    assert.ok(await t.page.evaluate(() => !!window.THREE && document.body.classList.contains('web')), 'all scripts are there');
  }
  await t.change(id, { next: 'Typed in the tunnel' });
  await t.saved(s => s.board.mine.edits[id].now.next.endsWith('in the tunnel'));
  t.world.down = false;
  await t.context.setOffline(false);
  await t.open();
  await t.shows(id, { next: 'Typed in the tunnel' });
});

check('an error page from the site is neither shown nor saved in place of a good copy', { trouble: OFFLINE }, async t => {
  await t.open();
  await t.installed();
  await t.open();
  for (const status of [500, 404]) {
    t.world.site = { 'app.js': status, 'index.html': status, 'board.js': status, 'projects.json': status };
    await t.open(null);
    assert.deepEqual(await t.ids(), SMALL.projects.map(p => p.id));
    await sleep(500);
  }
  await t.goOffline();
  await t.open(null);
  assert.deepEqual(await t.ids(), SMALL.projects.map(p => p.id));
  t.world.missing = [];
});

// What the workflow on GitHub does: a new version of the page, with its name in the two files that need it.
const publish = (t, n, site = changed(n)) => {
  for (const f of ['sw.js', 'index.html']) site[f] = (site[f] || file(f)).replaceAll('cc-dev', 'cc-' + n);
  t.world.site = site;
};
const comeBack = t => t.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
check('an app that was left open loads a new version when you come back to it, but never while you are in the middle of something', { only: 'phone' }, async t => {
  publish(t, 1);
  await t.open('GitHub', '');
  await t.installed();
  // Things that were typed in a sheet that is closed again don't hold it up.
  const open = what => t.page.evaluate(what => Hud.act(what), what);
  await open({ type: 'settings' });
  await t.$('#setName').fill('Tim');
  await CLOSED(t);
  await open({ type: 'robot', id: 'claude' });
  await t.$('#shText').fill('what are you');
  await CLOSED(t);
  publish(t, 2);
  await comeBack(t);
  await expect(t.$('#mark')).toHaveText('2');
  await expect.poll(() => t.page.evaluate(() => window.Hud?.up)).toBe(true);
  await open({ type: 'settings' });
  publish(t, 3);
  await comeBack(t);
  await expect(t.$('#toast')).toContainText('New version ready');
  assert.deepEqual(await version(t), ['2', '2']);
  await CLOSED(t);
  await comeBack(t);
  await expect(t.$('#mark')).toHaveText('3');
});

check('on a slow connection the files of two versions never mix', { trouble: OFFLINE, only: 'phone' }, async t => {
  publish(t, 1);
  await t.open();
  await t.installed();
  // The new page is there at once, but its app.js takes longer than a saved copy gets to step in. And an icon holds up the new version's own worker.
  publish(t, 2);
  t.world.slow = { 'app.js': 5500, 'icon-512.png': 60e3 };
  await t.open();
  assert.deepEqual(await version(t), ['2', '2']);
  // Without internet there is still only the old version, and all of it.
  await t.goOffline();
  await t.open(null);
  assert.deepEqual(await version(t), ['1', '1']);
});

check('a page that got an old file from the worker of an earlier version repairs itself', { only: 'phone' }, async t => {
  // Up to version cc-3dd17f2b51 that worker knew these files, and did mix versions.
  const FILES = "const FILES = ['./', 'index.html', 'app.js', 'board.js', 'web.js', 'projects.json', 'manifest.json', 'three.min.js', 'icon-192.png', 'icon-512.png'];", worker = file('sw.js').replace(/const FILES = \[[^\]]*\];/, FILES).replace('foreign.add(res)', 'res');
  assert.ok(worker.includes(FILES) && !worker.includes('foreign.add'));
  const before = { 'sw.js': worker, 'index.html': '<!DOCTYPE html><meta name="version" content="cc-dev"><title>Before</title><script src="board.js" defer></script><script src="web.js" defer></script><script src="app.js" defer></script>', 'board.js': 'window.Board = {};', 'app.js': 'document.title = "The app before this one";' };
  for (const [how, slow] of [['the new worker takes over', { 'app.js': 5500 }], ['the new worker is held up', { 'app.js': [5500], 'icon-512.png': 60e3 }]]) {
    publish(t, 1, { ...before });
    const v = await new Visitor(t.world, t.browser, t.device).arrive(), up = () => v.page.evaluate(() => !!window.Hud?.up).catch(() => false);      // it may just be loading again
    await v.page.goto(t.world.base.href);
    await expect(v.page).toHaveTitle('The app before this one');
    await v.installed();
    publish(t, 2, {});
    t.world.slow = slow;
    await v.page.goto(t.world.base.href);
    assert.equal(await up(), false, 'the old file is in use in this test');
    if (how.endsWith('held up')) await expect(v.$('#toast')).toHaveText('Loading the new version\u2026');
    await expect.poll(up, { message: how }).toBe(true);
    v.trouble.length = 0; t.world.slow = {};
    await v.open('GitHub', '');
    assert.deepEqual(v.trouble, []);
    await v.context.close();
  }
});

check('a published update replaces the whole copy for offline use', { trouble: OFFLINE }, async t => {
  const caches = () => t.page.evaluate(() => caches.keys());
  publish(t, 1);
  await t.open();
  await t.installed();
  await expect.poll(caches).toEqual(['cc-1']);
  publish(t, 2);
  await t.open();
  await expect.poll(caches, { message: 'only the new copy is kept' }).toEqual(['cc-2']);
  await t.goOffline();
  await t.open(null);
  assert.deepEqual(await version(t), ['2', '2']);
});

check('GitHub not answering: a first visit shows the copy that came with the page', { trouble: /Failed to load resource/ }, async t => {
  t.world.github = 'off';
  await t.open('here');
  assert.deepEqual(await t.ids(), SMALL.projects.map(p => p.id));
});

check('GitHub saying "too many questions": its mirror is used', { trouble: /status of 403/ }, async t => {
  t.world.github = 'limited';
  await t.open();
  assert.deepEqual(await t.ids(), SMALL.projects.map(p => p.id));
});

check('a mistake in the file on GitHub: the last good board stays, and it says so', async t => {
  await t.open();
  await t.change('garden', { next: 'Dig' });
  const said = await t.$('#projMeta').textContent();
  const reload = async () => {
    const n = t.world.asked.length;
    await t.press('#projReload');
    await expect.poll(() => t.world.asked.slice(n).some(a => a.startsWith('api.github.com'))).toBe(true);
    await expect(t.$('#projReload')).toBeEnabled();
  };
  for (const bad of [text(SMALL).slice(0, 400), '{}', '[]', 'null', '']) {
    t.world.board = bad;
    await reload();
    assert.deepEqual(await t.ids(), SMALL.projects.map(p => p.id));
    await t.shows('garden', { next: 'Dig', status: 'Active' });
    assert.notEqual(await t.$('#projMeta').textContent(), said);
  }
  await t.reload(null);
  await t.shows('garden', { next: 'Dig' });
  t.world.board = having('band', { next: 'Sing' });
  await reload();
  await t.shows('band', { next: 'Sing' });
  await t.shows('garden', { next: 'Dig' });
});

/* ---------- safety and layout ---------- */
const EVIL = '<img src=x onerror="window.hacked=1"><script>window.hacked=1</script><b>bold</b>"\'`${1}';
const EVIL_STATE = {
  sample: false, place: null, useGPS: true, weather: null, emails: [{ id: 'e1', from: EVIL, sub: EVIL, p: 'h' }],
  lists: { daily: [{ id: 'd1', t: EVIL, done: false }], weekly: [], monthly: [] }, agents: { grok: [], gpt: [{ id: 'g1', t: EVIL, s: 'done', reply: EVIL }], claude: [] },
};
const EVIL_BOARD = {
  ...SMALL, updatedBy: EVIL,
  projects: [
    project('a"b\'c<d>', {
      name: EVIL, status: EVIL, owners: [EVIL, 'ChatGPT'], next: EVIL, blocker: EVIL, notes: EVIL, steps: [{ text: EVIL, done: false }],
      repo: 'javascript:window.hacked=1', updated: EVIL,
    }),
    project('__proto__', { name: 'Proto', next: EVIL, repo: 'https://example.com/"onmouseover="window.hacked=1' }),
    project('constructor', { name: 'Con', repo: 'data:text/html,<script>window.hacked=1</script>' }),
  ],
  agents: [{ id: 'quant', name: EVIL, runsOn: EVIL, role: EVIL, status: 'working', now: EVIL, review: EVIL, updated: EVIL }, { id: 'x"><img src=x onerror=window.hacked=1>', name: EVIL, now: EVIL }],
  queues: { jarvis: [{ id: 'q"<b>', project: EVIL, title: EVIL, prompt: EVIL, status: EVIL }], chatgpt: [], claude: [], quant: [{ id: 'z', title: EVIL, prompt: EVIL, status: 'review' }] },
};
const evilFree = async t => {
  const found = await t.page.evaluate(() => [window.hacked, ...[...document.querySelectorAll('main, #sheet, #voice, #toast')]
    .map(s => s.querySelectorAll('img, script, [onerror], [onmouseover], a[href]:not([href^="https://"]):not([href^="#"])').length)]);
  assert.deepEqual(found, [undefined, 0, 0, 0, 0]);
};
check('text from the board is only ever shown as text on the front screen, in the city and in every answer', { board: EVIL_BOARD, saved: { ...copy(EVIL_STATE), panel: { open: false, tab: 'grok', full: false } } }, async t => {
  await t.open('GitHub', '');
  const labels = t.$('#dlabels [data-domain]');
  await expect(labels).toHaveCount(6);
  for (const id of await labels.evaluateAll(list => list.map(b => b.dataset.domain))) {
    await t.page.evaluate(id => Hud.act({ type: 'domain', id }), id);
    await evilFree(t);
  }
  await expect(t.$('#shBody')).toContainText('<img src=x');      // the email, in the last one
  for (const id of ['review', 'running', 'ready']) { await t.page.evaluate(id => Hud.act({ type: 'triage', id }), id); await evilFree(t); }
  await t.press('#shClose');
  await t.go('office');
  await expect(t.$('#rlabels [data-robot]')).toHaveCount(11);
  await evilFree(t);
  await t.page.evaluate(() => Hud.act({ type: 'robot', id: 'quant' }));
  await expect(t.$('#shTitle')).toContainText('<img src=x');
  for (const question of [EVIL, 'what are you working on?', 'what do you need from me?']) {
    await t.$('#shText').fill(question);
    await t.$('#shText').press('Enter');
    await expect(t.$('#shBody .log .it').last()).not.toHaveText('\u2026');
    await evilFree(t);
  }
  await t.press('#shClose');
  await t.go('neural');
  for (const question of [EVIL, 'brief me', 'what needs my review?', 'what is quant doing?', 'read my emails', 'what is on my list?', 'what is running?', 'tell me about ' + EVIL]) {
    await t.$('#prompt').fill(question);
    await t.$('#prompt').press('Enter');
    await expect(t.$('#reply')).not.toHaveText('\u2026');
    await expect(t.$('#reply')).not.toBeEmpty();
    await evilFree(t);
  }
});

check('text from the board is only ever shown as text', { board: EVIL_BOARD }, async t => {
  const safe = () => evilFree(t);
  await t.open();
  await safe();
  const ids = await t.ids();
  assert.equal(ids.length, 3);
  await expect(t.$('.proj').first()).toContainText('<img src=x');
  await expect(t.$('.agent[data-a=grok]')).toContainText('<img src=x');
  await expect(t.card(ids[0]).locator('a.prepo')).toHaveCount(0);
  for (const id of ids) {
    await t.details(id);
    const form = await t.form(id);
    await safe();
    await t.fill(form, { next: EVIL + id });
    await t.submit(form);
    await t.shows(id, { next: EVIL + id });
    await safe();
  }
  const theirs = copy(EVIL_BOARD);
  for (const p of theirs.projects) p.next = EVIL + ' theirs';
  await t.refresh(theirs);
  await expect(t.$('[data-ptake]')).toHaveCount(3);
  await safe();
  await t.press(t.card(ids[1]).locator('[data-ptake]'));
  await safe();
  await t.press(t.card(ids[2]).locator('[data-pkeep]'));
  await safe();
  await t.press((await t.details(ids[0])).locator('[data-step]').first());
  await t.shows(ids[0], { progress: 100 });
  await t.removeProject(ids[0]);
  await safe();
  await t.reload();
  await safe();
});

check('nothing sticks out sideways on a narrow phone', { board: REAL, only: 'phone' }, async t => {
  await t.page.setViewportSize({ width: 360, height: 740 });
  await t.open();
  // The screen and its panels hide what sticks out, so nothing would scroll. This looks at where every element and every
  // line of text on it ends. Only parts that can be scrolled sideways, or that end in "...", may be wider than the screen.
  const fits = async when => {
    await sleep(300);
    // The transparent button over a sign in the 3D city is as big as that sign, and a house at the edge of the picture is only half in it.
    const out = await t.page.evaluate(() => {
      const out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT), range = document.createRange();
      const allowed = el => {
        for (; el !== document.body && !el.matches('.page, #pager'); el = el.parentElement) { const css = getComputedStyle(el); if (/auto|scroll/.test(css.overflowX) && !el.matches('.shbody, #systems, .vtalk, #answer') || css.textOverflow === 'ellipsis') return true; }
        return false;
      };
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const el = n.nodeType === 3 ? n.parentElement : n; if (el.closest('svg, canvas, script, .page[inert], .town:not(.flat) #rlabels .olabel') || !el.checkVisibility({ visibilityProperty: true })) continue;
        range.selectNodeContents(n);
        const r = [...(n === el ? el : range).getClientRects()].find(r => r.width && (r.right > innerWidth + 1 || r.left < -1));
        if (r && !allowed(n === el ? el.parentElement : el)) out.push(`${Math.round(r.left)} to ${Math.round(r.right)}: <${el.tagName.toLowerCase()} class="${el.className}"> ${n.textContent.trim().slice(0, 40)}`);
      }
      return out;
    });
    assert.deepEqual(out.slice(0, 5), [], when);
  };
  await fits('at first');
  for (const page of ['home', 'neural', 'projects', 'office']) {
    await t.go(page);
    if (page === 'projects') { await t.press(t.$('#planList [data-fold]').first()); }
    await fits('on the page ' + page);
  }
  for (const [what, open] of [['a domain', { type: 'domain', id: 'game-forge' }], ['a robot', { type: 'robot', id: 'claude' }], ['a building', { type: 'place', id: 'game-studio' }], ['the priorities', { type: 'triage', id: 'running' }], ['the settings', { type: 'settings' }]]) {
    await t.page.evaluate(what => Hud.act(what), open);
    await fits('with ' + what + ' open');
  }
  await t.press('#shClose');
  await t.press('#navSystems');
  await fits('with the systems open');
  await t.press('#sysClose');
  await t.go('neural');
  await t.$('#prompt').fill('brief me');
  await t.$('#prompt').press('Enter');
  await fits('with an answer');
  await t.press('#answerClose');
  await t.press('#nav [data-voice]');
  await fits('while you talk to Jarvis');
  await t.go('projects');
  for (const width of [320, 360]) for (const list of ['current', 'completed', 'all']) {
    await t.page.setViewportSize({ width, height: 740 });
    await t.list(list);
    await fits(`with the list "${list}", ${width} wide`);
  }
  const ids = await t.ids();
  for (const id of ids) await t.details(id);
  await fits('with all details open');
  const form = await t.form(ids[0]);
  await fits('with a form open');
  await t.fill(form, { name: 'Averyveryverylongnamewithoutasinglespaceinitwhichcannotbewrappednicely', next: 'https://example.com/' + 'long'.repeat(40), blocker: 'x'.repeat(90) });
  await t.submit(form);
  await fits('with very long words');
  await t.refresh(having(ids[0], { next: 'y'.repeat(120), blocker: 'z'.repeat(80) }, REAL));
  await expect(t.card(ids[0]).locator('[data-ptake]')).toBeVisible();
  await fits('with something to settle');
  await t.press(t.card(ids[0]).locator('[data-ptake]'));
  await fits('with a message');
  await t.form('');
  await fits('with the form for a new project');
});

/* ---------- running them ---------- */
const PLACES = ['https://pages.test/command-center/', 'https://board.test/'];

// One check by one visitor. Gives everything that went wrong, and where.
async function visit(c, { world, browser, device, place }) {
  world.reset(copy(c.board || SMALL));
  const t = new Visitor(world, browser, device), found = [];
  try { await t.arrive(c); await c.run(t); await sleep(100); }
  catch (e) {
    const line = /\.run \(.*smoke\.cjs:(\d+)/.exec(e.stack)?.[1], why = e.message.replace(/\x1b\[[0-9;]*m/g, '').split(/\n\s*Call log:/)[0].replace(/\n\s*\n/g, '\n');
    found.push((line ? `line ${line}: ` : '') + why);
    const picture = path.join(TEMP, `${checks.indexOf(c) + 1}-${device}${world.base.pathname.replaceAll('/', '-')}.png`);
    await t.page?.screenshot({ path: picture }).then(() => { place += ` (picture: ${picture})`; }, () => {});
  }
  found.push(...t.trouble.filter(m => !c.trouble?.test(m)));
  found.push(...world.strangers.map(url => 'a request to an address nobody expected: ' + url), ...world.missing.map(url => 'not on the site: ' + url));
  await t.context?.close();
  return [...new Set(found)].map(what => ({ what, place }));
}

(async () => {
  const wanted = process.argv.slice(2).join(' ').toLowerCase(), share = /^(\d+)\/(\d+)$/.exec(wanted);
  const list = checks.filter((c, i) => share ? i % share[2] === share[1] - 1 : c.name.toLowerCase().includes(wanted));
  const me = identity(), visitors = []; let failed = 0;
  // A proxy setting would send the requests past the stand-in server, so this browser does not get to see one.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k)));
  try {
    for (const base of PLACES) for (const device of Object.keys(DEVICES)) {
      const world = new World(base, me); world.reset(SMALL); await new Promise(r => world.server.listen(0, '127.0.0.1', r));
      const v = { world, device, place: `a ${device} at ${world.base.pathname}` }; visitors.push(v);
      const only = `--host-resolver-rules=MAP * 127.0.0.1:${world.server.address().port}`;      // every address there is leads to that server
      v.browser = await chromium.launch({ env, args: [only, '--no-proxy-server', `--ignore-certificate-errors-spki-list=${me.pin}`] });
    }
    for (const c of list) {
      const start = Date.now(), wrong = new Map();      // what went wrong -> where
      for (const base of PLACES) {      // one after the other, so that only two browsers are busy at the same time
        const there = visitors.filter(v => v.world.base.href === base && (!c.only || c.only === v.device));
        for (const { what, place } of (await Promise.all(there.map(v => visit(c, v)))).flat()) wrong.set(what, [...(wrong.get(what) || []), place]);
      }
      if (wrong.size) failed++;
      console.log(`${wrong.size ? 'FAIL' : 'ok  '} ${c.name} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
      for (const [what, places] of wrong) console.log(`     ${what.replaceAll('\n', '\n       ')}\n       on ${places.join('\n       and ')}`);
    }
  } finally {
    for (const { browser, world } of visitors) { await browser?.close(); world.server.close(); world.server.closeAllConnections(); }
    if (!failed) fs.rmSync(TEMP, { recursive: true, force: true });
  }
  const many = list.length + (list.length === 1 ? ' check' : ' checks'), where = `on a phone and on a computer, at ${PLACES.map(p => new URL(p).pathname).join(' and ')}`;
  console.log(!list.length ? `No check has "${wanted}" in its name.` : `${many} ${where}: ` + (failed ? failed + ' failed.' : 'nothing wrong.'));
  process.exitCode = failed || !list.length ? 1 : 0;
})().catch(e => { console.error(e); process.exit(1); });
