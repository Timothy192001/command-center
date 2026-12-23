// Keeps the phone version working offline without ever leaving it on old files.
// Publishing swaps the name below for a fingerprint of the app's files. A new name means fresh
// saved copies here, and tells an app that was left open that there is a new version (see web.js).
const VERSION = 'cc-dev';
const FILES = [
  './', 'index.html', 'app.css', 'web.js', 'board.js', 'crew.js', 'jarvis.js', 'ai.js', 'voice.js', 'neural.js', 'orb.js', 'city.js', 'office.js', 'app.js', 'hud.js',
  'projects.json', 'manifest.json', 'three.min.js', 'fonts/jetbrains-mono.woff2', 'icon-192.png', 'icon-512.png',
];
const STEADY = /\/(three\.min\.js|jetbrains-mono\.woff2|icon-\d+\.png)$/;   // big and hardly ever change: saved copy first, refreshed behind it
const EXTRA = /\.woff2$/;                             // the app looks better with it and works without it
const PATIENCE = 4000;                                // how long the network gets before the saved copy steps in

// One address per file: without ?anything, and the same for the page with or without index.html.
const address = file => { const u = new URL(file, location); return u.origin + u.pathname.replace(/\/index\.html$/, '/'); };
const HOME = address('./'), OURS = FILES.map(address);

// GitHub lets browsers reuse a file for 10 minutes. "no-cache" makes them ask if it is still the newest.
const newest = (url, redirect = 'follow') => fetch(url, { cache: 'no-cache', redirect });
// Browsers also keep scripts in memory for those 10 minutes, and on a reload they would use them
// without asking this worker. So what the page gets, and what is saved, says "no-cache" too.
function label(res) {
  if (res.status !== 200 || res.headers.get('Cache-Control') === 'no-cache') return res;
  const r = new Response(res.body, res); r.headers.set('Cache-Control', 'no-cache');
  return r;
}
const saved = async url => (await caches.open(VERSION)).match(url, { ignoreVary: true });
// Only a normal, complete answer is worth keeping: never an error page, a redirect or another site's file,
// and nothing that belongs to another version.
async function keep(url, res, fits = true) {
  if (res.status !== 200 || res.type !== 'basic' || res.redirected) return false;
  const copy = label(res.clone());                    // taken before the page starts reading it
  if (!await fits) return false;
  await (await caches.open(VERSION)).put(url, copy);
  return true;
}

/* ---------- two versions never mix ----------
   Right after publishing, the network already has the new version while this worker still has the old one.
   A page that comes from the network then gets all its files from there, however long that takes, and none
   of them end up among the copies here: the new version's own worker is on its way, and saves them all together. */
const foreign = new WeakSet();                        // pages of another version
let theirs = false, fitting = Promise.resolve(true);  // theirs: the page that was opened last is one. fitting: what the network has belongs to this version
async function read(res) {
  const its = res.status === 200 && /<meta name="version" content="([^"]+)"/.exec(await res.clone().text())?.[1];
  if (its && its !== VERSION) foreign.add(res);
  return res;
}

async function fetchFor(f) {
  const res = await newest(f), url = address(f);
  if (url === HOME && foreign.has(await read(res))) throw new Error('This version is not everywhere yet');
  // Some hosts send index.html on to ./, which is in the list anyway. Anything else missing: don't switch over, try again later.
  if (!await keep(url, res) && !res.redirected) throw new Error(`${f}: ${res.status}`);
}
// A file it can do without gets a moment, and is saved another time if that is not enough.
const orNot = f => Promise.race([fetchFor(f).catch(() => {}), new Promise(r => setTimeout(r, PATIENCE / 2))]);
self.addEventListener('install', e => e.waitUntil(Promise.all(FILES.map(f => EXTRA.test(f) ? orNot(f) : fetchFor(f))).then(() => self.skipWaiting())));

self.addEventListener('activate', e => e.waitUntil((async () => {
  // Other sites can share this origin, so only this app's own old copies go.
  const old = (await caches.keys()).filter(k => k.startsWith('cc-') && k !== VERSION);
  await Promise.all(old.map(k => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const req = e.request, url = address(req.url), ours = OURS.includes(url);
  const page = req.mode === 'navigate' && new URL('./', url).href === HOME && /\/[^/.]*(\.html)?$/.test(url);
  if (req.method !== 'GET' || !(ours || page)) return;      // the browser handles the rest, sw.js included
  const asked = newest(req.url, req.redirect), net = page || url === HOME ? asked.then(read) : asked, own = net.then(res => !foreign.has(res), () => false);
  if (page) fitting = own;
  const fits = url === HOME ? own : fitting;
  e.waitUntil(net.then(res => ours && keep(url, res, fits)).catch(() => {}));      // the worker stays up until the copy is saved
  if (page) return e.respondWith(answer(net, url, page).then(res => { theirs = foreign.has(res); return res; }));
  e.respondWith((theirs ? net : STEADY.test(url) ? saved(url).then(copy => copy || net) : answer(net, url)).then(label));
});

// Once the network has been too slow for one file, or the page itself was a saved copy, the files that go
// with it come from the saved copies too. That is quicker, and it keeps an old page from getting newer scripts.
// The page itself always asks the network first.
let slowUntil = 0;
async function answer(net, url, page) {
  const wait = new Promise(r => setTimeout(r, !page && Date.now() < slowUntil ? 0 : PATIENCE, 'slow'));
  const res = await Promise.race([net, wait]).catch(() => 'offline');
  if (res.status < 400) { if (page) slowUntil = 0; return res; }
  const copy = await saved(url) || (page && res === 'offline' && await saved(HOME));
  if (copy && (page || res === 'slow')) slowUntil = Date.now() + 10e3;
  return copy || net;                                 // no copy: whatever the network says, however long it takes
}
