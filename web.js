// Phone / browser version of the app's bridge.
// The desktop app provides window.cc itself (see desktop/preload.js); in a browser
// this file provides the same functions using the browser's own storage and clipboard.
if (!window.cc) {
  const KEY = 'command-center.v2';
  window.cc = {
    web: true,
    load: async () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } },
    save: async data => { localStorage.setItem(KEY, JSON.stringify(data)); return true; },
    readClipboard: async () => { try { return await navigator.clipboard.readText(); } catch (e) { return ''; } },
    getJSON: async url => { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); },
  };
  // Lets the phone install it to the home screen and open it offline.
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
}
