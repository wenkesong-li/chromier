// Build a per-user Windows installer from the exact ZIP payload, without the ZIP bootstrap marker.
const fs = require("node:fs"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process"),
  { createHash } = require("node:crypto");
const { version } = require("../package.json"),
  out = path.resolve("dist", version);
const tree = path.join(out, "windows-x64", "Chromier");
const escape = (s) =>
  s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const id = (s) =>
  "C" + createHash("sha256").update(s).digest("hex").slice(0, 28);
const refs = [];
function scan(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e) => {
      const file = path.join(dir, e.name),
        rel = path.relative(tree, file).replaceAll("\\", "/");
      if (rel === "portable.flag") return "";
      const key = id(rel),
        name = escape(e.name);
      if (e.isDirectory())
        return (
          '<Directory Id="' +
          key +
          '" Name="' +
          name +
          '">' +
          scan(file) +
          "</Directory>"
        );
      refs.push(key);
      // Fixed component GUID for identical relative paths across major upgrades.
      const hex = createHash("sha256")
        .update("Chromier MSI /" + rel)
        .digest("hex");
      const guid = [
        hex.slice(0, 8),
        hex.slice(8, 12),
        "4" + hex.slice(13, 16),
        "8" + hex.slice(17, 20),
        hex.slice(20, 32),
      ].join("-");
      return (
        '<Component Id="' +
        key +
        '" Guid="' +
        guid +
        '" Win64="yes"><File Id="F' +
        key +
        '" Name="' +
        name +
        '" Source="' +
        escape(file) +
        '" KeyPath="yes"/></Component>'
      );
    })
    .join("\n");
}
const files = scan(tree);
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Wix xmlns="http://schemas.microsoft.com/wix/2006/wi">
<Product Id="*" Name="Chromier" Language="1033" Codepage="65001" Version="${version}" Manufacturer="Chromier" UpgradeCode="1933091B-F067-40BC-89E4-F1E3A14F6C1C">
<Package Compressed="yes" InstallScope="perUser" InstallPrivileges="limited" InstallerVersion="500" />
<MajorUpgrade Schedule="afterInstallInitialize" AllowSameVersionUpgrades="yes" DowngradeErrorMessage="A newer version of Chromier is installed."/>
<MediaTemplate EmbedCab="yes" CompressionLevel="medium"/>
<Icon Id="app.ico" SourceFile="src-tauri/icons/icon.ico"/>
<Property Id="ARPPRODUCTICON" Value="app.ico"/>
<Directory Id="TARGETDIR" Name="SourceDir">
<Directory Id="DesktopFolder"/><Directory Id="ProgramMenuFolder"/>
<Directory Id="LocalAppDataFolder"><Directory Id="USERPROGRAMS" Name="Programs"><Directory Id="INSTALLDIR" Name="Chromier">
${files}
<Component Id="UserLinks" Guid="42A1F206-8867-4C20-842B-E97248212216" Win64="yes">
<Shortcut Id="StartChromier" Directory="ProgramMenuFolder" Name="Chromier" Target="[INSTALLDIR]Chromier.exe" WorkingDirectory="INSTALLDIR" Icon="app.ico"/>
<Shortcut Id="DesktopChromier" Directory="DesktopFolder" Name="Chromier" Target="[INSTALLDIR]Chromier.exe" WorkingDirectory="INSTALLDIR" Icon="app.ico"/>
<RegistryValue Root="HKCU" Key="Software\\Chromier" Name="InstallLocation" Type="string" Value="[INSTALLDIR]" KeyPath="yes"/>
<RemoveFolder Id="RemoveInstallFolder" Directory="INSTALLDIR" On="uninstall"/>
</Component>
</Directory></Directory></Directory></Directory>
<Feature Id="Complete" Title="Chromier" Level="1"><ComponentRef Id="UserLinks"/>${refs.map((x) => '<ComponentRef Id="' + x + '"/>').join("")}</Feature>
</Product></Wix>`;
const src = path.join(out, "chromier.wxs"),
  obj = path.join(out, "chromier.wixobj");
fs.writeFileSync(src, xml);
const bin = process.env.WIX ? path.join(process.env.WIX, "bin") : "";
function run(name, args) {
  execFileSync(path.join(bin, name + ".exe"), args, { stdio: "inherit" });
}
run("candle", ["-nologo", "-arch", "x64", "-out", obj, src]);
run("light", [
  "-nologo",
  "-sval",
  "-out",
  path.join(out, "Chromier-" + version + "-windows-x64.msi"),
  obj,
]);
