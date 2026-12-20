const { ipcRenderer, contextBridge } = require("electron");
if (
  process.isMainFrame &&
  location.protocol === "file:" &&
  location.pathname.endsWith("/start.html")
) {
  contextBridge.exposeInMainWorld("inspectExit", () =>
    ipcRenderer.invoke("environment:lookup"),
  );
}
