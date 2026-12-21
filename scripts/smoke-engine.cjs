const { spawn } = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  net = require("node:net"),
  { randomUUID } = require("node:crypto");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "chromier-smoke-"));
const id = randomUUID(),
  token = randomUUID();
const win = process.platform === "win32";
// Check the actual packaged resources before starting the engine.
function checkBranding(engine) {
  const dir = path.dirname(path.resolve(engine));
  const read = (name) => fs.readFileSync(path.join(__dirname, "..", name));
  const resources = win
    ? path.join(dir, "resources")
    : path.join(dir, "../Resources");
  const asar = require("@electron/asar");
  const logo = asar.extractFile(path.join(resources, "app.asar"), "mark.png");
  if (!logo.equals(read("mark.png"))) throw Error("Incorrect start page logo");
  if (win) {
    const ico = read("src-tauri/icons/icon.ico");
    for (const executable of [path.join(dir, "../Chromier.exe"), engine]) {
      const binary = fs.readFileSync(executable);
      const count = ico.readUInt16LE(4);
      if (!count) throw Error("Empty ICO");
      for (let i = 0; i < count; i++) {
        const size = ico.readUInt32LE(14 + 16 * i);
        const offset = ico.readUInt32LE(18 + 16 * i);
        if (
          !size ||
          offset + size > ico.length ||
          !binary.includes(ico.subarray(offset, offset + size))
        )
          throw Error("Missing icon resource " + i + " in " + executable);
      }
    }
  } else {
    const icns = read("icon.icns");
    for (const icon of ["icon.icns", "../../../icon.icns"]) {
      if (!fs.readFileSync(path.join(resources, icon)).equals(icns))
        throw Error("Incorrect app icon in " + icon);
    }
  }
  console.log("Manager and engine icons and start page logo OK");
}
checkBranding(process.argv[2]);
// Exercise the shipped engine against a loopback page and a temporary MV3 content script.
const extension = randomUUID(),
  folder = path.join(root, "extensions", extension);
fs.mkdirSync(folder, { recursive: true });
fs.writeFileSync(
  path.join(folder, "manifest.json"),
  JSON.stringify({
    manifest_version: 3,
    name: "Chromier local check",
    version: "1.0",
    content_scripts: [{ matches: ["http://127.0.0.1/*"], js: ["probe.js"] }],
  }),
);
fs.writeFileSync(
  path.join(folder, "probe.js"),
  'document.documentElement.dataset.addon="active"',
);
fs.mkdirSync(path.join(root, "libraries"));
fs.writeFileSync(
  path.join(root, "libraries", id + ".json"),
  JSON.stringify({
    bookmarks: [
      {
        id: randomUUID(),
        title: "Manual only",
        url: "javascript:document.title='unexpected'",
        folder: "",
        time: Date.now(),
      },
    ],
    history: [],
    downloads: [],
    bar: true,
  }),
);
let extensionOK = false;
const page = require("node:http").createServer((req, res) => {
  if (req.url === "/ok") extensionOK = true;
  res.setHeader("Content-Type", "text/html");
  res.end(`<title>local</title><script>
 const poll=setInterval(()=>{if(document.documentElement.dataset.addon==="active"&&document.title==="local"){
 clearInterval(poll);fetch("/ok")
 }},80)</script>`);
});
let ready = false,
  preview = false;
function exchange(input, output) {
  require("node:readline")
    .createInterface({ input })
    .on("line", (line) => {
      if (line === "ready") {
        ready = true;
        const start = Date.now();
        const wait = setInterval(() => {
          if (extensionOK || Date.now() - start > 12000) {
            clearInterval(wait);
            output.write("preview\n");
          }
        }, 200);
      }
      if (line.startsWith("preview:/9j/") && line.length > 100) {
        preview = true;
        output.write("close\n");
      }
    });
  output.write(
    JSON.stringify({
      root,
      profile: {
        id,
        name: "Smoke",
        lang: "zh-CN",
        home: "http://127.0.0.1:" + page.address().port + "/",
        extensions: [
          { id: extension, name: "Chromier local check", version: "1.0" },
        ],
      },
    }) + "\n",
  );
}
const server = net.createServer((socket) => {
  socket.setTimeout(15000, () => socket.destroy());
  socket.once("readable", () => {
    if (socket.read(36)?.toString() !== token) return socket.destroy();
    console.log("Engine connected");
    server.close();
    exchange(socket, socket);
  });
});
function launch() {
  const env = { ...process.env };
  if (win) {
    env.CHROMIER_IPC_PORT = String(server.address().port);
    env.CHROMIER_IPC_TOKEN = token;
  }
  const engine = spawn(
    process.argv[2],
    ["--user-data-dir=" + path.join(root, "embedded", id)],
    {
      env,
      stdio: win
        ? ["ignore", "ignore", "inherit"]
        : ["pipe", "pipe", "inherit"],
    },
  );
  const timeout = setTimeout(() => engine.kill(), 35000);
  if (!win) exchange(engine.stdout, engine.stdin);
  engine.on("exit", (code) => {
    page.close();
    if (server.listening) server.close();
    clearTimeout(timeout);
    console.log({
      ready,
      preview,
      extensionOK,
      code,
      directories: fs.readdirSync(root),
    });
    process.exitCode = ready && preview && extensionOK && code === 0 ? 0 : 1;
  });
}
page.listen(0, "127.0.0.1", () => {
  if (win) server.listen(0, "127.0.0.1", launch);
  else launch();
});
