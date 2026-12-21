$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$dir = "$PWD/dist/$version/windows-x64/Chromier"
$root = Join-Path $env:TEMP "chromier-smoke-$([guid]::NewGuid())"
New-Item -ItemType Directory $root | Out-Null
& "$dir/vendor/sing-box.exe" version
if ($LASTEXITCODE) { throw 'network helper failed' }
$p = Start-Process "$dir/Chromier.exe" -ArgumentList "--user-data-dir=`"$root`"" -PassThru
try {
  for ($i=0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 500
    $p.Refresh()
    if ($p.HasExited) { throw "manager exited $($p.ExitCode)" }
    if ((Test-Path "$root/workspace-v4.json") -and $p.MainWindowHandle -ne 0) { break }
  }
  if (!(Test-Path "$root/workspace-v4.json") -or $p.MainWindowHandle -eq 0) {throw 'workspace or native window missing'}
  Write-Output "windows-x64 native window OK"
} finally {
  if (!$p.HasExited) { [void]$p.CloseMainWindow(); if (!$p.WaitForExit(8000)) { $p.Kill($true) } }
}
node scripts/smoke-engine.cjs "$dir/Engine/Chromier.exe"
if ($LASTEXITCODE) { throw 'embedded smoke failed' }
