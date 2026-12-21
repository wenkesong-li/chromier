$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$output = Join-Path $PWD "dist/$version"
if (-not (Test-Path vendor/sing-box.exe)) { throw 'Run npm run prepare:proxy first' }
cargo build --locked --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
if ($LASTEXITCODE) { throw 'cargo build failed' }
& ./node_modules/.bin/electron-builder.cmd --win dir --x64 --publish never
if ($LASTEXITCODE) { throw 'embedded engine build failed' }
$dest = "$output/windows-x64/Chromier"
if (Test-Path $dest) { Move-Item $dest "$output/windows-x64/previous-$([guid]::NewGuid())" }
New-Item -Path "$dest/vendor" -ItemType Directory -Force | Out-Null
Copy-Item LICENSE "$dest/LICENSE.txt"
Copy-Item src-tauri/target/release/chromier.exe "$dest/Chromier.exe"
Copy-Item vendor/* "$dest/vendor" -Exclude 'sing-box'
Copy-Item dist/engine-build/win-unpacked "$dest/Engine" -Recurse
if (-not (Test-Path "$dest/Engine/Chromier.exe")) { throw 'missing embedded engine' }
New-Item -ItemType File -Force "$dest/portable.flag" | Out-Null
node scripts/msi.cjs
if ($LASTEXITCODE) { throw 'MSI build failed' }
$archive = "$output/Chromier-$version-windows-x64.zip"
tar.exe -a -cf $archive -C "$output/windows-x64" Chromier
if ($LASTEXITCODE) { throw 'zip failed' }
tar.exe -tf $archive | Out-Null
if ($LASTEXITCODE) { throw 'zip validation failed' }
