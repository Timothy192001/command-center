# Command Center

A futuristic personal dashboard: a **Projects** board shared by you and your AI assistants, an
**Agent office** where Grok (Jarvis), ChatGPT (Astro) and Claude Max work through real task
queues, live weather, daily / weekly / monthly checklists, priority emails and a spoken
"Brief me" briefing, all around a 3D particle core.

It comes in two versions that share the same dashboard code:

| | Phone (and any browser) | Desktop app (Windows / Mac) |
|---|---|---|
| Open it | **https://timothy192001.github.io/command-center/** (turn it on first, see below) | `desktop/` folder, see below |
| AI assistants | "Copy & open" copies your prompt and opens the assistant's app; you paste the answer back | The real Grok, ChatGPT and Claude sites in a side panel; prompts are typed in and answers saved automatically |
| Saved data | On that phone / browser | On that computer |

No API keys are needed for either version. You sign in to each assistant with your own account.

## Turn on the phone page (one time)

1. Open [Settings → Pages](https://github.com/Timothy192001/command-center/settings/pages) and set **Source** to **GitHub Actions**.
2. Open [Actions → Check and publish](https://github.com/Timothy192001/command-center/actions/workflows/pages.yml) and press **Run workflow**.

The page is live a minute or two later. From then on every change to `main` publishes itself.

## Phone

1. Open **https://timothy192001.github.io/command-center/** on your phone.
2. Allow location when asked; the weather follows you.
3. Add it to your home screen so it opens like an app:
   - **iPhone (Safari):** Share button → **Add to Home Screen**
   - **Android (Chrome):** ⋮ menu → **Add to Home screen** (or **Install app**)

It keeps working offline with the last board it saw, and picks up new versions by itself.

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

## The shared project board

[`projects.json`](projects.json) on the `main` branch is the one list of projects and assistant
tasks. The phone, the desktop app and every assistant read the same file.

**Reading it.** The dashboard checks GitHub when it opens, when you come back to it, and every
ten minutes. **Reload from GitHub** checks right away. Assistants can read it at
`https://raw.githubusercontent.com/Timothy192001/command-center/main/projects.json`.

**Changing it from the dashboard.** Edit a project, tick a step or add a project, and it is
saved on that device straight away. To share it, press **Export projects.json**: the file is
saved and copied, then paste it over
[`projects.json` on GitHub](https://github.com/Timothy192001/command-center/edit/main/projects.json)
and commit.

**Changing it as an assistant.** Jarvis, ChatGPT and Claude (or anyone with access to this
repository) edit `projects.json` on `main` and commit. The rules are at the top of the file under
`howToUpdate`. Every change to `main` is checked: if a mistake slips in, the check on GitHub says
what is wrong and on which line, and the dashboard keeps showing the last good copy until it is
fixed.

**When both sides change.** Your changes on a device stay on top until the shared file has them
too. If someone else changed the same thing, the card shows both and you pick. Steps ticked in
two places both count. Tasks you type on a device and the answers you save there are never
exported.

This repository is public, so everything in `projects.json` can be read by anyone.

## How it's built

- `index.html`, `app.js`: the dashboard, shared by both versions
- `projects.json`: the shared project board and assistant queues
- `board.js`: reads the board, keeps this device's changes on top of it, and writes the file back out
- `web.js`, `sw.js`, `manifest.json`, `icon-*.png`: the phone / browser version (installable, works offline)
- `desktop/`: the Electron desktop app (`main.js` opens the dashboard with the AI side panel; `preload.js` is the bridge between them)
- `.github/workflows/pages.yml`: checks every change and publishes the phone page
- Weather: [Open-Meteo](https://open-meteo.com) (free, no key). Place names: BigDataCloud.

Percent done and time left in the Agent office are estimates based on how long each
assistant took on your earlier tasks. For work that runs in another session, the ring shows how far
that project is instead.

## Checks

| Command | What it checks |
|---|---|
| `node tests/validate.mjs` | The project board, page, icons, paths and desktop bridge. Runs before every publish. |
| `node --test tests/board.test.mjs` | The rules for combining your changes with the shared board. Runs before every publish. |
| `node tests/smoke.cjs` | The whole dashboard in a real browser, phone and desktop sizes (needs [Playwright](https://playwright.dev)). |
| `node tests/desktop.cjs` | The desktop app (run `npm ci` in `desktop/` first; needs Playwright). |
