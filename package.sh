#!/bin/bash
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"
version=$(node -p "require('./package.json').version")
dir="dist/$version"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/Chromier.app"
resources="$app/Contents/Resources"
mkdir -p "$app/Contents/MacOS" "$resources" "$dir"
cargo build --manifest-path src-tauri/Cargo.toml --locked --release --features tauri/custom-protocol
cp src-tauri/target/release/chromier "$app/Contents/MacOS/Chromier"
cp LICENSE "$resources/LICENSE.txt"
cp icon.icns "$resources/"
ditto vendor "$resources/vendor"
cat >"$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Chromier</string>
<key>CFBundleIconFile</key><string>icon.icns</string>
<key>CFBundleIdentifier</key><string>local.chromier.desktop</string>
<key>CFBundleName</key><string>Chromier</string>
<key>CFBundleDisplayName</key><string>Chromier</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$version</string>
<key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
<key>CFBundleLocalizations</key><array><string>zh_CN</string><string>en</string></array>
<key>NSHighResolutionCapable</key><true/>
<key>LSMinimumSystemVersion</key><string>12.0</string>
</dict></plist>
PLIST
codesign --force -s - "$resources/vendor/sing-box"
bundle(){
 local target="$dir/$1/Chromier.app"
 codesign --force -s - "$app"
 codesign --verify --deep --strict "$app"
 mkdir -p "$dir/$1"
 if [ -e "$target" ];then mv "$target" "$stage/previous-$1.app";fi
 ditto "$app" "$target"
 ditto -c -k --keepParent "$target" "$dir/Chromier-$version-arm64.zip"
}
node_modules/.bin/electron-builder --mac dir --arm64 --publish never
ditto dist/engine-build/mac-arm64/Chromier.app "$resources/Engine.app"
codesign --force --deep -s - "$resources/Engine.app"
bundle mac-arm64
