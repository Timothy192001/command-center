// Starts the real desktop app with a throwaway data folder and uses it the way you would.
//   node tests/desktop.cjs                    (Linux without a screen: xvfb-run -a node tests/desktop.cjs)
// Needs Playwright (see tests/smoke.cjs) and Electron, which "npm ci" in desktop/ installs. To use
// another copy of Electron, put its path in the ELECTRON environment variable.
// This file is loaded twice: by Node as the test, and by the app, before its own code, as a stand-in
// for the outside world. So nothing leaves this machine, and your real saved data is never opened.
const assert = require('node:assert/strict'), fs = require('node:fs'), net = require('node:net'), os = require('node:os'), path = require('node:path');
const { execSync, spawn, spawnSync } = require('node:child_process'), { pathToFileURL } = require('node:url');
const ROOT = path.join(__dirname, '..'), DESKTOP = path.join(ROOT, 'desktop');

/* ---------- inside the app ---------- */
function standIn() {
  const { app, dialog, session, shell } = require('electron'), dir = process.env.CC_TEST_FOLDER, data = path.join(dir, 'data');
  app.setPath('userData', data); if (app.getPath('userData') !== data) app.exit(1);
  const seen = globalThis.standIn = { asked: [], errors: [], opened: [], saveTo: '' };
  app.on('web-contents-created', (_e, page) => page.getType() === 'window' && page.on('console-message', e => e.level === 'error' && seen.errors.push(e.message)));
  dialog.showSaveDialog = async () => ({ canceled: !seen.saveTo, filePath: seen.saveTo });
  shell.openExternal = async url => { seen.opened.push(url); };
  if (process.env.CC_TEST_DEAD) return;      // then nobody answers, and every address leads to a server that says nothing

  // A chat page that answers as soon as Enter is pressed. What was asked stays in its log, like on the real sites.
  const chat = name => `<!DOCTYPE html><title>${name}</title><div id="log"></div><textarea style="width:300px;height:80px"></textarea><script>
    const box = document.querySelector('textarea');
    const say = t => { const p = document.createElement('p'); p.style.whiteSpace = 'pre-wrap'; p.innerText = t; document.getElementById('log').append(p); };
    box.onkeydown = e => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); window.asked = box.value; say(box.value); box.value = ''; setTimeout(say, 200, 'SECRET answer of ${name}');
    };</script>`;
  const html = text => new Response(text, { headers: { 'Content-Type': 'text/html' } }), json = x => Response.json(x);
  const days = [1, 2, 3, 4, 5, 6].map(n => '2026-12-2' + n), onGitHub = () => fs.readFileSync(path.join(dir, 'github.json'));
  const answers = {
    'api.open-meteo.com': () => json({
      current: { temperature_2m: 71, apparent_temperature: 70, relative_humidity_2m: 40, weather_code: 2, wind_speed_10m: 5, wind_direction_10m: 200 },
      daily: { time: days, weather_code: days.map(() => 0), temperature_2m_max: days.map(() => 75), temperature_2m_min: days.map(() => 55) },
    }),
    'api.bigdatacloud.net': () => json({ city: 'Testville' }),
    'get.geojs.io': () => json({ city: 'Testville', region: 'Texas', latitude: '30', longitude: '-97' }),
    'api.github.com': () => json({ encoding: 'base64', content: onGitHub().toString('base64').replace(/.{60}/g, '$&\n') }),
    'raw.githubusercontent.com': () => new Response(onGitHub()),
  };
  for (const name of ['grok.com', 'chatgpt.com', 'claude.ai']) answers[name] = () => html(chat(name));
  const answer = request => {
    const { hostname } = new URL(request.url); seen.asked.push(hostname);
    try { return answers[hostname](); } catch (e) { return new Response('', { status: 500 }); }      // also when there is no github.json yet
  };
  app.whenReady().then(() => {
    for (const s of [session.defaultSession, session.fromPartition('persist:ai')]) for (const scheme of ['https', 'http']) s.protocol.handle(scheme, answer);
  });
}

