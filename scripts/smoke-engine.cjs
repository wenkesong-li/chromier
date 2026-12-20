const { spawn } = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "chromier-smoke-"));
const id = require("node:crypto").randomUUID();
const engine = spawn(
  process.argv[2],
  ["--user-data-dir=" + path.join(root, "embedded", id)],
  { stdio: ["pipe", "pipe", "inherit"] },
);
const timeout = setTimeout(() => engine.kill(), 35000);
let ready = false,
  preview = false;
require("node:readline")
  .createInterface({ input: engine.stdout })
  .on("line", (line) => {
    if (line === "ready") {
      ready = true;
      setTimeout(() => engine.stdin.write("preview\n"), 1200);
    }
    if (line.startsWith("preview:/9j/") && line.length > 100) {
      preview = true;
      engine.stdin.write("close\n");
    }
  });
engine.stdin.write(
  JSON.stringify({
    root,
    profile: {
      id,
      name: "Smoke",
      lang: "zh-CN",
      home: "",
    },
  }) + "\n",
);
engine.on("exit", (code) => {
  clearTimeout(timeout);
  console.log({ ready, preview, code });
  process.exitCode = ready && preview && code === 0 ? 0 : 1;
});
