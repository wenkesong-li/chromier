const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("api", {
  call: (op, a) => ipcRenderer.invoke("manage", op, a),
  act: (op, a) => ipcRenderer.send("action", op, a),
  on: (key, fn) => {
    if (
      [
        "changed",
        "tabs",
        "location",
        "library",
        "downloads",
        "notice",
        "panel",
        "findFocus",
        "found",
      ].includes(key)
    )
      ipcRenderer.on(key, (_, data) => fn(data));
  },
});
