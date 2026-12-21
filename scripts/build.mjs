import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";
await mkdir("web-dist", { recursive: true });
for (const file of ["index.html", "style.css"])
  await copyFile(file, "web-dist/" + file);
await copyFile("src-tauri/icons/icon.png", "web-dist/mark.png");
await build({
  entryPoints: ["manager-bridge.js"],
  bundle: true,
  minify: true,
  outfile: "web-dist/manager.js",
});
await build({
  entryPoints: ["ui.tsx"],
  bundle: true,
  minify: true,
  outfile: "ui.js",
});
await copyFile("ui.js", "web-dist/ui.js");
