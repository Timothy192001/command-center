// Command Center — desktop app.
// The dashboard runs in this window; Grok, ChatGPT and Claude run in a side panel
// as their real websites, signed in with your own accounts (no API keys).
const { app, BrowserWindow, ipcMain, session, clipboard, dialog, net, shell, webContents } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { mkdirSync, writeFileSync, renameSync } = require("node:fs");

const PARTITION = "persist:ai"; // keeps you signed in between launches
const STATE = () => path.join(app.getPath("userData"), "state.json");
const BOARD = path.join(__dirname, "..", "projects.json"); // the shared project board that came with this copy of the app

// Hosts the dashboard itself may fetch (weather + location lookup).
const FETCH_OK = ["api.open-meteo.com", "geocoding-api.open-meteo.com", "api.bigdatacloud.net", "get.geojs.io", "ipapi.co"];
// On GitHub it may read the shared board and nothing else.
const BOARD_OK = [
  "https://api.github.com/repos/Timothy192001/command-center/contents/projects.json",
  "https://raw.githubusercontent.com/Timothy192001/command-center/main/projects.json",
];

// Present as a normal Chrome browser so the AI sites load as usual.
function cleanUA(ua) {
  return ua.replace(/\sElectron\/\S+/, "").replace(/\scommand-center\/\S+/i, "");
}

let win;
// Two copies of the app would save over each other's data. Starting it again brings the one that is open to the front.
const first = app.requestSingleInstanceLock();
if (!first) app.quit();
app.on("second-instance", () => { if (win?.isMinimized()) win.restore(); win?.focus(); });

function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 920,      // up to 16 of these are the window's frame, and below 900 the page takes its layout for phones
    minHeight: 600,
    backgroundColor: "#02040a",
    title: "Command Center",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });
  win.loadFile(path.join(__dirname, "..", "index.html"));

  // Dashboard links (e.g. weather credits) open in the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
}

app.whenReady().then(() => {
  if (!first) return;
  const ai = session.fromPartition(PARTITION);
  ai.setUserAgent(cleanUA(ai.getUserAgent()));
  // AI sites may copy to the clipboard and send notifications without asking. They get no microphone, and can't read the clipboard: pasting works without that.
  ai.setPermissionRequestHandler((_wc, perm, cb) => cb(["clipboard-sanitized-write", "notifications", "fullscreen"].includes(perm)));

  // The dashboard window may use your location for the weather, and the microphone (never the camera) to hear you.
  const justSound = (types) => types?.length === 1 && types[0] === "audio";
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb, details) => cb(perm === "geolocation" || (perm === "media" && justSound(details.mediaTypes))));

  createWindow();
  app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on("window-all-closed", () => process.platform !== "darwin" && app.quit());

// Lock down every embedded panel: no Node, fixed partition, popups (sign-in) stay in-app.
app.on("web-contents-created", (_e, contents) => {
  contents.on("will-attach-webview", (_ev, prefs, params) => {
    delete prefs.preload;
    prefs.nodeIntegration = false;
    prefs.contextIsolation = true;
    params.partition = PARTITION;
  });
  if (contents.getType() === "webview") {
    contents.setWindowOpenHandler(({ url }) => {
      // Sign-in popups (X, Google, Apple, Microsoft) open as small in-app windows.
      if (/^https:\/\//.test(url)) {
        return {
          action: "allow",
          overrideBrowserWindowOptions: {
            width: 520, height: 720, autoHideMenuBar: true, backgroundColor: "#ffffff",
            webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false },
          },
        };
      }
      return { action: "deny" };
    });
  }
});

// ---------- bridge for the dashboard ----------
ipcMain.handle("state:load", async () => {
  try { return JSON.parse(await fs.readFile(STATE(), "utf8")); } catch { return null; }
});

// Written in one go, so a change made just before closing the app is not lost.
ipcMain.handle("state:save", (_e, data) => {
  mkdirSync(path.dirname(STATE()), { recursive: true });
  writeFileSync(STATE() + ".tmp", JSON.stringify(data));
  renameSync(STATE() + ".tmp", STATE());
  return true;
});

ipcMain.handle("clipboard:read", () => clipboard.readText());

ipcMain.handle("net:json", async (_e, url) => {
  const u = new URL(url);
  if (u.protocol !== "https:" || !(FETCH_OK.includes(u.hostname) || BOARD_OK.includes(u.origin + u.pathname))) throw new Error("Blocked address");
  const res = await net.fetch(url, { signal: AbortSignal.timeout(15000) }); // never leaves the dashboard waiting on a dead connection
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
});

ipcMain.handle("board:load", async () => JSON.parse(await fs.readFile(BOARD, "utf8")));

// Copies the board and saves it where you choose. Returns that path, or "" if you cancelled.
ipcMain.handle("board:export", async (_e, text) => {
  let board;
  try { board = typeof text === "string" && JSON.parse(text); } catch {}
  if (!Array.isArray(board?.projects)) throw new Error("That is not a project board");
  clipboard.writeText(text);
  const { canceled, filePath } = await dialog.showSaveDialog(win, { title: "Save projects.json", defaultPath: BOARD, filters: [{ name: "JSON", extensions: ["json"] }] });
  if (canceled || !filePath) return "";
  await fs.writeFile(filePath, text);
  return filePath;
});

// Find the chat box on the AI site and focus it. Runs inside the AI page.
const FOCUS_INPUT = `(() => {
  const vis = el => { const r = el.getBoundingClientRect(); return r.width > 40 && r.height > 10 && getComputedStyle(el).visibility !== 'hidden'; };
  const cands = [...document.querySelectorAll('textarea:not([disabled]), [contenteditable="true"], div[role="textbox"]')].filter(vis);
  const el = cands.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];
  if (!el) return false;
  el.focus();
  if (el.tagName === 'TEXTAREA') el.select(); else document.execCommand('selectAll', false, null);
  return true;
})()`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Types a prompt into the panel's chat box and presses Enter, like you would.
ipcMain.handle("panel:send", async (_e, { id, text, submit = true }) => {
  const wc = webContents.fromId(id);
  if (!wc || wc.isDestroyed()) return { ok: false, reason: "That panel isn't open yet." };
  let found = false;
  for (let i = 0; i < 20 && !found; i++) {
    wc.focus();
    try { found = await wc.executeJavaScript(FOCUS_INPUT, true); } catch { found = false; }
    if (!found) await sleep(750);
  }
  if (!found) return { ok: false, reason: "Couldn't find the chat box. Make sure you're signed in on the panel, then try again." };
  wc.insertText(text);
  if (submit) {
    await sleep(350);
    wc.sendInputEvent({ type: "keyDown", keyCode: "Return" });
    wc.sendInputEvent({ type: "char", keyCode: "\r" });
    wc.sendInputEvent({ type: "keyUp", keyCode: "Return" });
  }
  return { ok: true };
});
