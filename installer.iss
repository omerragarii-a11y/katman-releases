#ifndef MyAppVersion
  #define MyAppVersion "1.5.0"
#endif

[Setup]
AppId={{0669479E-F7B7-4DA3-8A03-2E52EE087ABE}
AppName=Katman
AppVersion={#MyAppVersion}
DefaultDirName={localappdata}\Programs\Katman
DefaultGroupName=Katman
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=dist
OutputBaseFilename=Katman-Kurulum-v{#MyAppVersion}
SetupIconFile=assets\katman.ico
UninstallDisplayIcon={app}\resources\app\assets\katman.ico
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "turkish"; MessagesFile: "compiler:Languages\Turkish.isl"

[Tasks]
Name: "desktopicon"; Description: "Masaüstü kısayolu oluştur"; Flags: unchecked

[Files]
Source: "dist\Katman\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Katman"; Filename: "{app}\Katman.exe"; IconFilename: "{app}\resources\app\assets\katman.ico"
Name: "{autodesktop}\Katman"; Filename: "{app}\Katman.exe"; IconFilename: "{app}\resources\app\assets\katman.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\Katman.exe"; Description: "Katman'ı aç"; Flags: nowait postinstall skipifsilent

