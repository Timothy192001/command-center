// The only things the dashboard page can ask the app to do.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cc", {
  load: () => ipcRenderer.invoke("state:load"),
  save: (data) => ipcRenderer.invoke("state:save", data),
  readClipboard: () => ipcRenderer.invoke("clipboard:read"),
  getJSON: (url) => ipcRenderer.invoke("net:json", url),
  loadBoard: () => ipcRenderer.invoke("board:load"),
  exportBoard: (text) => ipcRenderer.invoke("board:export", text),
  sendToPanel: (id, text, submit) => ipcRenderer.invoke("panel:send", { id, text, submit }),
});
