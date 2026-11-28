#ifndef MyAppVersion
  #define MyAppVersion "1.8.6"
#endif
#ifndef MyElectronVersion
  #define MyElectronVersion "0"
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
SolidCompression=no
WizardStyle=modern dark
WizardSizePercent=116,106

[Languages]
Name: "turkish"; MessagesFile: "compiler:Languages\Turkish.isl"

[Tasks]
Name: "desktopicon"; Description: "Masaüstü kısayolu oluştur"; Flags: checkedonce

[Files]
Source: "installer-art\office-*.png"; Flags: dontcopy noencryption
; Uygulama kodu ve arayüz katmanı: her kurulum ve güncellemede hızla yenilenir.
Source: "dist\Katman\resources\app\*"; DestDir: "{app}\resources\app"; Flags: ignoreversion recursesubdirs createallsubdirs
; Electron çalışma zamanı katmanı: yalnızca ilk kurulumda veya Electron sürümü değiştiğinde kopyalanır.
Source: "dist\Katman\*"; DestDir: "{app}"; Excludes: "resources\app\*"; Flags: ignoreversion recursesubdirs createallsubdirs; Check: ShouldCopyRuntime

[UninstallDelete]
Type: files; Name: "{userprograms}\Katman\Katman.lnk"
Type: dirifempty; Name: "{userprograms}\Katman"
Type: files; Name: "{autodesktop}\Katman.lnk"

[Run]
Filename: "{app}\Katman.exe"; Flags: nowait skipifsilent; Check: RelaunchAfterUpdate
Filename: "{app}\Katman.exe"; Description: "Katman'ı aç"; Flags: nowait postinstall skipifsilent; Check: not RelaunchAfterUpdate

[Code]
function RelaunchAfterUpdate(): Boolean;
begin
  Result := ExpandConstant('{param:KATMANRELAUNCH|0}') = '1';
end;

function IsKatmanRunning(): Boolean;
var
  ResultCode: Integer;
begin
  Result := Exec(
    ExpandConstant('{cmd}'),
    '/C tasklist /FI "IMAGENAME eq Katman.exe" /NH | find /I "Katman.exe"',
    '',
    SW_HIDE,
    ewWaitUntilTerminated,
    ResultCode
  ) and (ResultCode = 0);
end;

procedure CloseKatmanProcesses();
var
  ResultCode: Integer;
begin
  { The installer is launched by Katman and must survive closing its parent. }
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM Katman.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

function WaitForKatmanToClose(MaxChecks: Integer): Boolean;
var
  Check: Integer;
begin
  for Check := 1 to MaxChecks do
  begin
    if not IsKatmanRunning() then
    begin
      Result := True;
      Exit;
    end;
    Sleep(250);
  end;
  Result := not IsKatmanRunning();
end;

function AskAndCloseKatman(): Boolean;
var
  Answer: Integer;
begin
  Result := True;
  if not IsKatmanRunning() then
    Exit;
  if RelaunchAfterUpdate() and WaitForKatmanToClose(12) then
    Exit;
  if WizardSilent() or RelaunchAfterUpdate() then
  begin
    CloseKatmanProcesses();
    Exit;
  end;
  Answer := MsgBox(
    'Katman şu anda açık görünüyor.' + #13#10 + #13#10 +
    'Açık olan Katman uygulamasını kapatıp kuruluma devam edeyim mi?' + #13#10 +
    '(Hayır seçersen kurulum iptal edilir.)',
    mbConfirmation,
    MB_YESNO or MB_DEFBUTTON1
  );
  if Answer = IDYES then
  begin
    CloseKatmanProcesses();
    Result := True;
  end
  else
    Result := False;
end;

var
  RuntimeCheckDone: Boolean;
  CachedCopyRuntime: Boolean;

function GetTargetDir(): String;
begin
  if (WizardForm <> nil) and (Trim(WizardForm.DirEdit.Text) <> '') then
    Result := RemoveBackslashUnlessRoot(Trim(WizardForm.DirEdit.Text))
  else
    Result := ExpandConstant('{localappdata}\Programs\Katman');
end;

function IsUpdateMode(): Boolean;
begin
  Result := FileExists(GetTargetDir() + '\Katman.exe');
end;

function ShouldCopyRuntime(): Boolean;
var
  InstalledVer: AnsiString;
  InstalledPath: String;
begin
  if RuntimeCheckDone then
  begin
    Result := CachedCopyRuntime;
    Exit;
  end;
  RuntimeCheckDone := True;
  CachedCopyRuntime := True;
  if not IsUpdateMode() then
  begin
    Result := True;
    Exit;
  end;
  InstalledPath := GetTargetDir() + '\runtime-version.txt';
  if FileExists(InstalledPath) and LoadStringFromFile(InstalledPath, InstalledVer) then
  begin
    if Trim(String(InstalledVer)) = '{#MyElectronVersion}' then
      CachedCopyRuntime := False;
  end;
  Result := CachedCopyRuntime;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if IsUpdateMode() then
  begin
    if (PageID = wpSelectDir) or (PageID = wpSelectTasks) then
      Result := True;
  end;
end;

#include "installer-appearance.iss"

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  if not AskAndCloseKatman() then
    Result := 'Katman açık olduğu için kurulum iptal edildi.'
  else if not WaitForKatmanToClose(32) then
    Result := 'Katman kapatılamadı. Uygulamayı kapatıp yeniden dene.'
  else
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


