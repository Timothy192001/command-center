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
  // Lets the phone install it to the home screen and open it offline.
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
}
