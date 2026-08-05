$ErrorActionPreference = "Stop"
$ManifestPath = Join-Path (Join-Path $env:LOCALAPPDATA "FDFN") "dev-native-host.json"
$Keys = @(
  "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.fdfn.companion",
  "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.fdfn.companion",
  "HKCU:\Software\Chromium\NativeMessagingHosts\com.fdfn.companion"
)

foreach ($Key in $Keys) {
  if (-not (Test-Path -LiteralPath $Key)) { continue }
  $Current = (Get-Item -LiteralPath $Key).GetValue("")
  if ($Current -eq $ManifestPath) {
    Remove-Item -LiteralPath $Key -Force
  }
}
if (Test-Path -LiteralPath $ManifestPath) {
  Remove-Item -LiteralPath $ManifestPath -Force
}
Write-Output "FDFN development Native Messaging registration removed"
