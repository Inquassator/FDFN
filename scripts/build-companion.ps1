param(
  [switch]$SkipRuntimeDownload
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

python -m pip install -r companion\requirements-build.txt
if (-not $SkipRuntimeDownload) {
  & "$PSScriptRoot\download-runtime.ps1"
}

python -m PyInstaller --noconfirm --clean companion\fdfn.spec
if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed" }

foreach ($Name in @("yt-dlp.exe", "ffmpeg.exe", "ffprobe.exe", "deno.exe", "RUNTIME_VERSIONS.json")) {
  $Source = Join-Path $ProjectRoot "vendor\$Name"
  if (-not (Test-Path -LiteralPath $Source)) { throw "Missing runtime file: $Source" }
  Copy-Item -LiteralPath $Source -Destination (Join-Path $ProjectRoot "dist\FDFNCompanion\$Name") -Force
}

$LicenseSource = Join-Path $ProjectRoot "vendor\licenses"
if (-not (Test-Path -LiteralPath $LicenseSource)) { throw "Missing runtime licenses: $LicenseSource" }
Copy-Item -LiteralPath $LicenseSource -Destination (Join-Path $ProjectRoot "dist\FDFNCompanion\licenses") -Recurse -Force
Copy-Item -LiteralPath (Join-Path $ProjectRoot "LICENSE") -Destination (Join-Path $ProjectRoot "dist\FDFNCompanion\LICENSE-FDFN.txt") -Force
Copy-Item -LiteralPath (Join-Path $ProjectRoot "THIRD_PARTY_NOTICES.md") -Destination (Join-Path $ProjectRoot "dist\FDFNCompanion\THIRD_PARTY_NOTICES.md") -Force

& "$ProjectRoot\dist\FDFNCompanion\FDFNCompanion.exe" --version
if ($LASTEXITCODE -ne 0) { throw "Built companion failed its version smoke test" }
python tests\smoke_native_host.py "$ProjectRoot\dist\FDFNCompanion\FDFNCompanion.exe" --require-runtime
if ($LASTEXITCODE -ne 0) { throw "Built companion failed its Native Messaging smoke test" }
