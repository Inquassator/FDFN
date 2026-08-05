param(
  [string]$ExtensionId = "ceaoelobapgnjjghgfahidbnjldnandh"
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Executable = [IO.Path]::GetFullPath((Join-Path $ProjectRoot "dist\FDFNCompanion\FDFNCompanion.exe"))
if (-not (Test-Path -LiteralPath $Executable)) {
  throw "Build the Companion first: scripts\build-companion.ps1 -SkipRuntimeDownload"
}
if ($ExtensionId -notmatch '^[a-p]{32}$') { throw "Invalid Chromium extension ID" }

$DataDir = Join-Path $env:LOCALAPPDATA "FDFN"
$ManifestPath = Join-Path $DataDir "dev-native-host.json"
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
$Manifest = [ordered]@{
  name = "com.fdfn.companion"
  description = "FDFN development Native Messaging host"
  path = $Executable
  type = "stdio"
  allowed_origins = @("chrome-extension://$ExtensionId/")
}
$ManifestJson = $Manifest | ConvertTo-Json -Depth 3
[IO.File]::WriteAllText($ManifestPath, $ManifestJson, [Text.UTF8Encoding]::new($false))

$Keys = @(
  "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.fdfn.companion",
  "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.fdfn.companion",
  "HKCU:\Software\Chromium\NativeMessagingHosts\com.fdfn.companion"
)
foreach ($Key in $Keys) {
  New-Item -Path $Key -Force | Out-Null
  Set-Item -Path $Key -Value $ManifestPath
}
Write-Output "Development Native Messaging host registered for $ExtensionId"
Write-Output "Manifest: $ManifestPath"