/* ---------- the test ---------- */
async function test() {
  const { Board, _electron, executablePath } = needs(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-desktop-'));
  const github = path.join(dir, 'github.json'), STATE = path.join(dir, 'data', 'state.json');
  const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'projects.json'), 'utf8')), { projects, queues } = Board.read(REAL), first = projects[0].id;
  const sleep = ms => new Promise(r => setTimeout(r, ms)), text = board => JSON.stringify(board, null, 2) + '\n';
  const until = async (what, get, ms = 15e3) => {
    for (const end = Date.now() + ms; ; await sleep(100)) {
      let v; try { v = await get(); } catch (e) {}
      if (v) return v;
      if (Date.now() > end) throw new Error('waited in vain until ' + what);
    }
  };
  const state = test => () => { const s = JSON.parse(fs.readFileSync(STATE, 'utf8')); return test(s) && s; };

  let app, page, failed = 0;
  const quit = async () => { const was = app; app = null; if (was) await Promise.race([was.close().catch(() => {}), sleep(10e3)]); };
  // The switches make sure that nothing the stand-in misses can get out, let machines without a graphics card draw the 3D, and give
  // them a pretend microphone and camera. Whether the page may use those is still up to the app.
  // With `dead`, the port of a server that never says anything, that is where every address leads. `there`: what shows that it is ready.
  const start = async (dead, there = '#projGrid .proj') => {
    await quit();
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))), CC_TEST_FOLDER: dir, ...(dead && { CC_TEST_DEAD: '1' }) };
    const args = ['-r', __filename, `--host-resolver-rules=MAP * ${dead ? '127.0.0.1:' + dead : '~NOTFOUND'}`, '--no-proxy-server', '--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', DESKTOP];
    app = await _electron.launch({ executablePath, env, args, chromiumSandbox: process.getuid?.() !== 0 });      // the root user has to do without the sandbox
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), path.join(dir, 'data'));
    page = await app.firstWindow(); page.setDefaultTimeout(15e3);
    await page.locator(there).first().waitFor();
  };
  // Most of this is about the projects page. The app opens on the front screen.
  const projectsPage = async () => { await page.locator('#tabs [data-goto=projects]').click(); await until('the projects page is there', () => page.evaluate(() => !document.getElementById('board').inert)); };
  const inApp = (run, arg) => app.evaluate(run, arg), card = id => page.locator(`.proj[data-pid="${id}"]`), tasks = a => page.locator(`.agent[data-a="${a}"] li[data-t]`);
  const noErrors = async () => assert.deepEqual(await inApp(() => globalThis.standIn.errors.splice(0)), []);
  const check = async (name, run) => {
    try { await run(); console.log('ok   ' + name); }
    catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split(/\n\s*Call log:/)[0].replaceAll('\n', '\n     ')}`); }
  };

  try {
    await check('the first start without internet shows the board that came with the app', async () => {
      await start();
      await until('the board is shown', state(s => s.board.from === 'here'));
      assert.equal(await page.locator('#projLists [data-pv=all] b').textContent(), String(projects.length));
    });

    await check('a connection that never answers does not hold up the page, and is given up after 15 seconds', async () => {
      const server = net.createServer(() => {}); await new Promise(r => server.listen(0, '127.0.0.1', r));
      try {
        await start(server.address().port);
        const shown = await page.evaluate(() => performance.now());      // since the window began to load
        assert.ok(shown < 5e3, `the projects took ${Math.round(shown)} ms to show`);
        const [how, after] = await page.evaluate(async () => {
          const since = Date.now(), ask = window.cc.getJSON('https://get.geojs.io/v1/ip/geo.json').then(() => 'answered', () => 'given up');
          return [await Promise.race([ask, new Promise(r => setTimeout(r, 20e3, 'still waiting'))]), Date.now() - since];
        });
        assert.ok(how === 'given up' && after > 10e3, `${how} after ${after} ms`);
      } finally { await quit(); server.close(); }
    });

    fs.writeFileSync(github, text(REAL));
    await check('the window shows the real dashboard, with the projects and tasks from GitHub', async () => {
      await start();
      await until('GitHub was read', state(s => s.board.from === 'GitHub'));
      assert.match(page.url(), /^file:.*\/index\.html$/);
      assert.equal(await page.evaluate(() => !!window.cc.web || document.body.classList.contains('web')), false, 'this is not the phone version');
      assert.ok(await page.locator('#homeList .prow').count() >= 1 && await page.locator('#homeList .prow').count() <= 5, 'the front screen has the few things that matter most');
      await page.locator('#tabs [data-goto=office]').click(); await until('the city is alive', () => page.evaluate(() => { const s = Hud.scenes.city?.stats(); return s && s.robots === 10 && s.places === 7 && s.frames > 5; }));
      await page.locator('#tabs [data-goto=neural]').click(); await until('the map is there', () => page.evaluate(() => document.querySelectorAll('#dlabels [data-domain]').length === 6));
      assert.equal(await page.evaluate(() => document.getElementById('neural').classList.contains('flat')), false, 'the 3D works');
      await projectsPage();
      // It opens with what was worked on in the last 4 days. All and Completed are one press away.
      const lit = () => page.locator('#projLists [aria-pressed=true]').getAttribute('data-pv');
      assert.equal(await lit(), 'current');
      for (const list of ['current', 'completed', 'all']) {
        const button = page.locator(`#projLists [data-pv=${list}]`); await button.click();
        assert.equal(await lit(), list);
        assert.equal(await page.locator('#projGrid .proj').count(), +await button.locator('b').textContent(), list);
      }
      assert.deepEqual(await page.locator('#projGrid .proj').evaluateAll(list => list.map(c => c.dataset.pid)), projects.map(p => p.id));
      for (const p of projects) assert.ok((await card(p.id).textContent()).includes(p.name), p.name);
      for (const [queue, a] of [['jarvis', 'grok'], ['chatgpt', 'gpt'], ['claude', 'claude']]) {
        const shown = await tasks(a).allTextContents();
        assert.equal(shown.length, queues[queue].length);
        queues[queue].forEach((q, i) => assert.ok(shown[i].includes(q.title), q.title));
      }
      await until('the weather is shown', async () => (await page.locator('#wxTemp').textContent()) === '71\u00b0');
      await noErrors();
    });

    await check('the microphone may be used to talk to Jarvis, the camera may not', async () => {
      const ask = what => page.evaluate(what => navigator.mediaDevices.getUserMedia(what).then(s => { s.getTracks().forEach(t => t.stop()); return 'allowed'; }, e => e.name), what);
      assert.equal(await ask({ audio: true }), 'allowed');
      assert.equal(await ask({ video: true }), 'NotAllowedError');
      assert.equal(await ask({ audio: true, video: true }), 'NotAllowedError');
      await page.locator('#ctl [data-voice]').click();
      await page.locator('#vText').fill('what needs my review?');
      await page.locator('#vText').press('Enter');
      await until('Jarvis answered', async () => (await page.locator('#vSays').textContent()).length > 10);
      await page.locator('#vClose').click();
    });

    await check('the page can only fetch from the addresses on its list', async () => {
      const board = 'https://api.github.com/repos/Timothy192001/command-center/contents/projects.json';
      const refused = [
        'https://example.com/', 'http://get.geojs.io/', 'https://get.geojs.io.example.com/', 'https://get.geojs.io@example.com/', 'https://example.com/?get.geojs.io',
        'https://api.github.com/user', board + '.example', board.replace('https', 'http'), 'https://example.com/' + board,      // on GitHub only the board itself
        pathToFileURL(github).href, 'data:application/json,{}', 'get.geojs.io', '',
      ];
      for (const url of [board, 'https://get.geojs.io/v1/ip/geo.json']) assert.ok(await page.evaluate(u => window.cc.getJSON(u), url), url);
      for (const url of refused) assert.equal(await page.evaluate(u => window.cc.getJSON(u).then(() => 'answered', () => 'refused'), url), 'refused', url);
      assert.deepEqual(await inApp(() => globalThis.standIn.asked.filter(h => h.includes('example'))), []);
      assert.equal(await page.evaluate(() => typeof window.require + typeof window.process), 'undefinedundefined');
    });

    await check('a link on a project opens in the normal browser, not in the app', async () => {
      const link = page.locator('a.prepo').first(), url = await link.getAttribute('href'), here = page.url();
      await link.click();
      await until('the link opens', async () => (await inApp(() => globalThis.standIn.opened)).join() === url);
      assert.equal(page.url(), here);
      assert.equal(await inApp(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
    });

    await check('a changed project and a task of my own are still there after a restart', async () => {
      await card(first).locator('[data-pedit]').click();
      await card(first).locator('[name=next]').fill('Typed on the computer');
      await card(first).locator('[type=submit]').click();
      const field = page.locator('.agent[data-a=gpt] [data-addq] input');
      await field.fill('My PRIVATE task');
      await field.press('Enter');
      await until('it is saved', state(s => s.board.mine.edits[first] && s.agents.gpt.some(t => t.t.includes('PRIVATE'))));
      await noErrors();
      await start();
      await projectsPage();
      await until('the page shows it again', async () => (await card(first).locator('.pnext').textContent()) === 'Typed on the computer');
      assert.ok((await tasks('gpt').allTextContents()).some(t => t.includes('PRIVATE')));
    });

    await check('starting it a second time only brings the open window to the front', async () => {
      const again = await new Promise(done => {
        const p = spawn(executablePath, [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), '-r', __filename, '--enable-unsafe-swiftshader', DESKTOP], { env: { ...process.env, CC_TEST_FOLDER: dir }, stdio: 'ignore' });
        const late = setTimeout(() => { p.kill('SIGKILL'); done('it stays open next to the first one'); }, 15e3); p.on('exit', code => { clearTimeout(late); done(code); });
      });
      assert.equal(again, 0);
      assert.equal(await inApp(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
      assert.ok(await page.evaluate(() => Hud.up), 'the first one goes on');
    });

    await check('with the assistants\u2019 panel over the whole window the 3D rests, and the front screen is there as soon as the panel is gone', async () => {
      const frames = () => page.evaluate(() => Hud.scenes.neural.stats().frames), rests = async () => { const a = await frames(); await sleep(700); return await frames() === a; };
      const names = () => page.evaluate(() => [...document.querySelectorAll('#dlabels [data-domain]')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 20 && r.left >= 0 && r.right <= innerWidth && getComputedStyle(b).visibility === 'visible'; }).length);
      await page.evaluate(() => Hud.goto('neural', true));
      await page.locator('#opener').click();
      await until('the 3D moves', async () => !await rests());
      await page.locator('#pFull').click();
      await until('the 3D rests', rests);
      await until('it is saved', state(s => s.panel.open && s.panel.full));
      await start(null, '#pFull');
      await sleep(1500);
      await page.locator('#pFull').click();
      await until('the front screen shows its list', () => page.evaluate(() => Hud.page === 'home' && document.querySelector('#homeList .prow')?.getBoundingClientRect().width > 200));
      await page.evaluate(() => Hud.goto('neural', true));
      await until('the map shows its domains', async () => await names() >= 4);
      await until('the 3D moves again', async () => !await rests());
      await page.locator('#pClose').click();
      await until('the panel is closed for the next checks', state(s => !s.panel.open && !s.panel.full));
      await projectsPage();
    });

    await check('Export writes the file where I choose, and nothing when I cancel', async () => {
      const out = path.join(dir, 'my projects.json'), button = page.locator('#projExport');
      await button.click();
      await sleep(500);
      assert.equal(fs.existsSync(out), false);
      await inApp((_e, out) => { globalThis.standIn.saveTo = out; }, out);
      await button.click();
      await until('the file is written', () => fs.existsSync(out) && fs.statSync(out).size);
      const f = JSON.parse(fs.readFileSync(out, 'utf8'));
      assert.equal(f.projects[0].next, 'Typed on the computer');
      assert.deepEqual(f.projects.slice(1), REAL.projects.slice(1));
      assert.deepEqual(f.queues, REAL.queues);
      assert.doesNotMatch(text(f), /PRIVATE/);
      const check = spawnSync(process.execPath, [path.join(__dirname, 'validate.mjs'), out], { encoding: 'utf8' });
      assert.equal(check.status, 0, check.stdout);
      assert.equal(await inApp(({ clipboard }) => clipboard.readText()), fs.readFileSync(out, 'utf8'), 'it is copied too');
    });

    await check('Start types the whole prompt into the assistant\u2019s own page and saves the answer, and leaves tasks that run somewhere else alone', async () => {
      const waiting = queues.claude.find(q => q.status === 'queued'); if (!waiting) return;
      await page.locator('.pod[data-a=claude] [data-startq]').click();
      const asked = () => inApp(({ webContents }) => webContents.getAllWebContents().find(w => w.getType() === 'webview' && w.getURL().includes('claude.ai'))?.executeJavaScript('window.asked'));
      assert.equal(await until('the prompt arrived', asked, 30e3), waiting.prompt);
      const { claude } = (await until('the answer is saved', state(s => s.agents.claude.some(t => t.sid === waiting.id && t.s === 'done')), 30e3)).agents;
      assert.equal(claude.find(t => t.sid === waiting.id).reply, 'SECRET answer of claude.ai');
      assert.deepEqual(claude.filter(t => t.s === 'working').map(t => [t.sid, t.away]), queues.claude.filter(q => q.status === 'working').map(q => [q.id, true]));
    });

    await check('the assistants\u2019 own pages can be pasted into, but cannot read the clipboard or use the microphone by themselves', async () => {
      const tried = await inApp(async ({ clipboard, webContents }) => {
        const site = webContents.getAllWebContents().find(w => w.getType() === 'webview' && w.getURL().includes('claude.ai')), run = code => site.executeJavaScript(code, true);
        const how = what => run(`${what}.then(() => 'allowed', e => e.name + ': ' + e.message)`);
        await clipboard.writeText('SECRET key'); site.focus(); await run("document.querySelector('textarea').focus()");
        const read = await how('navigator.clipboard.readText()'), hear = await how('navigator.mediaDevices.getUserMedia({ audio: true })');
        for (const type of ['keyDown', 'keyUp']) site.sendInputEvent({ type, keyCode: 'V', modifiers: [process.platform === 'darwin' ? 'cmd' : 'control'] });
        await new Promise(r => setTimeout(r, 500));
        return { read, hear, pasted: await run("document.querySelector('textarea').value") };
      });
      assert.match(tried.read, /^NotAllowedError: .*permission denied/i);
      assert.match(tried.hear, /^NotAllowedError/);
      assert.equal(tried.pasted, 'SECRET key');
    });

    await check('no errors on the dashboard, and no address was asked that nobody expected', async () => {
      await noErrors();
      const known = ['api.open-meteo.com', 'api.bigdatacloud.net', 'get.geojs.io', 'api.github.com', 'raw.githubusercontent.com', 'grok.com', 'chatgpt.com', 'claude.ai'];
      assert.deepEqual([...new Set(await inApp(() => globalThis.standIn.asked))].filter(h => !known.includes(h)), []);
    });
  } finally { await quit(); if (!failed) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
  console.log(failed ? `${failed} failed. The app's data from this run is in ${dir}` : 'The desktop app works.');
  process.exit(failed ? 1 : 0);
}

// Everything this test needs, or how to get it.
function needs() {
  const stop = why => { console.error(why); process.exit(1); };
  const places = [() => 'playwright', () => path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')];
  let _electron; for (const where of places) try { _electron ??= require(where())._electron; } catch (e) {}
  if (!_electron) stop('This needs Playwright, a program that drives the app. It is not part of this repository. Get it once with:\n  npm install -g playwright');
  let executablePath = process.env.ELECTRON;
  try { executablePath ||= require(path.join(DESKTOP, 'node_modules', 'electron')); }
  catch (e) { stop(`Electron is not installed (${e.message.split('\n')[0]}).\nOpen a terminal in the desktop folder and run:\n  npm ci`); }
  const screen = process.platform !== 'linux' || process.env.DISPLAY || process.env.WAYLAND_DISPLAY;
  if (!screen) stop('There is no screen here. Run it on a pretend one:\n  xvfb-run -a node tests/desktop.cjs');
  return { Board: require('../board.js'), _electron, executablePath };
}

if (process.versions.electron) standIn(); else test().catch(e => { console.error(e); process.exit(1); });
