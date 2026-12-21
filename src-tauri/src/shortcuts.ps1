$ErrorActionPreference = "Stop"
$exe = $env:CHROMIER_EXE
$base = Split-Path -Parent $exe
$ws = New-Object -ComObject WScript.Shell
foreach ($folder in @([Environment]::GetFolderPath("DesktopDirectory"), [Environment]::GetFolderPath("Programs"))) {
  if (!$folder) { throw "Shortcut directory unavailable" }
  $link = Join-Path $folder "Chromier (ZIP).lnk"
  $shortcut = $ws.CreateShortcut($link)
  if ((Test-Path -LiteralPath $link) -and $shortcut.TargetPath -ne $exe -and (Test-Path -LiteralPath $shortcut.TargetPath)) { continue }
  $shortcut.TargetPath = $exe
  $shortcut.WorkingDirectory = $base
  $shortcut.IconLocation = "$exe,0"
  $shortcut.Save()
}
