# Command Center

A futuristic personal dashboard: a 3D particle core, live weather from your location,
daily / weekly / monthly checklists, priority emails, a spoken "Brief me" briefing, and an
**Agent office** where your AI assistants (Grok, ChatGPT, Claude) work through priority
queues with progress rings and time-left estimates.

It comes in two versions that share the same dashboard code:

| | Phone (and any browser) | Desktop app (Windows / Mac) |
|---|---|---|
| Open it | **https://timothy192001.github.io/command-center/** | `desktop/` folder, see below |
| AI assistants | "Copy & open" copies your prompt and opens the assistant's app; you paste the answer back | The real Grok, ChatGPT and Claude sites in a side panel; prompts are typed in and answers saved automatically |
| Saved data | On that phone / browser | On that computer |

No API keys are needed for either version. You sign in to each assistant with your own account.

## Phone

1. Open **https://timothy192001.github.io/command-center/** on your phone.
2. Allow location when asked; the weather follows you.
3. Add it to your home screen so it opens like an app:
   - **iPhone (Safari):** Share button → **Add to Home Screen**
   - **Android (Chrome):** ⋮ menu → **Add to Home screen** (or **Install app**)

## Desktop app

1. Install [Node.js](https://nodejs.org) (the LTS version).
2. Download this repository (green **Code** button → **Download ZIP**) and unzip it.
3. Open the `desktop` folder and start the app:
   - **Windows:** double-click `Start (Windows).bat`
   - **Mac:** right-click `Start (Mac).command` → **Open** (the first time, to get past the security warning)

   The first start downloads the app engine (about 100 MB).
4. Sign in once on each tab of the right-hand panel. If "Sign in with Google" is refused inside
   the app, use email, X or Apple instead.

Tips: **Ctrl+G** opens or closes the AI panel, **Expand** makes it full screen, and turning
**Auto** on in the Agent office lets an assistant work through its whole queue by itself.

## How it's built

- `index.html`, `app.js`: the dashboard, shared by both versions
- `web.js`, `sw.js`, `manifest.json`, `icon-*.png`: the phone / browser version (installable, works offline)
- `desktop/`: the Electron desktop app (`main.js` opens the dashboard with the AI side panel; `preload.js` is the bridge between them)
- Weather: [Open-Meteo](https://open-meteo.com) (free, no key). Place names: BigDataCloud.

Percent done and time left in the Agent office are estimates based on how long each
assistant took on your earlier tasks.
