; NSIS installer hooks (bundle.windows.nsis.installerHooks in tauri.conf.json).
;
; Breather was called Cadence up to 0.1.0. The installer keys its folder and
; its Add/Remove Programs entry on the product name, so an update from Cadence
; would otherwise install Breather beside it and leave two copies starting at
; login. Before installing, silently remove the old Cadence copy.
;
; Silent uninstall keeps the user's data: the uninstaller only deletes app data
; when its "Delete app data" box is ticked, and /S shows no boxes. Both names
; share the identifier com.cadence.desk, so Breather finds the same data folder.

Var BreatherMigrated
Var BreatherHadDesktopLink

!macro NSIS_HOOK_PREINSTALL
  ${If} ${FileExists} "$LOCALAPPDATA\Cadence\uninstall.exe"
    StrCpy $BreatherMigrated 1
    ${If} ${FileExists} "$DESKTOP\Cadence.lnk"
      StrCpy $BreatherHadDesktopLink 1
    ${EndIf}
    ; _?= runs the uninstaller in place so ExecWait really waits for it.
    ExecWait '"$LOCALAPPDATA\Cadence\uninstall.exe" /S _?=$LOCALAPPDATA\Cadence'
    ; Running in place, it can't delete itself.
    Delete "$LOCALAPPDATA\Cadence\uninstall.exe"
    RMDir "$LOCALAPPDATA\Cadence"
  ${EndIf}
!macroend

; An update skips making shortcuts, and the old uninstaller just removed
; Cadence's. Put Breather's in their place, or it vanishes from Start.
!macro NSIS_HOOK_POSTINSTALL
  ${If} $BreatherMigrated = 1
    ${IfNot} ${FileExists} "$SMPROGRAMS\${PRODUCTNAME}.lnk"
      CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    ${EndIf}
    ${If} $BreatherHadDesktopLink = 1
    ${AndIfNot} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
      CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      !insertmacro SetLnkAppUserModelId "$DESKTOP\${PRODUCTNAME}.lnk"
    ${EndIf}
  ${EndIf}
!macroend
