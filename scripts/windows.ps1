$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$output = Join-Path $PWD "dist/$version"
if (-not (Test-Path vendor/sing-box.exe)) { throw 'Run npm run prepare:proxy first' }
cargo build --locked --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
if ($LASTEXITCODE) { throw 'cargo build failed' }
function New-ChromierBundle([string]$edition, [string]$prefix) {
  $dest = "$output/$edition/Chromier"
  if (Test-Path $dest) { Move-Item $dest "$output/$edition/previous-$([guid]::NewGuid())" }
  New-Item -Path "$dest/vendor" -ItemType Directory -Force | Out-Null
  Copy-Item src-tauri/target/release/chromier.exe "$dest/Chromier.exe"
  Copy-Item vendor/* "$dest/vendor" -Exclude 'sing-box'
  if ($edition -eq 'windows-x64') {
    Copy-Item dist/engine-build/win-unpacked "$dest/Engine" -Recurse
    if (-not (Test-Path "$dest/Engine/Chromier.exe")) { throw 'missing embedded engine' }
  }
  $archive = "$output/Chromier-$version-${prefix}windows-x64.zip"
  tar.exe -a -cf $archive -C "$output/$edition" Chromier
  if ($LASTEXITCODE) { throw 'zip failed' }
  tar.exe -tf $archive | Out-Null
  if ($LASTEXITCODE) { throw 'zip validation failed' }
}
New-ChromierBundle 'lite-windows-x64' 'lite-'
& ./node_modules/.bin/electron-builder.cmd --win dir --x64 --publish never
if ($LASTEXITCODE) { throw 'embedded engine build failed' }
New-ChromierBundle 'windows-x64' ''
