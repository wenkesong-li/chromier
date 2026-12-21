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

if ($env:GITHUB_ACTIONS -ne 'true') { return }
# Only test install/uninstall and the default shortcut locations on disposable CI workers.
$lnk = Join-Path ([Environment]::GetFolderPath("DesktopDirectory")) "Chromier (ZIP).lnk"
$start = Join-Path ([Environment]::GetFolderPath("Programs")) "Chromier (ZIP).lnk"
for ($i=0; $i -lt 20 -and !(Test-Path $start); $i++) { Start-Sleep -Milliseconds 500 }
$ws = New-Object -ComObject WScript.Shell
foreach ($item in $lnk,$start) {
  if (!(Test-Path $item) -or $ws.CreateShortcut($item).TargetPath -ne (Resolve-Path "$dir/Chromier.exe").Path) { throw "Missing or invalid ZIP shortcut $item" }
}
Write-Output "ZIP shortcuts OK"
$msi = (Get-Item -LiteralPath "$PWD/dist/$version/Chromier-$version-windows-x64.msi").FullName
Write-Output "Testing Windows Installer package $msi"
$install = "$env:LOCALAPPDATA/Programs/Chromier"
$profile = "$env:APPDATA/Chromier"
if ((Test-Path $profile) -or (Test-Path $install)) { throw "MSI smoke requires a clean CI worker" }
New-Item -ItemType Directory "$profile/libraries" | Out-Null
$uuid = [guid]::NewGuid().ToString()
Set-Content "$profile/workspace-v4.json" -Value (@{profiles=@(@{name='Upgrade demo';id=$uuid;engine='embedded'})} | ConvertTo-Json -Depth 6)
Set-Content "$profile/tasks.json" -Value '[]'
Set-Content "$profile/libraries/$uuid.json" -Value '{"bookmarks":[{"id":"test","title":"Example","url":"https://example.org/","folder":""}],"history":[],"downloads":[],"bar":true}'
$paths = @("$profile/workspace-v4.json","$profile/tasks.json","$profile/libraries/$uuid.json")
$before = (Get-FileHash $paths).Hash
function Invoke-ChromierInstaller([string]$op) {
  $log = Join-Path $root 'msi-smoke.log'
  $proc = Start-Process msiexec.exe -ArgumentList "$op `"$msi`" /qn /norestart /L*v `"$log`"" -Wait -PassThru
  if ($proc.ExitCode -ne 0) {
    Get-Content -LiteralPath $log -Tail 24
    Select-String -Path $log -Pattern 'Return value 3|Error [0-9]+|installation failed' -Context 8,1 | Select-Object -First 3
    throw "MSI $op returned $($proc.ExitCode)"
  }
}
Invoke-ChromierInstaller /i
foreach ($part in 'Chromier.exe','Engine/Chromier.exe','vendor/sing-box.exe','LICENSE.txt') {
  if ((Get-FileHash "$dir/$part").Hash -ne (Get-FileHash "$install/$part").Hash) { throw "MSI file mismatch $part" }
}
if (Test-Path "$install/portable.flag") { throw 'Unexpected portable marker in installed version' }
$p = Start-Process "$install/Chromier.exe" -PassThru
try {
  for ($i=0;$i -lt 45;$i++){
    Start-Sleep -Milliseconds 500
    $p.Refresh()
    if($p.HasExited){ throw "Installed app exited" }
    if($p.MainWindowHandle -ne 0 -and (Test-Path "$profile/backups/before-$version/libraries/$uuid.json")){ break }
  }
  if($p.MainWindowHandle -eq 0){throw 'Missing installed manager window'}
  $saved = (Get-FileHash "$profile/backups/before-$version/libraries/$uuid.json").Hash
  if ($saved -ne $before[2]){throw 'Backup mismatch'}
} finally {
  if (!$p.HasExited) { [void]$p.CloseMainWindow(); if (!$p.WaitForExit(8000)) { $p.Kill($true) } }
}
Invoke-ChromierInstaller /fa
Invoke-ChromierInstaller /x
if ((Test-Path "$install/Chromier.exe") -or (Compare-Object $before (Get-FileHash $paths).Hash)){ throw "Uninstall or data check failed" }
Write-Output "MSI install, launch, backup, repair, uninstall and user data preservation OK"
