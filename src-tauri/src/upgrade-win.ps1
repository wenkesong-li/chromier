$ErrorActionPreference = 'Stop'
$file = $env:CHROMIER_FILE
$exe = $env:CHROMIER_EXE
$dir = Split-Path -Parent $exe
$stage = Split-Path -Parent $file
try {
  Get-Process -Id ([int]$env:CHROMIER_PID) -ErrorAction SilentlyContinue | Wait-Process -Timeout 60
  if ($file.EndsWith('.msi')) {
    $p = Start-Process -FilePath "$env:SystemRoot\System32\msiexec.exe" -ArgumentList @('/i', $file, '/passive', '/norestart') -Wait -PassThru
    if ($p.ExitCode -notin 0,3010) { throw "MSI returned $($p.ExitCode)" }
  } else {
    Expand-Archive -LiteralPath $file -DestinationPath "$stage\next"
    $backup = Join-Path $dir ('.previous-' + [guid]::NewGuid())
    New-Item -ItemType Directory -Path $backup | Out-Null
    $moved = @()
    try {
      foreach ($part in 'Engine','vendor','Chromier.exe','LICENSE.txt') {
        $to = Join-Path $dir $part
        if (Test-Path -LiteralPath $to) { Move-Item -LiteralPath $to -Destination $backup }
        $moved += $part
        Move-Item -LiteralPath "$stage\next\Chromier\$part" -Destination $to
      }
    } catch {
      foreach ($part in $moved) {
        $to = Join-Path $dir $part
        if (Test-Path -LiteralPath $to) { Move-Item -LiteralPath $to -Destination $stage }
        if (Test-Path -LiteralPath "$backup\$part") { Move-Item -LiteralPath "$backup\$part" -Destination $dir }
      }
      throw
    }
    Remove-Item -LiteralPath $backup -Recurse -Force -ErrorAction SilentlyContinue
  }
  Set-Location -LiteralPath $dir
  Start-Process -FilePath $exe
  Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
} catch {
  $_ | Out-File "$stage\upgrade-error.txt"
  Start-Process -FilePath explorer.exe -ArgumentList @($stage)
  exit 1
}
