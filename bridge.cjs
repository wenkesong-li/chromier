const { contextBridge, ipcRenderer } = require("electron");
const ALLOWED_EVENTS = new Set([
  "changed",
  "tabs",
  "location",
  "library",
  "downloads",
  "cookies",
  "notice",
  "panel",
  "findFocus",
  "found",
]);
contextBridge.exposeInMainWorld("api", {
  act: (op, a) => ipcRenderer.send("action", op, a),
  on: (key, fn) => {
    if (!ALLOWED_EVENTS.has(key) || typeof fn !== "function") return () => {};
    const listener = (_, data) => fn(data);
    ipcRenderer.on(key, listener);
    return () => ipcRenderer.removeListener(key, listener);
  },
});
