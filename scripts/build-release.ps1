$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

& "$PSScriptRoot\build-companion.ps1"
& "$PSScriptRoot\build-extension.ps1"

$Iscc = Get-Command iscc.exe -ErrorAction SilentlyContinue
$IsccPath = if ($Iscc) { $Iscc.Source } else { $null }
if (-not $IsccPath) {
  $Candidates = @(
    "C:\Program Files (x86)\Inno Setup 6\ISCC.exe"
    "C:\Program Files\Inno Setup 6\ISCC.exe"
    (Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe")
  )
  $IsccPath = $Candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}
if (-not $IsccPath) { throw "Inno Setup 6 (ISCC.exe) is not installed" }
& $IsccPath installer\fdfn.iss
if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed" }

Copy-Item -LiteralPath "installer\output\FDFN-Setup.exe" -Destination "release\FDFN-Setup.exe" -Force
Get-FileHash release\FDFN-Setup.exe, release\FDFN-Extension.zip -Algorithm SHA256 |
  ForEach-Object { "$($_.Hash.ToLower())  $([IO.Path]::GetFileName($_.Path))" } |
  Set-Content -LiteralPath release\SHA256SUMS.txt -Encoding ascii
