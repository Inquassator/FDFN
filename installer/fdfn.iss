#define MyAppName "FDFN Companion"
#define MyAppVersion "0.5.0-beta.2"
#define MyAppPublisher "FDFN contributors"
#define MyAppURL "https://github.com/Inquassator/FDFN"
#define MyAppExeName "FDFNCompanion.exe"

[Setup]
AppId={{9D5C9D1E-BB29-4784-B34B-9B6C6DE9DF3E}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}/issues
AppUpdatesURL={#MyAppURL}/releases/latest
DefaultDirName={localappdata}\Programs\FDFN
DefaultGroupName=FDFN
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=output
OutputBaseFilename=FDFN-Setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
SetupLogging=yes
LicenseFile=..\LICENSE
InfoBeforeFile=..\THIRD_PARTY_NOTICES.md
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\{#MyAppExeName}
VersionInfoVersion=0.5.0.2
VersionInfoDescription=FDFN Companion Installer
VersionInfoCompany={#MyAppPublisher}
VersionInfoCopyright=MIT License

[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "..\dist\FDFNCompanion\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "com.fdfn.companion.json"; DestDir: "{app}"; Flags: ignoreversion

[Registry]
Root: HKCU; Subkey: "Software\Google\Chrome\NativeMessagingHosts\com.fdfn.companion"; ValueType: string; ValueName: ""; ValueData: "{app}\com.fdfn.companion.json"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Microsoft\Edge\NativeMessagingHosts\com.fdfn.companion"; ValueType: string; ValueName: ""; ValueData: "{app}\com.fdfn.companion.json"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Chromium\NativeMessagingHosts\com.fdfn.companion"; ValueType: string; ValueName: ""; ValueData: "{app}\com.fdfn.companion.json"; Flags: uninsdeletekey

[Icons]
Name: "{group}\FDFN on GitHub"; Filename: "https://github.com/Inquassator/FDFN"
Name: "{group}\Uninstall FDFN Companion"; Filename: "{uninstallexe}"

[Run]
Filename: "{app}\{#MyAppExeName}"; Parameters: "--version"; Description: "Проверить установку Companion"; Flags: runhidden waituntilterminated skipifsilent
