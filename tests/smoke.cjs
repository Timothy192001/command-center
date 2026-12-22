// Opens the real page in a browser and uses it the way you would: on a phone and on a computer, at
// /command-center/ (GitHub Pages) and at / (any other host).
//   node tests/smoke.cjs            everything
//   node tests/smoke.cjs export     only the checks with "export" in their name
// Nothing leaves this machine. A small server stands in for the site, GitHub, the weather and the AI
// sites, and a request to any other address is a failure.
const assert = require('node:assert/strict'), crypto = require('node:crypto'), fs = require('node:fs'), https = require('node:https');
const os = require('node:os'), path = require('node:path');
const { execSync, spawnSync } = require('node:child_process');
const Board = require('../board.js');
const { chromium, expect: patient } = (() => {
  const from = where => ({ ...require(where), ...require(where + '/test') });
  try { return from('playwright'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
  try { return from(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')); } catch (e) {}
  console.error('This needs Playwright, a program that drives a browser. It is not part of this repository. Get it once with:\n  npm install -g playwright\n  npx playwright install chromium');
  process.exit(1);
})();
const expect = patient.configure({ timeout: 10e3 });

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
const project = (id, more) => ({
  id, name: id[0].toUpperCase() + id.slice(1), status: 'In Progress', owners: [], next: '', blocker: '', notes: '',
  steps: [], progress: null, repo: '', updated: '2026-12-20', ...more,
});
const task = (id, status = 'queued') => ({ id, project: 'rocket', title: 'Title of ' + id, prompt: `The whole prompt of ${id},\nwith a second line.`, status });
const SMALL = {
  schema: 1, name: 'Test board', updated: '2026-12-20', updatedBy: 'ChatGPT', howToUpdate: ['Edit this file.'],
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
const MIXED = { ...SMALL, projects: [...SMALL.projects, ...REAL.projects.filter(p => !SMALL.projects.some(s => s.id === p.id))] };
const having = (id, fields, board = SMALL) => { board = copy(board); Object.assign(board.projects.find(p => p.id === id), fields); return board; };

/* ---------- the outside world ----------
   Every address leads to this one server. Playwright's own way to fake answers (context.route) switches
   the browser's cache off, and the cache is exactly what the "next visit" checks are about. */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png' };
const days = [0, 1, 2, 3, 4, 5].map(n => `2026-12-${21 + n}`);
const FORECAST = {
  current: { temperature_2m: 71.4, apparent_temperature: 70, relative_humidity_2m: 40, weather_code: 2, wind_speed_10m: 5, wind_direction_10m: 200 },
  daily: { time: days, weather_code: days.map(() => 0), temperature_2m_max: days.map(() => 75), temperature_2m_min: days.map(() => 55) },
};
const OUTSIDE = {
  'api.open-meteo.com/v1/forecast': FORECAST,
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
  // fonts: 'on' or 'silent'. down: no internet at all.
  reset(board) { Object.assign(this, { board, site: {}, github: 'on', fonts: 'on', down: false, asked: [], strangers: [], missing: [] }); }
  unplug() { this.down = true; this.server.closeAllConnections(); }

  answer(req, res) {
    const url = new URL(req.url, 'https://' + req.headers.host), at = url.hostname + url.pathname; this.asked.push(at);
    const send = (body, type = '.json', headers = {}, status = 200) => {
      res.writeHead(status, { 'Content-Type': TYPES[type] || 'text/plain; charset=utf-8', ...headers }); res.end(body);
    };
    const open = { 'Access-Control-Allow-Origin': '*' };
    if (url.origin === this.base.origin) return this.page(url, req, send);
    if (OUTSIDE[at]) return send(JSON.stringify(OUTSIDE[at]), '.json', open);
    if (at === 'fonts.googleapis.com/css2') return this.fonts === 'silent' || send('', '.css', { ...open, 'Content-Type': 'text/css' });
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
  // The site itself, with the headers GitHub Pages sends: a browser may use its own copy for ten minutes without asking.
  page(url, req, send) {
    const name = url.pathname.startsWith(this.base.pathname) ? decodeURIComponent(url.pathname.slice(this.base.pathname.length)) || 'index.html' : '../';
    let body = this.site[name] ?? (name === 'projects.json' ? text(this.board) : undefined);
    if (body === undefined && !name.includes('..')) try { body = fs.readFileSync(path.join(ROOT, name)); } catch (e) {}
    if (body === undefined) { this.missing.push(url.pathname); return send('Not found', '.html', {}, 404); }
    if (typeof body === 'number') return send('Try again later', '.html', {}, body);
    const ETag = `"${crypto.createHash('md5').update(body).digest('hex')}"`, same = req.headers['if-none-match'] === ETag;
    send(same ? undefined : body, path.extname(name), { 'Cache-Control': 'max-age=600', ETag }, same ? 304 : 200);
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
    this.context.setDefaultTimeout(10e3);
    this.context.on('console', m => m.type() === 'error' && this.trouble.push('error in the console: ' + m.text()));
    this.context.on('weberror', e => this.trouble.push('error on the page: ' + (e.error().stack || e.error().message)));
    const lost = (r, why) => r.url().startsWith(origin) && why !== 'net::ERR_ABORTED' && this.trouble.push(`could not load ${r.url()}: ${why}`);
    this.context.on('requestfailed', r => lost(r, r.failure()?.errorText));
    this.context.on('response', r => r.status() >= 400 && lost(r, r.status()));
    this.page = await this.context.newPage(); return this;
  }
  $(selector) { return this.page.locator(selector); }
  press(what) { what = typeof what === 'string' ? this.$(what) : what; return this.phone ? what.tap() : what.click(); }
  // A visit from a bookmark, and a reload. Both wait for the board; `from` is where it has to come from this time.
  async open(from = 'GitHub') {
    const since = Date.now();
    await this.page.goto('about:blank');
    await this.page.goto(this.world.base.href);
    await this.ready(from, since);
  }
  async reload(from = 'GitHub') { const since = Date.now(); await this.page.reload(); await this.ready(from, since); }
  async ready(from, since) {
    await expect(this.$('#projGrid .proj').first()).toBeVisible();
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
    for (const end = Date.now() + 10e3; ; await sleep(50)) {
      const s = await this.state(); if (s && test(s)) return s;
      if (Date.now() > end) throw new Error('This was not saved on the device: ' + test);
    }
  }
  async installed(timeout = 10e3) {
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
  await expect(t.$('#fonts')).toHaveAttribute('media', 'all');      // the web fonts are switched on once they are there
  await t.installed();
  await t.open();
  await expect(t.$('#wxTemp')).toHaveText('71\u00b0');
  await t.$('#loc').fill('Testville, TX');
  await t.$('#loc').press('Enter');
  await expect(t.$('#wxNote')).toContainText('Set city');
});

check('a font server that never answers does not keep the page blank, or without a copy for offline use', async t => {
  t.world.fonts = 'silent';
  await t.page.goto(t.world.base.href, { waitUntil: 'commit' });      // the page never counts as loaded now
  await expect(t.$('#projGrid .proj').first()).toBeVisible({ timeout: 5e3 });
  const painted = () => t.page.evaluate(() => performance.getEntriesByName('first-contentful-paint').length);
  await expect.poll(painted, { message: 'something is painted' }).toBe(1);
  await t.installed(15e3);
});

check('every project is there with its status, progress, next step, blocker and link', { board: MIXED }, async t => {
  await t.open();
  const { projects } = Board.read(MIXED);
  assert.deepEqual(await t.ids(), projects.map(p => p.id));
  for (const p of projects) {
    const done = p.steps.filter(s => s.done).length, progress = p.steps.length ? Math.round(done / p.steps.length * 100) : p.progress;
    const link = p.repo && (p.repo.includes('://') ? p.repo : 'https://github.com/' + p.repo);
    await t.shows(p.id, { name: p.name, status: p.status, blocker: p.blocker, progress, link, ...(p.next && { next: p.next }) });
    for (const owner of p.owners) await expect(t.card(p.id)).toContainText(owner);
    const more = await t.details(p.id);
    await expect(more).toContainText(p.notes);
    await expect(more.locator('[data-step]')).toHaveCount(p.steps.length);
    await expect(more.locator('[data-step]:checked')).toHaveCount(done);
  }
});

check('every filter, and every pair of filters, shows exactly the right projects', { board: MIXED }, async t => {
  await t.open();
  const { projects } = Board.read(MIXED), who = { All: /^/, Claude: /claude/i, ChatGPT: /chatgpt|astro/i, Jarvis: /jarvis|grok/i, Timothy: /^timothy/i };
  for (const st of ['All', 'In Progress', 'Blocked', 'Automated', 'Queued']) {
    await t.press(`#projStatus [data-st="${st}"]`);
    for (const ow of Object.keys(who)) {
      await t.press(`#projOwner [data-ow="${ow}"]`);
      const right = p => (st === 'All' || p.status === st || (st === 'In Progress' && p.status === 'Active')) && (ow === 'All' || p.owners.some(o => who[ow].test(o)));
      await expect.poll(() => t.ids(), { message: `${st} + ${ow}` }).toEqual(projects.filter(right).map(p => p.id));
      const pressed = t.$('#projStatus [aria-pressed=true], #projOwner [aria-pressed=true]');
      assert.deepEqual(await pressed.evaluateAll(list => list.map(b => b.dataset.st || b.dataset.ow)), [st, ow]);
    }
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
  t.world.board = { ...having('garden', { next: 'Water' }), updated: '2026-12-21' };
  await t.open(null);
  assert.deepEqual(await version(t), ['3', '3']);
  await t.shows('garden', { next: 'Water' });
});

const OFFLINE = /Failed to load resource|ERR_|could not load/;
check('without internet it still opens, with the board and my changes', { board: REAL, trouble: OFFLINE }, async t => {
  await t.open();
  await t.installed();
  const { projects } = Board.read(REAL), { id } = projects[0];
  await t.change(id, { next: 'Typed before the tunnel' });
  await t.saved(s => s.board.mine.edits[id]);
  await t.goOffline();
  for (const visit of ['reload', 'open']) {
    await t[visit](null);
    assert.deepEqual(await t.ids(), projects.map(p => p.id));
    await t.shows(id, { next: 'Typed before the tunnel' });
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

check('a published update replaces the whole copy for offline use', { trouble: OFFLINE }, async t => {
  const publish = n => {
    t.world.site = changed(n);
    for (const f of ['sw.js', 'index.html']) t.world.site[f] = (t.world.site[f] || file(f)).replaceAll('cc-dev', 'cc-' + n);
  };
  const caches = () => t.page.evaluate(() => caches.keys());
  publish(1);
  await t.open();
  await t.installed();
  await expect.poll(caches).toEqual(['cc-1']);
  publish(2);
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
  queues: { jarvis: [{ id: 'q"<b>', project: EVIL, title: EVIL, prompt: EVIL, status: EVIL }], chatgpt: [], claude: [] },
};
check('text from the board is only ever shown as text', { board: EVIL_BOARD }, async t => {
  const safe = async () => {
    const found = await t.page.evaluate(() => [window.hacked, ...[...document.querySelectorAll('#projects, #office, #ai')]
      .map(s => s.querySelectorAll('img, script, [onerror], [onmouseover], a[href]:not([href^="https://"]):not([href^="#"])').length)]);
    assert.deepEqual(found, [undefined, 0, 0, 0]);
  };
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
  // The page and its panels hide what sticks out, so nothing would scroll. This looks at where every element and every
  // line of text ends. Only parts that can be scrolled sideways, or that end in "...", may be wider than the screen.
  const fits = async when => {
    await sleep(300);
    const out = await t.page.evaluate(() => {
      const out = [], walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT), range = document.createRange();
      const allowed = el => {
        for (; el !== document.body; el = el.parentElement) { const css = getComputedStyle(el); if (/auto|scroll/.test(css.overflowX) || css.textOverflow === 'ellipsis') return true; }
        return false;
      };
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const el = n.nodeType === 3 ? n.parentElement : n; if (el.closest('svg, canvas')) continue;
        range.selectNodeContents(n);
        const r = [...(n === el ? el : range).getClientRects()].find(r => r.width && (r.right > innerWidth + 1 || r.left < -1));
        if (r && !allowed(n === el ? el.parentElement : el)) out.push(`${Math.round(r.left)} to ${Math.round(r.right)}: <${el.tagName.toLowerCase()} class="${el.className}"> ${n.textContent.trim().slice(0, 40)}`);
      }
      return out;
    });
    assert.deepEqual(out.slice(0, 5), [], when);
  };
  await fits('at first');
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
  const wanted = process.argv.slice(2).join(' ').toLowerCase(), list = checks.filter(c => c.name.toLowerCase().includes(wanted));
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
