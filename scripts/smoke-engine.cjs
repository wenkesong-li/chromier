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
let ready = false,
  preview = false;
function exchange(input, output) {
  require("node:readline")
    .createInterface({ input })
    .on("line", (line) => {
      if (line === "ready") {
        ready = true;
        setTimeout(() => output.write("preview\n"), 1200);
      }
      if (line.startsWith("preview:/9j/") && line.length > 100) {
        preview = true;
        output.write("close\n");
      }
    });
  output.write(
    JSON.stringify({
      root,
      profile: { id, name: "Smoke", lang: "zh-CN", home: "" },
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
    if (server.listening) server.close();
    clearTimeout(timeout);
    console.log({ ready, preview, code, directories: fs.readdirSync(root) });
    process.exitCode = ready && preview && code === 0 ? 0 : 1;
  });
}
if (win) server.listen(0, "127.0.0.1", launch);
else launch();
