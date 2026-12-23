// Opens the page in WebKit, the engine every browser on an iPhone uses, because Chromium does not lay out everything the same way.
//   xvfb-run -a -s "-screen 0 1500x1100x24" node tests/webkit.cjs
// Needs Linux with the package webkit2gtk-driver (Ubuntu, Debian). It drives WebKit's own small browser. That one can't listen or
// speak and has no touch screen: talking and swiping are in tests/smoke.cjs. Nothing leaves this machine.
const assert = require('node:assert/strict'), fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path'), { execSync, spawn } = require('node:child_process');
const ROOT = path.join(__dirname, '..'), file = f => fs.readFileSync(path.join(ROOT, f)), sleep = ms => new Promise(r => setTimeout(r, ms)), PHONE = [390, 844], PORT = 4400 + process.pid % 1000;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' }, BOARD = JSON.parse(file('projects.json'));
const browser = execSync("ls /usr/lib/*/webkit2gtk-4.*/MiniBrowser /usr/libexec/webkit2gtk-4.*/MiniBrowser 2>/dev/null || true").toString().split('\n')[0];
if (!browser) { console.error('WebKit is not here. On Ubuntu or Debian: sudo apt install webkit2gtk-driver xvfb'); process.exit(1); }

// Comes before the page's own scripts: it notes every error, and answers for GitHub. Everybody else outside stays silent.
const FIRST = `window.trouble = []; addEventListener('error', e => trouble.push(e.message || 'could not load ' + (e.target.src || e.target.href)), true); addEventListener('unhandledrejection', e => trouble.push(String(e.reason?.stack || e.reason)));
  addEventListener('securitypolicyviolation', e => trouble.push('not allowed: ' + e.blockedURI)); const real = window.fetch;
  window.fetch = (url, how) => { const u = new URL(url, location); return u.origin === location.origin ? real.call(window, url, how) : u.host === 'api.github.com' ? real.call(window, 'projects.json').then(r => r.text()).then(t => Response.json({ encoding: 'base64', content: btoa(String.fromCharCode(...new TextEncoder().encode(t))) })) : Promise.reject(new TypeError('no internet in this test')); };`;
