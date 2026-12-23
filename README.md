# Command Center

A personal "Jarvis" for your phone and computer. It opens on Jarvis himself. Swipe between four screens:

1. **Home.** The talking screen: Jarvis, the microphone, a box to type in, and what he answers. Tap and talk.
2. **Neural Map.** Your work as a living 3D constellation. Six glowing domains (Game Forge, Real Estate, Trading Desk, Memory Cortex,
   Content Studio and Comm) float in it, inside rings of light, with packets of light running from one to the next; tap one to see
   its live tasks and projects. One finger turns it, two fingers zoom and move it, a quick flick changes the page, and **PAN**,
   **PAUSE** and **REVERSE** steer it. The glowing core at the bottom is **Jarvis**: tap it to go and talk to him. Around him: what needs your
   review, what is running, what is ready to ship, and how many AIs are at work.
3. **Projects.** A greeting, **Current / All / Completed**, and every project in that list, with what needs you and what is
   running at the top, each with its state and how far it is. Tap one to open it in place: what comes next, what holds it up, who
   works on it, *Open project* and *Ask Jarvis*. Further down: your brief, the shared project board where you add and edit, the
   task queues of your assistants, the weather, checklists and priority emails.
4. **AI City.** A living city in 3D, 24 blocks large. Your AIs walk along its pavements and over its crossings, chat on the
   plaza, sit in the park, and go into the **Game Studio**, the **Content Studio**, the **Real Estate Hub** or the **Code Lab**
   when there is work for them there. **Claude HQ**, **ChatGPT HQ** and **Grok HQ** are their homes. Tap anybody or any building, and ask.
   The switch at the top, **AI City / Small Office**, shows the same AIs at their desks in one small office instead.

Next to the dots at the bottom it says what a swipe leads to.

The green **SYSTEMS** panel says what is live, on call or on standby.

And everywhere: **Jarvis**, who listens and answers out loud in a British accent.

It comes in two versions that share the same dashboard code:

