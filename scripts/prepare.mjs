import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  copyFileSync,
  chmodSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const win = process.platform === "win32";
const target = win ? "windows-amd64.zip" : "darwin-arm64.tar.gz";
if (
  win
    ? process.arch !== "x64"
    : process.platform !== "darwin" || process.arch !== "arm64"
)
  throw Error("支持 Windows x64 或 macOS arm64");
const digest = win
  ? "c298c9c295d320ac838aa284a36121cd6f1450feb6768b56fa4ed59f0d24517b"
  : "86846438c4e4f1ae15dacf3567fe8cedbc33381162d0a474d921755683aa8174";
const name = "sing-box-1.14.6-" + target;
const stage = mkdtempSync(join(tmpdir(), "chromier-"));
try {
  const archive = join(stage, name);
  execFileSync(
    win ? "curl.exe" : "curl",
    [
      "-fsSL",
      "--retry",
      "3",
      "-o",
      archive,
      "https://github.com/SagerNet/sing-box/releases/download/v1.14.6/" + name,
    ],
    { stdio: "inherit" },
  );
  if (
    createHash("sha256").update(readFileSync(archive)).digest("hex") !== digest
  )
    throw Error("sing-box 下载校验失败");
  execFileSync("tar", ["-xf", archive, "-C", stage]);
  const file = win ? "sing-box.exe" : "sing-box";
  copyFileSync(
    join(stage, name.replace(/\.(tar\.gz|zip)$/, ""), file),
    join("vendor", file),
  );
  if (!win) chmodSync("vendor/sing-box", 0o755);
} finally {
  rmSync(stage, { force: true, recursive: true });
}
