const
  PosterTickMs = 100;
  PosterHoldTicks = 60;
  PosterFramesPerScene = 4;
  PosterSceneCount = 3;
  PosterTimerId = 1707;

var
  ReadyPanel: TPanel;
  OfficePoster: TBitmapImage;
  ReadyHeading, ReadyVersion, ReadyDescription: TNewStaticText;
  PosterTimer: UINT_PTR;
  PosterFrame, PosterTicks: Integer;
  BackLeft, NextLeft, NextWidth, CancelLeft: Integer;

function SetTimer(hWnd: HWND; EventId: UINT_PTR; Interval: UINT; Callback: UINT_PTR): UINT_PTR;
  external 'SetTimer@user32.dll stdcall';
function KillTimer(hWnd: HWND; EventId: UINT_PTR): BOOL;
  external 'KillTimer@user32.dll stdcall';
function SystemParametersInfo(Action, Param: UINT; var Value: BOOL; Flags: UINT): BOOL;
  external 'SystemParametersInfoW@user32.dll stdcall';

function MakeReadyLabel(Left, Top, Width, Height, FontSize: Integer; Color: TColor; Bold: Boolean): TNewStaticText;
begin
  Result := TNewStaticText.Create(WizardForm);
  Result.Parent := ReadyPanel;
  Result.AutoSize := False;
  Result.WordWrap := True;
  Result.SetBounds(Left, Top, Width, Height);
  Result.StyleElements := Result.StyleElements - [seFont];
  Result.Font.Name := 'Segoe UI';
  Result.Font.Size := FontSize;
  Result.Font.Color := Color;
  if Bold then
    Result.Font.Style := [fsBold];
end;

procedure ShowPosterFrame();
begin
  OfficePoster.PngImage.LoadFromFile(ExpandConstant('{tmp}\office-') + IntToStr(PosterFrame) + '.png');
end;

procedure StopPosterTimer();
begin
  if PosterTimer <> 0 then
  begin
    KillTimer(WizardForm.Handle, PosterTimer);
    PosterTimer := 0;
  end;
end;

procedure AdvancePoster(Window: HWND; Message: UINT; EventId: UINT_PTR; Time: DWORD);
begin
  if (PosterTimer = 0) or not ReadyPanel.Visible then
    Exit;
  if PosterTicks > 0 then
  begin
    PosterTicks := PosterTicks - 1;
    Exit;
  end;
  PosterFrame := (PosterFrame + 1) mod (PosterFramesPerScene * PosterSceneCount);
  ShowPosterFrame();
  if (PosterFrame mod PosterFramesPerScene) = 0 then
    PosterTicks := PosterHoldTicks;
end;

procedure SetWizardTitle(Updating: Boolean);
begin
  if Updating then
    WizardForm.Caption := 'Katman Güncelleme · v{#MyAppVersion}'
  else
    WizardForm.Caption := 'Katman Kurulum · v{#MyAppVersion}';
end;

procedure InitializeWizard();
var
  PosterWidth, TextLeft, TextWidth, Frame: Integer;
begin
  if WizardSilent() then
    Exit;
  SetWizardTitle(IsUpdateMode());
  try
    for Frame := 0 to PosterFramesPerScene * PosterSceneCount - 1 do
      ExtractTemporaryFile('office-' + IntToStr(Frame) + '.png');
  except
    Log('Katman poster extraction failed: ' + GetExceptionMessage());
    Exit;
  end;

  BackLeft := WizardForm.BackButton.Left;
  NextLeft := WizardForm.NextButton.Left;
  NextWidth := WizardForm.NextButton.Width;
  CancelLeft := WizardForm.CancelButton.Left;

  ReadyPanel := TPanel.Create(WizardForm);
  ReadyPanel.Parent := WizardForm;
  ReadyPanel.Visible := False;
  ReadyPanel.BevelOuter := bvNone;
  ReadyPanel.StyleElements := ReadyPanel.StyleElements - [seClient];
  ReadyPanel.Color := StrToColor('#171B18');
  ReadyPanel.SetBounds(0, 0, WizardForm.ClientWidth, WizardForm.NextButton.Top - ScaleY(9));

  PosterWidth := ReadyPanel.Width * 44 div 100;
  OfficePoster := TBitmapImage.Create(WizardForm);
  OfficePoster.Parent := ReadyPanel;
  OfficePoster.Stretch := True;
  OfficePoster.SetBounds(0, 0, PosterWidth, ReadyPanel.Height);

  TextLeft := PosterWidth + ScaleX(24);
  TextWidth := ReadyPanel.Width - TextLeft - ScaleX(18);
  ReadyVersion := MakeReadyLabel(TextLeft, ScaleY(32), TextWidth, ScaleY(23), 11, StrToColor('#D3ED94'), True);
  ReadyHeading := MakeReadyLabel(TextLeft, ScaleY(63), TextWidth, ScaleY(64), 24, StrToColor('#F7F8F1'), True);
  ReadyDescription := MakeReadyLabel(TextLeft, ScaleY(133), TextWidth, ScaleY(76), 11, StrToColor('#DCE3D9'), False);
end;

procedure CurPageChanged(CurPageID: Integer);
var
  Updating: Boolean;
  Animate: BOOL;
begin
  if ReadyPanel = nil then
  begin
    if (CurPageID = wpReady) and IsUpdateMode() then
      WizardForm.NextButton.Caption := '&Güncelle';
    Exit;
  end;
  StopPosterTimer();
  if CurPageID <> wpReady then
  begin
    ReadyPanel.Hide();
    WizardForm.OuterNotebook.Show();
    WizardForm.BackButton.Left := BackLeft;
    WizardForm.NextButton.Left := NextLeft;
    WizardForm.NextButton.Width := NextWidth;
    WizardForm.CancelButton.Left := CancelLeft;
    Exit;
  end;

  Updating := IsUpdateMode();
  SetWizardTitle(Updating);
  if Updating then
  begin
    ReadyVersion.Caption := 'v{#MyAppVersion}';
    ReadyHeading.Caption := 'Güncelleme hazır';
    ReadyDescription.Caption := 'Katman’ın yeni sürümü kurulmaya hazır.';
    WizardForm.NextButton.Caption := '&Güncelle';
    PosterFrame := 2 * PosterFramesPerScene;
  end
  else
  begin
    ReadyVersion.Caption := 'İlk kurulum';
    ReadyHeading.Caption := 'Katman’ı kur';
    ReadyDescription.Caption := 'Katman bilgisayarınıza kurulmaya hazır.';
    WizardForm.NextButton.Caption := '&Kur';
    PosterFrame := 0;
  end;

  WizardForm.NextButton.Width := ScaleX(106);
  WizardForm.NextButton.Left := CancelLeft + WizardForm.CancelButton.Width - WizardForm.NextButton.Width;
  WizardForm.CancelButton.Left := WizardForm.NextButton.Left - ScaleX(8) - WizardForm.CancelButton.Width;
  WizardForm.BackButton.Left := WizardForm.CancelButton.Left - ScaleX(8) - WizardForm.BackButton.Width;
  ShowPosterFrame();
  WizardForm.OuterNotebook.Hide();
  ReadyPanel.Show();
  ReadyPanel.BringToFront();
  PosterTicks := PosterHoldTicks;
  Animate := True;
  SystemParametersInfo($1042, 0, Animate, 0); { SPI_GETCLIENTAREAANIMATION }
  if Animate then
    PosterTimer := SetTimer(WizardForm.Handle, PosterTimerId, PosterTickMs, CreateCallback(@AdvancePoster));
end;

procedure DeinitializeSetup();
begin
  StopPosterTimer();
end;