| | Phone (and any browser) | Desktop app (Windows / Mac) |
|---|---|---|
| Open it | **https://timothy192001.github.io/command-center/** (turn it on first, see below) | `desktop/` folder, see below |
| Talking to Jarvis | See [Talking to Jarvis](#talking-to-jarvis) | Type to him and he answers out loud; with a Grok or ChatGPT key you can speak too |
| AI assistants | "Copy & open" copies your prompt and opens the assistant's app; you paste the answer back | The real Grok, ChatGPT and Claude sites in a side panel; prompts are typed in and answers saved automatically |
| Saved data | On that phone / browser | On that computer |

No API keys are needed for either version. You sign in to each assistant with your own account. A key is optional and only adds open-ended conversation.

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

## Talking to Jarvis

The app opens on him: tap the microphone and ask. From any other page, the microphone button (**JARVIS VOICE** on a computer) or the glowing core on the neural map brings you to him, already listening. He answers from your live board, queues, lists, emails and weather,
without any key: *"What needs my review?"*, *"What is Claude working on?"*, *"Brief me"*, *"What's the weather tomorrow?"*,
*"Add call the lender to my list"*, *"Open the city"*, *"Who is at the Game Studio?"*. The same questions work in the command bar (on a phone it is on
the neural map and the projects page) and, for one AI, in its robot's **Ask** box. On a keyboard, **Ctrl+J** talks and **Ctrl+K** jumps to the command bar (⌘ on a Mac).

How you talk to him depends on what the device allows a web page to do:

| Where | How you talk |
|---|---|
| iPhone or iPad, in Safari | Speak. Allow the microphone and speech recognition the first time. Dictation has to be on (**Settings → General → Keyboard**). |
| iPhone or iPad, opened from the home screen | The page tries the microphone first. Where Apple does not let a home-screen app recognise speech, the button becomes **TAP TO DICTATE**: it opens the keyboard, you press its microphone key, talk, and pause. Jarvis still answers out loud. *Try the microphone again* gives it another chance. |
| Android and computers, in Chrome, Edge or Safari | Speak. |
| Desktop app | Type, and Jarvis answers out loud. |
| Anywhere, with a Grok or ChatGPT key that works (see below) | Speak. The recording is turned into text by the company the key belongs to. |

He picks the best British male voice the device has. In Chrome and Edge on a computer that can be an online voice; the settings
mark those, in case you would rather pick another. On an iPhone you can get a better one in **Settings → Accessibility →
Spoken Content → Voices → English (UK)**: download **Daniel (Enhanced)** or **Arthur**. The voice, its speed and pitch, mute, conversation mode and the wake word are under
**SYSTEMS → Voice & AI settings**.

He speaks every answer, also when you type. On the voice screen **AUDIO ON / OFF** shows whether he does, and **CONVERSATION** makes him
listen again by himself after each answer. Two short notes going up mean that he is listening, two going down that he has heard you.
The line at the bottom plays a test. A web page cannot see the silent mode or the volume of an iPhone, so if nothing comes out, look there first.

**Open questions (optional).** Without a key, a question Jarvis cannot answer from your dashboard is handed to Grok, ChatGPT or
Claude with one tap. With your own API key (same settings) he answers those himself. The key stays on that device: it is never
part of `projects.json`, an export or this repository, and it is only ever sent to the company it belongs to, who bill you for it.
It is checked the moment you save it. This has not been tried with real keys yet, and a company may refuse calls that come straight
from a web page. The settings then say so, and everything that needs no key goes on working.
In a browser, other sites at the same web address (your own other GitHub pages) could read it too, so give the key a spending limit.

**What leaves the device.** Your lists, emails, notes and own tasks stay on it, apart from this:

- *What you say* may go to the maker of your browser (Apple, Google or Microsoft), who recognises it, and with a Grok or ChatGPT key to that company.
- *What Jarvis says* goes to the maker of your browser if you use a voice that is marked "online".
- *An open question* goes to the company of your key, with a summary of the dashboard: projects, tasks, lists, weather, and the senders and
  subjects of your emails. What you send to an assistant from the command bar takes that summary along only if you tick the box for it.
- *The weather* needs a place: your location if you allow it, otherwise the city your internet connection seems to be in, asked from
  [GeoJS](https://www.geojs.io) or, if that does not answer, [ipapi](https://ipapi.co).

## The AI City

What everybody there does comes from `projects.json`: each AI's own entry under `agents`, its task queue, and the projects it owns.
Nothing is made up. The bubble over somebody's head is the real job they are on; "Next:" is what waits in their queue; an AI that
has posted nothing strolls around and says it is on standby. An AI with several jobs running is there up to three times. To bring
one to life, tap it, press **Copy status instructions**, and paste them to that AI. From then on it posts its own status.

In the middle is the plaza with its fountain, and the park around it: a pond, a garden, a grove, and an amphitheater whose screen
shows what is going on. Around that stand the headquarters and the places where the work is done, then towers, shops and homes, and
a canal with a bridge for every street. Traffic keeps to its lanes, stops at red lights, and always for whoever crosses. The screens
of light on the roofs show the jobs that run right now, from the same board. The towers, homes, traffic, boats and drones are scenery.

- **Move:** one finger. **Zoom, turn and tilt:** two fingers. **Closer:** double tap. The buttons at the top do the same, and the
  last one goes back to where you started. Zoom out to see the whole island. With a mouse: drag, wheel, and the right button (or Shift) to turn.
- **AI City / Small Office:** the switch at the top. The small office has one room each for ChatGPT, Claude and Grok, with their AIs at
  the desks; tap a room or a robot just like in the city. The app remembers which of the two you had open.
- **Next page:** a quick flick to the side while you are not zoomed in, or anywhere on the bar at the bottom.
- **Colours:** orange is Claude, green is ChatGPT, blue is Grok. A yellow bubble needs you, and whoever only waits for you stands on the plaza.

| Headquarters | Leads it | Also there |
|---|---|---|
| ChatGPT HQ | ChatGPT / Codex | Sermon Builder, AI Study Coach |
| Claude HQ | Claude Max | Quant, Trade Research |
| Grok HQ | Jarvis (Grok) | Real Estate Leads, Marketplace Flipper, Kalshi Forecaster |

| Place | Projects that belong there |
|---|---|
| Game Studio | the domain `game-forge` |
| Content Studio | the domain `content-studio`, unless the name says it is an app, a website or a tool |
| Real Estate Hub | the domain `real-estate` |
| Code Lab | everything else |

To move an AI to another headquarters, give it an entry under `agents` in `projects.json` with `"office"`: `"chatgpt"`, `"claude"`
or `"grok"`. Without it, `"runsOn"` decides, and without that the table above. You can also just ask: *"open Claude HQ"* or
*"who is in the Grok HQ?"*

## Desktop app

1. Install [Node.js](https://nodejs.org) (the LTS version).
2. Download this repository (green **Code** button → **Download ZIP**) and unzip it.
3. Open the `desktop` folder and start the app:
   - **Windows:** double-click `Start (Windows).bat`
   - **Mac:** right-click `Start (Mac).command` → **Open** (the first time, to get past the security warning)

   The first start downloads the app engine (about 100 MB).
4. Press **AI PANEL** and sign in once on each of its tabs. If "Sign in with Google" is refused inside
   the app, use email, X or Apple instead.

Tips: **Ctrl+G** opens or closes the AI panel, **Expand** makes it full screen, and turning
**Auto** on under **AI agents** lets an assistant work through its whole queue by itself.

## The shared project board

[`projects.json`](projects.json) on the `main` branch is the one list of projects and assistant
tasks. The phone, the desktop app and every assistant read the same file.

**Current, All and Completed.** The board opens with your **Current** projects: the ones worked on
within the last 4 days. **All** shows every project and **Completed** the finished ones. Press
**Current** to go back. The app also starts there by itself, and returns to it when you come back
after half an hour. A project was worked on when its `updated` date in `projects.json` says so, when
you change it or hand one of its tasks to an assistant on this device, or while a job is running on
it. A project without a date stays in Current, so nothing disappears by accident. Completed means
that its status says so or all its steps are ticked. **Needs my review** and **Ready to ship** also
show older projects, because those are waiting for you.

**Reading it.** The dashboard checks GitHub when it opens, when you come back to it, and every
ten minutes. **Reload from GitHub** (on a phone just **Reload**) checks right away. Assistants can read it at
`https://raw.githubusercontent.com/Timothy192001/command-center/main/projects.json`.

**Changing it from the dashboard.** Edit a project, tick a step or add a project, and it is
saved on that device straight away. To share it, press **Export projects.json** (on a phone just
**Export**): the file is saved and copied, then paste it over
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

- `index.html`, `app.css`: the page and its looks, shared by both versions
- `hud.js`: the four screens, the panels and sheets around them, and the conversation with Jarvis and the robots
- `city.js`, `neural.js`: the AI City (its map, who walks where, and the picture) and the neural map, drawn with [Three.js](https://threejs.org) (`three.min.js`). `office.js`: the small office. `orb.js`: Jarvis himself, drawn with plain WebGL
- `jarvis.js`: what Jarvis and the robots answer, worked out from the dashboard
- `voice.js`: hearing and speaking. `ai.js`: the optional key for open questions
- `app.js`: the projects page and everything it keeps up to date
- `projects.json`: the shared project board, assistant queues and robot statuses
- `board.js`: reads the board, keeps this device's changes on top of it, and writes the file back out
- `crew.js`: works out from the board what every robot is doing, what needs you first, and what belongs to which domain
- `web.js`, `sw.js`, `manifest.json`, `icon-*.png`: the phone / browser version (installable, works offline)
- `desktop/`: the Electron desktop app (`main.js` opens the dashboard with the AI side panel; `preload.js` is the bridge between them)
- `.github/workflows/pages.yml`: checks every change and publishes the phone page
- Weather: [Open-Meteo](https://open-meteo.com) (free, no key). Place names: BigDataCloud.

Percent done and time left under **AI agents** are estimates based on how long each
assistant took on your earlier tasks. For work that runs in another session, the ring shows how far
that project is instead.

## Checks

| Command | What it checks |
|---|---|
| `node tests/validate.mjs` | The project board, page, icons, paths and desktop bridge. Runs before every publish. |
| `node --test tests/*.test.mjs` | The rules of the board, the robots, the city and the small office, what Jarvis understands and answers, and the voice and key code. Runs before every publish. |
| `node tests/smoke.cjs` | The whole app in a real browser, phone and desktop sizes (needs [Playwright](https://playwright.dev)). |
| `node tests/desktop.cjs` | The desktop app (run `npm ci` in `desktop/` first; needs Playwright). |
| `xvfb-run -a -s "-screen 0 1500x1100x24" node tests/webkit.cjs` | The page in WebKit, the engine of every browser on an iPhone (Linux only; needs the package `webkit2gtk-driver`). |
