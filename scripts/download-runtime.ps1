param(
  [string]$VendorDir = "vendor",
  [string]$YtDlpVersion = "2026.07.04",
  [string]$DenoVersion = "v2.9.4",
  [string]$FfmpegVersion = "9.0"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Target = [IO.Path]::GetFullPath((Join-Path $ProjectRoot $VendorDir))
$WorkDir = Join-Path $Target "runtime-downloads"
$LicensesDir = Join-Path $Target "licenses"

function Assert-InVendor([string]$Path) {
  $Resolved = [IO.Path]::GetFullPath($Path)
  $Prefix = $Target.TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
  if (-not $Resolved.StartsWith($Prefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to modify a path outside vendor: $Resolved"
  }
}

function Assert-Sha256([string]$Path, [string]$Expected) {
  $Actual = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
  $ExpectedValue = $Expected.Trim().ToLowerInvariant()
  if ($Actual -ne $ExpectedValue) {
    throw "SHA256 mismatch for $Path. Expected $ExpectedValue, got $Actual"
  }
  return $Actual
}

function Get-WebText([string]$Uri) {
  $Response = Invoke-WebRequest -UseBasicParsing -Uri $Uri
  if ($Response.Content -is [byte[]]) {
    return [Text.Encoding]::UTF8.GetString($Response.Content)
  }
  return [string]$Response.Content
}

function Get-FirstSha256([string]$Text, [string]$Label) {
  $Match = [regex]::Match($Text, '(?im)(?:^|\s)([0-9a-f]{64})(?:\s|$)')
  if (-not $Match.Success) { throw "$Label does not contain a SHA256 digest" }
  return $Match.Groups[1].Value
}

function Get-ReleaseUrl(
  [string]$Repository,
  [string]$Version,
  [string]$AssetName
) {
  $ReleasePath = if ($Version -eq "latest") { "latest/download" } else { "download/$Version" }
  return "https://github.com/$Repository/releases/$ReleasePath/$AssetName"
}

New-Item -ItemType Directory -Force -Path $Target, $LicensesDir | Out-Null
Assert-InVendor $WorkDir
if (Test-Path -LiteralPath $WorkDir) { Remove-Item -LiteralPath $WorkDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null

try {
  $YtDlpPath = Join-Path $Target "yt-dlp.exe"
  $YtDlpUrl = Get-ReleaseUrl "yt-dlp/yt-dlp" $YtDlpVersion "yt-dlp.exe"
  $YtDlpSumsUrl = Get-ReleaseUrl "yt-dlp/yt-dlp" $YtDlpVersion "SHA2-256SUMS"
  Invoke-WebRequest -UseBasicParsing -Uri $YtDlpUrl -OutFile $YtDlpPath
  $YtDlpSums = Get-WebText $YtDlpSumsUrl
  $YtDlpMatch = [regex]::Match($YtDlpSums, '(?m)^([0-9a-fA-F]{64})\s+\*?yt-dlp\.exe\s*$')
  if (-not $YtDlpMatch.Success) { throw "yt-dlp checksum file does not contain yt-dlp.exe" }
  $YtDlpHash = Assert-Sha256 $YtDlpPath $YtDlpMatch.Groups[1].Value
  $YtDlpRuntimeVersion = (& $YtDlpPath --version | Select-Object -First 1).Trim()
  if (-not $YtDlpRuntimeVersion) { throw "yt-dlp version detection failed" }

  $DenoZip = Join-Path $WorkDir "deno.zip"
  $DenoAsset = "deno-x86_64-pc-windows-msvc.zip"
  $DenoUrl = Get-ReleaseUrl "denoland/deno" $DenoVersion $DenoAsset
  $DenoSumUrl = Get-ReleaseUrl "denoland/deno" $DenoVersion "$DenoAsset.sha256sum"
  Invoke-WebRequest -UseBasicParsing -Uri $DenoUrl -OutFile $DenoZip
  $DenoExpected = Get-FirstSha256 (Get-WebText $DenoSumUrl) "Deno checksum file"
  $DenoArchiveHash = Assert-Sha256 $DenoZip $DenoExpected
  $DenoExtract = Join-Path $WorkDir "deno"
  Expand-Archive -LiteralPath $DenoZip -DestinationPath $DenoExtract -Force
  $DenoExe = Join-Path $DenoExtract "deno.exe"
  if (-not (Test-Path -LiteralPath $DenoExe)) { throw "Deno archive does not contain deno.exe" }
  Copy-Item -LiteralPath $DenoExe -Destination (Join-Path $Target "deno.exe") -Force
  $DenoVersionLine = (& (Join-Path $Target "deno.exe") --version | Select-Object -First 1).Trim()
  $DenoVersionMatch = [regex]::Match($DenoVersionLine, '^deno\s+(\S+)')
  if (-not $DenoVersionMatch.Success) { throw "Deno version detection failed: $DenoVersionLine" }
  $DenoRuntimeVersion = $DenoVersionMatch.Groups[1].Value

  $FfmpegZip = Join-Path $WorkDir "ffmpeg.zip"
  $FfmpegUrl = "https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-$FfmpegVersion-essentials_build.zip"
  $FfmpegHashUrl = "$FfmpegUrl.sha256"
  Invoke-WebRequest -UseBasicParsing -Uri $FfmpegUrl -OutFile $FfmpegZip
  $FfmpegExpected = Get-FirstSha256 (Get-WebText $FfmpegHashUrl) "FFmpeg checksum file"
  $FfmpegArchiveHash = Assert-Sha256 $FfmpegZip $FfmpegExpected
  $FfmpegExtract = Join-Path $WorkDir "ffmpeg"
  Expand-Archive -LiteralPath $FfmpegZip -DestinationPath $FfmpegExtract -Force

  $Ffmpeg = Get-ChildItem -Path $FfmpegExtract -Recurse -Filter "ffmpeg.exe" | Select-Object -First 1
  $Ffprobe = Get-ChildItem -Path $FfmpegExtract -Recurse -Filter "ffprobe.exe" | Select-Object -First 1
  if (-not $Ffmpeg -or -not $Ffprobe) { throw "FFmpeg archive does not contain ffmpeg.exe and ffprobe.exe" }
  Copy-Item -LiteralPath $Ffmpeg.FullName -Destination (Join-Path $Target "ffmpeg.exe") -Force
  Copy-Item -LiteralPath $Ffprobe.FullName -Destination (Join-Path $Target "ffprobe.exe") -Force

  $LicenseHeaders = @{ "User-Agent" = "FDFN-release-builder" }
  Invoke-WebRequest -UseBasicParsing -Headers $LicenseHeaders -Uri "https://raw.githubusercontent.com/yt-dlp/yt-dlp/$YtDlpRuntimeVersion/THIRD_PARTY_LICENSES.txt" -OutFile (Join-Path $LicensesDir "yt-dlp-THIRD_PARTY_LICENSES.txt")
  Invoke-WebRequest -UseBasicParsing -Headers $LicenseHeaders -Uri "https://raw.githubusercontent.com/yt-dlp/yt-dlp/$YtDlpRuntimeVersion/LICENSE" -OutFile (Join-Path $LicensesDir "yt-dlp-LICENSE.txt")
  Invoke-WebRequest -UseBasicParsing -Headers $LicenseHeaders -Uri "https://raw.githubusercontent.com/denoland/deno/v$DenoRuntimeVersion/LICENSE.md" -OutFile (Join-Path $LicensesDir "deno-LICENSE.md")
  Invoke-WebRequest -UseBasicParsing -Headers $LicenseHeaders -Uri "https://raw.githubusercontent.com/FFmpeg/FFmpeg/master/COPYING.GPLv3" -OutFile (Join-Path $LicensesDir "ffmpeg-COPYING.GPLv3.txt")
  Invoke-WebRequest -UseBasicParsing -Headers $LicenseHeaders -Uri "https://raw.githubusercontent.com/pyinstaller/pyinstaller/v6.21.0/COPYING.txt" -OutFile (Join-Path $LicensesDir "pyinstaller-COPYING.txt")
  $PythonVersion = (python -c "import platform; print(platform.python_version())").Trim()
  if ($LASTEXITCODE -ne 0) { throw "Python version detection failed" }
  Invoke-WebRequest -UseBasicParsing -Headers $LicenseHeaders -Uri "https://raw.githubusercontent.com/python/cpython/v$PythonVersion/LICENSE" -OutFile (Join-Path $LicensesDir "python-LICENSE.txt")

  $Versions = [ordered]@{
    generatedAt = (Get-Date).ToUniversalTime().ToString("o")
    ytDlp = @{ version = $YtDlpRuntimeVersion; sha256 = $YtDlpHash; source = $YtDlpUrl; checksum = $YtDlpSumsUrl }
    deno = @{ version = $DenoRuntimeVersion; archiveSha256 = $DenoArchiveHash; sha256 = (Get-FileHash (Join-Path $Target "deno.exe") -Algorithm SHA256).Hash.ToLowerInvariant(); source = $DenoUrl; checksum = $DenoSumUrl }
    ffmpeg = @{ version = $FfmpegVersion; archiveSha256 = $FfmpegArchiveHash; source = $FfmpegUrl; checksum = $FfmpegHashUrl; correspondingSource = "https://github.com/FFmpeg/FFmpeg/tree/n$FfmpegVersion" }
    python = @{ version = $PythonVersion; source = "https://github.com/python/cpython/tree/v$PythonVersion" }
    pyinstaller = @{ version = "6.21.0"; source = "https://github.com/pyinstaller/pyinstaller/tree/v6.21.0" }
  }
  $Versions | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $Target "RUNTIME_VERSIONS.json") -Encoding UTF8
  Get-FileHash (Join-Path $Target "yt-dlp.exe"), (Join-Path $Target "deno.exe"), (Join-Path $Target "ffmpeg.exe"), (Join-Path $Target "ffprobe.exe") -Algorithm SHA256
}
finally {
  Assert-InVendor $WorkDir
  if (Test-Path -LiteralPath $WorkDir) { Remove-Item -LiteralPath $WorkDir -Recurse -Force }
}
