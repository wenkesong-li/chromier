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
