// Phone / browser version of the app's bridge.
// The desktop app provides window.cc itself (see desktop/preload.js); in a browser
// this file provides the same functions using the browser's own storage and clipboard.
if (!window.cc) {
  const KEY = 'command-center.v2'; let seen;      // seen: what this tab read or saved last
  window.cc = {
    web: true,
    load: async () => { try { return JSON.parse((seen = localStorage.getItem(KEY)) || 'null'); } catch (e) { return null; } },
    save: async data => { const text = JSON.stringify(data); localStorage.setItem(KEY, text); seen = text; return true; },
    behind: () => { try { return localStorage.getItem(KEY) !== seen; } catch (e) { return false; } },      // another tab has saved something since
    readClipboard: async () => { try { return await navigator.clipboard.readText(); } catch (e) { return ''; } },
    getJSON: async url => { const r = await fetch(url, { signal: AbortSignal.timeout?.(15e3) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); },
    // The copy of projects.json that was published with this page.
    loadBoard: async () => { const r = await fetch('projects.json', { cache: 'no-cache' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); },
    // Copies the file and hands it over: the phone's share sheet if it takes JSON files, otherwise a download.
    // Resolves to where it went ('' if you cancelled).
    exportBoard: async text => {
      try { navigator.clipboard.writeText(text).catch(() => {}); } catch (e) {}
      const file = new File([text], 'projects.json', { type: 'application/json' });
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return ''; }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = 'projects.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
      return 'saved to your downloads';
    },
  };
  // Lets the phone install it to the home screen and open it offline (localhost is for testing).
  // It comes after the page itself, but within 10 seconds, whatever is still on its way by then. update() looks for a newer sw.js now, not whenever the browser gets round to it.
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    Promise.race([new Promise(r => addEventListener('load', r)), new Promise(r => setTimeout(r, 10e3))])
      .then(() => navigator.serviceWorker.register('sw.js')).then(r => r.update()).catch(() => {});
  }

  /* ---------- new versions ----------
     On the home screen the app stays open for days and has no reload button. When it comes back
     to the front, see if a newer version was published and switch to it. That waits while you are
     in the middle of something, and happens once per version, so it can never reload in a loop. */
  const VERSION = document.querySelector('meta[name="version"]')?.content;
  const typed = new WeakSet(); let tapped = 0;
  addEventListener('input', e => typed.add(e.target), true);
  addEventListener('submit', e => { for (const f of e.target.elements) typed.delete(f); }, true);
  addEventListener('pointerdown', () => { tapped = Date.now(); }, true);
  const FIELD = 'input:not([type=checkbox],[type=radio]),textarea';      // what is left in a sheet after closing it doesn't count
  const inTheMiddle = since => tapped > since || !!document.querySelector('form.pform, dialog[open]') || !!window.Hud?.talking || !!document.activeElement?.matches(FIELD + ',select')
    || [...document.querySelectorAll(FIELD)].some(f => typed.has(f) && f.value.trim() && !f.closest('dialog'));
  async function newVersion() {
    const since = Date.now();
    try {
      const r = await fetch('sw.js', { cache: 'no-store' }), published = r.ok && /VERSION = '([^']+)'/.exec(await r.text())?.[1];
      if (!VERSION || !published || published === VERSION || sessionStorage.getItem('cc-reloaded-for') === published) return;
      if (inTheMiddle(since)) {
        return App.toast('New version ready. It will load the next time you come back to this app.');
      }
      sessionStorage.setItem('cc-reloaded-for', published);
      location.reload();
    } catch (e) {}      // offline, or no way to remember that it reloaded: stay on this version
  }
  // A page that didn't start, because one of its files never arrived, gets another chance when you come back to it.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) if (document.readyState === 'complete' && !window.Hud?.up) location.reload(); else newVersion(); });
}
