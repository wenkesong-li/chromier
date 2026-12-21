// The private signing key must stay outside the repository and release artifacts.
const fs = require("node:fs"),
  crypto = require("node:crypto"),
  path = require("node:path");
const dir = path.join(
  require("node:os").homedir(),
  ".config",
  "chromier-release",
);
const keyFile =
  process.env.CHROMIER_SIGNING_KEY || path.join(dir, "update-ed25519.pem");
const pin = "src-tauri/src/update-key.txt";
if (process.argv[2] === "init") {
  if (fs.existsSync(pin)) throw Error("Update key already pinned");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  fs.writeFileSync(
    keyFile,
    privateKey.export({ type: "pkcs8", format: "pem" }),
    { flag: "wx", mode: 0o600 },
  );
  fs.writeFileSync(pin, publicKey.export({ format: "jwk" }).x + "\n", {
    flag: "wx",
  });
  process.exit();
}
const { version } = require("../package.json");
const out = path.resolve("dist", version),
  files = {};
for (const suffix of ["arm64.zip", "windows-x64.zip", "windows-x64.msi"]) {
  const name = "Chromier-" + version + "-" + suffix;
  files[name] = crypto
    .createHash("sha256")
    .update(fs.readFileSync(path.join(out, name)))
    .digest("hex");
}
const key = crypto.createPrivateKey(fs.readFileSync(keyFile));
if (
  crypto.createPublicKey(key).export({ format: "jwk" }).x !==
  fs.readFileSync(pin, "utf8").trim()
)
  throw Error("Signing key mismatch");
const bytes = Buffer.from(JSON.stringify({ version, files }));
const signature = crypto.sign(null, bytes, key);
if (!crypto.verify(null, bytes, crypto.createPublicKey(key), signature))
  throw Error("Verification failed");
fs.writeFileSync(
  path.join(out, "update.json"),
  JSON.stringify({
    payload: bytes.toString("base64url"),
    signature: signature.toString("base64url"),
  }) + "\n",
);