let version = 'cc-1', reachable = true;      // what is published now, and whether the site can be reached
const site = http.createServer((req, res) => {
  if (!reachable) return req.socket.destroy();
  let f = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html', body;
  // The window can't be as narrow as a phone. So the page is in a frame that is.
  if (f === 'phone.html') body = `<!DOCTYPE html><style>body{margin:0}iframe{border:0;display:block;width:${PHONE[0]}px;height:${PHONE[1]}px}</style><iframe src="./"></iframe>`; else if (f === 'first.js') body = FIRST;
  else { try { body = file(f); } catch (e) { res.writeHead(404); return res.end(); } if (/^(index\.html|sw\.js)$/.test(f)) body = body.toString().replace('cc-dev', version).replace('<script', '<script src="first.js"></script><script'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain', 'Cache-Control': 'max-age=600' }); res.end(body);
});

(async () => {
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-webkit-')), folders = Object.fromEntries(['HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_CONFIG_HOME'].map(k => [k, home]));
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))), ...folders, LIBGL_ALWAYS_SOFTWARE: '1', NO_AT_BRIDGE: '1' };
  const driver = spawn('WebKitWebDriver', ['--port=' + PORT], { env, stdio: 'ignore' });
  driver.on('error', () => { console.error('WebKitWebDriver is missing. On Ubuntu or Debian: sudo apt install webkit2gtk-driver'); process.exit(1); });
  const ask = async (method, where, body) => {
    const r = await fetch(`http://127.0.0.1:${PORT}${where}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }), { value } = await r.json();
    if (!r.ok) throw new Error(`${value?.error}: ${value?.message}`); return value;
  };
  const until = async (what, test, ms = 20e3) => { for (const end = Date.now() + ms; ;) { let last; try { last = await test(); if (last) return last; } catch (e) { last = e.message; } if (Date.now() > end) throw new Error(`${what}: not within ${ms / 1000} seconds (${JSON.stringify(last)})`); await sleep(150); } };
  let at = '', failed = 0;
  const js = script => ask('POST', at + '/execute/sync', { script, args: [] });
  const open = async () => { await ask('POST', at + '/url', { url: `http://127.0.0.1:${site.address().port}/phone.html` }); await ask('POST', at + '/frame', { id: 0 }); await until('the page starts', () => js('return !!(window.Hud && Hud.up)')); };
  const tap = async css => { const el = await ask('POST', at + '/element', { using: 'css selector', value: css }); await ask('POST', `${at}/element/${Object.values(el)[0]}/click`, {}); };
  const check = async (name, run) => { try { await run(); console.log('ok   ' + name); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.replaceAll('\n', '\n     ')}`); } };
  // What you see of a sheet: its title, how much room its contents have, and how much they need.
  const sheet = () => js(`const b = document.getElementById('shBody'); return { open: document.getElementById('sheet').open, title: document.getElementById('shTitle').textContent, room: b.clientHeight, needs: b.scrollHeight, wide: b.scrollWidth - b.clientWidth }`);
  const close = async () => { await js(`document.getElementById('shClose').click()`); await until('the sheet is closed', async () => !(await sheet()).open); };

  const OVERLAPS = require('./overlaps.cjs');
  try {
    await until('the driver is ready', () => ask('GET', '/status'));
    const session = await ask('POST', '/session', { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: browser, args: ['--automation'] } } } });
    at = '/session/' + session.sessionId;
    await ask('POST', at + '/window/rect', { width: 480, height: 1000 });

    await check('the projects page starts with the greeting, three pills and everything in the list, each of which opens in place', async () => {
      await open();
      assert.deepEqual(await js('return [innerWidth, innerHeight]'), PHONE);
      await js(`Hud.goto('projects', true)`); const n = await js(`return document.querySelectorAll('#planList .prow').length`); assert.ok(n >= 5, n + ' things');
      await js(`document.querySelector('#planList .prow').click()`);
      await until('it has opened', () => js(`const li = document.querySelector('#planList li'), h = document.getElementById('board'); return li.classList.contains('open') && li.querySelector('.pfold').offsetHeight > 60 && h.scrollWidth <= h.clientWidth`));
      await js(`document.querySelector('#planList .prow').click()`);
    });

    await check('the neural map moves in 3D, with all six domains on it', async () => {
      await js(`Hud.goto('neural', true)`);
      const frames = () => js('return Hud.scenes.neural.stats().frames'), before = await until('the 3D is there', frames);
      await until('it moves', async () => await frames() > before + 5);
      await until('all domains are in view', () => js(`return [...document.querySelectorAll('#dlabels [data-domain]')].filter(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && +getComputedStyle(b).opacity > .2; }).length === 6`));
    });

    // The strip rests on this page, and nothing else can be reached.
    const rests = page => until(page + ' is the page you see', () => js(`const p = document.getElementById('pager'), all = [...document.querySelectorAll('.page')]; return Hud.page === '${page}' && all.every((x, i) => x.dataset.page === '${page}' ? !x.inert && Math.abs(p.scrollLeft - i * p.clientWidth) < 2 : x.inert)`), 6e3);
    await check('a page that was swiped to is the open one', async () => {
      for (const [n, page] of [[1, 'neural'], [2, 'projects'], [3, 'office'], [0, 'home']]) {
        await js(`const p = document.getElementById('pager'); p.scrollTo({ left: ${n} * p.clientWidth, behavior: 'smooth' })`);      // what is left of a swipe once the finger is gone
        await rests(page);
      }
    });

    // WebKit forgets some of the glides that start in the middle of another one, most of them after about a quarter of a second.
    await check('two quick taps lead to the second page', async () => {
      for (let i = 0; i < 6; i++) for (const [first, second] of [['office', 'projects'], ['projects', 'office']]) {
        await js(`Hud.goto('home', true)`); await rests('home'); await sleep(200);
        await js(`const press = to => document.querySelector('#nav [data-goto=' + to + ']').click(); press('${first}'); setTimeout(press, 250, '${second}')`); await sleep(300); await rests(second);
      }
      await js(`Hud.goto('home', true)`); await rests('home');
    });

    await check('every sheet has room for what is in it', async () => {
      for (const [what, title] of [["{ type: 'domain', id: 'game-forge' }", 'GAME FORGE'], ["{ type: 'triage', id: 'running' }", 'PRIORITIES'], ["{ type: 'settings' }", 'SETTINGS'], ["{ type: 'robot', id: 'claude' }", 'Claude Max'], ["{ type: 'robot', id: 'quant' }", 'Quant']]) {
        await js(`Hud.act(${what})`); await sleep(600);
        const s = await sheet();
        assert.ok(s.open && s.title === title && s.wide <= 1 && s.room >= Math.min(s.needs - 1, 380), `${title}: ${JSON.stringify(s)}`);
        await close();
      }
    });

    await check('the city has its ten AIs and seven buildings, everybody moves, and they answer', async () => {
      await tap('#nav [data-goto=office]');
      await until('the city is drawn', () => js(`return Hud.page === 'office' && Hud.scenes.city.stats().robots === 10 && Hud.scenes.city.stats().places === 7 && document.querySelectorAll('#rlabels [data-office]').length === 3 && document.querySelectorAll('#rlabels [data-robot]').length === 10`));
      const at = () => js('return Hud.scenes.city.actors().map(a => a.x + a.z)'), before = await at(); await until('somebody walks', async () => (await at()).filter((v, i) => Math.abs(v - before[i]) > .5).length >= 3);
      console.log('     ' + JSON.stringify(await js('return Hud.scenes.city.stats()')));
      assert.deepEqual(await js(`${OVERLAPS} return overlaps()`), [], 'names lie on top of each other');
      // Two fingers apart zoom in, and the button shows the whole town again.
      await js(`const c = document.getElementById('officeCv'), f = (type, id, x, y) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, bubbles: true, clientX: x, clientY: y, button: 0 }));
        f('pointerdown', 1, 170, 400); f('pointerdown', 2, 220, 400); for (let i = 1; i <= 10; i++) { f('pointermove', 1, 170 - i * 7, 400); f('pointermove', 2, 220 + i * 7, 400); } f('pointerup', 1, 100, 400); f('pointerup', 2, 290, 400);`);
      await until('it is zoomed in', () => js('return Hud.scenes.city.view().zoom > 2 && !document.getElementById("cityFit").disabled'));
      await js(`document.getElementById('cityFit').click()`); await until('the whole town is back', () => js('return !Hud.scenes.city.view().moved'));
      await js(`document.querySelector('#rlabels [data-place=game-studio]').click()`);
      await until('the Game Studio opens', () => js(`return document.getElementById('shTitle').textContent === 'GAME STUDIO'`)); await close();
      await js(`document.querySelector('#rlabels [data-office=grok]').click()`);
      await until('Grok HQ opens', () => js(`return document.getElementById('shTitle').innerText.toUpperCase() === 'GROK HQ' && document.querySelectorAll('#shBody .desk').length === 4`));
      await js(`Hud.act({ type: 'robot', id: 'claude' })`);
      await until('it says where it is', () => js(`return document.querySelector('#shBody .where').textContent.length > 5`));
      await js(`document.getElementById('shText').value = 'what are you working on'; document.getElementById('shAsk').requestSubmit()`);
      await until('it answers', () => js(`return document.getElementById('shBody').innerText.includes('what are you working on') && document.querySelectorAll('#shBody .log p, #shBody .log > *').length >= 2`));
      await close();
    });

    await check('the projects page has every project, and nothing sticks out', async () => {
      await tap('#nav [data-goto=projects]');
      await until('it is open', () => js(`return Hud.page === 'projects'`));
      // It opens with the current ones. All and Completed are one press away.
      const press = list => js(`document.querySelector('#projLists [data-pv="${list}"]').click(); return document.querySelectorAll('#projGrid .proj').length`), count = list => js(`return +document.querySelector('#projLists [data-pv="${list}"] b').textContent`);
      assert.equal(await js(`return document.querySelector('#projLists [aria-pressed=true]').dataset.pv`), 'current');
      for (const list of ['completed', 'current', 'all']) assert.equal(await press(list), await count(list), list);
      assert.equal(await count('all'), BOARD.projects.length);
      assert.ok(await js(`const b = document.getElementById('board'); return b.scrollWidth <= b.clientWidth && b.scrollHeight > b.clientHeight`));
    });

    await check('the city page switches to the small office and back', async () => {
      await tap('#nav [data-goto=office]');
      const frames = name => js(`return Hud.scenes.${name} ? Hud.scenes.${name}.stats().frames : 0`);
      const moves = async name => { const f = await frames(name); await until(`the ${name} is drawn`, async () => await frames(name) > f + 2); };
      await tap('#townView [data-town=office]'); await moves('office');
      assert.equal(await js(`return document.querySelectorAll('#desks [data-robot]').length`), 10);
      await tap('#townView [data-town=city]'); await moves('city');
    });

    await check('voice mode answers what you type or dictate', async () => {
      await tap('#nav [data-voice]');
      await until('it is open', () => js(`return Hud.page === 'home' && !document.getElementById('vOrb').classList.contains('flat')`));
      await js(`document.getElementById('vText').value = 'what needs my review'; document.getElementById('vForm').requestSubmit()`);
      await until('he answers', () => js(`return document.getElementById('vYou').textContent.includes('what needs my review') && document.getElementById('vSays').textContent.length > 20`));
      assert.ok(await js(`const s = document.querySelector('.vtalk'), o = document.getElementById('vOrb').getBoundingClientRect(), b = document.getElementById('vMic').getBoundingClientRect(); return s.clientHeight > 80 && o.height > 120 && b.bottom <= innerHeight`), 'something has no room');
    });

    await check('it opens without internet, and shows a new version once there is one', async () => {
      const shows = () => js(`return document.querySelector('meta[name=version]').content`), saved = () => js(`return window.kept`);
      const ready = v => until('its files are saved', async () => { await js(`caches.keys().then(k => { window.kept = k.join() + (navigator.serviceWorker.controller ? '' : ' (not in charge yet)'); })`); return await saved() === v; });
      await open(); await ready('cc-1');
      reachable = false; site.closeAllConnections();
      // The frame around it is only there for this test and is not saved, so the page itself has to do.
      await ask('POST', at + '/url', { url: `http://127.0.0.1:${site.address().port}/` });
      await until('it starts', () => js('return !!(window.Hud && Hud.up)')); assert.equal(await shows(), 'cc-1');
      // WebKit forgets a new version if the page that asked for it is left in that very moment, so this one is left first.
      await ask('POST', at + '/url', { url: 'about:blank' }); await sleep(300);
      reachable = true; version = 'cc-2';
      await open(); assert.equal(await shows(), 'cc-2');
      await ready('cc-2');
    });

    await check('no errors on the way', async () => assert.deepEqual(await js('return window.trouble'), []));
  } catch (e) { failed++; console.error(e); }
  finally { if (at) await ask('DELETE', at).catch(() => {}); driver.kill(); site.close(); site.closeAllConnections(); fs.rmSync(home, { recursive: true, force: true }); }
  console.log(failed ? failed + ' failed.' : 'The page works in WebKit.'); process.exitCode = failed ? 1 : 0;
})();
