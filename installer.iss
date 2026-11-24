#ifndef MyAppVersion
  #define MyAppVersion "1.5.3"
#endif

[Setup]
AppId={{0669479E-F7B7-4DA3-8A03-2E52EE087ABE}
AppName=Katman
AppVersion={#MyAppVersion}
AppPublisher=Agari Software
DefaultDirName={localappdata}\Programs\Katman
DefaultGroupName=Katman
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
CloseApplications=no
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
Name: "desktopicon"; Description: "Masaüstü kısayolu oluştur"; Flags: checkedonce

[Files]
Source: "dist\Katman\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[UninstallDelete]
Type: files; Name: "{userprograms}\Katman\Katman.lnk"
Type: dirifempty; Name: "{userprograms}\Katman"
Type: files; Name: "{autodesktop}\Katman.lnk"

[Run]
Filename: "{app}\Katman.exe"; Description: "Katman'ı aç"; Flags: nowait postinstall skipifsilent

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  // Sistem tepsisinde açık kalan eski Katman sürecini dosya kopyalamadan önce sessizce kapat
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM Katman.exe /T', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := '';
end;

procedure SafeCreateShortcut(const LinkFile, TargetFile, WorkDir, IconFile: String);
var
  ResultCode: Integer;
  PsCmd: String;
begin
  try
    ForceDirectories(ExtractFileDir(LinkFile));
    CreateShellLink(LinkFile, 'Katman — Ajan Ofisi', TargetFile, '', WorkDir, IconFile, 0, SW_SHOWNORMAL);
    Exit;
  except
    // Windows Defender Denetimli Klasör Erişimi geçici kurulum sürecini engellerse (0x80070005),
    // imzalı Windows PowerShell üzerinden sessiz yedek oluştur; mevcut kısayol varsa hata penceresi gösterme.
  end;
  if not FileExists(LinkFile) then
  begin
    PsCmd := '-NoProfile -NonInteractive -WindowStyle Hidden -Command "' +
      'try { $ws = New-Object -ComObject WScript.Shell; ' +
      '$s = $ws.CreateShortcut(''' + LinkFile + '''); ' +
      '$s.TargetPath = ''' + TargetFile + '''; ' +
      '$s.WorkingDirectory = ''' + WorkDir + '''; ' +
      '$s.IconLocation = ''' + IconFile + ',0''; ' +
      '$s.Save() } catch {}"';
    Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), PsCmd, '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ExePath, IconPath, StartDir: String;
begin
  if CurStep = ssPostInstall then
  begin
    ExePath := ExpandConstant('{app}\Katman.exe');
    IconPath := ExpandConstant('{app}\resources\app\assets\katman.ico');
    StartDir := ExpandConstant('{app}');
    SafeCreateShortcut(ExpandConstant('{userprograms}\Katman\Katman.lnk'), ExePath, StartDir, IconPath);
    if WizardIsTaskSelected('desktopicon') then
      SafeCreateShortcut(ExpandConstant('{autodesktop}\Katman.lnk'), ExePath, StartDir, IconPath);
  end;
end;


