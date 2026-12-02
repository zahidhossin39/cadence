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

!macro NSIS_HOOK_PREINSTALL
  ${If} ${FileExists} "$LOCALAPPDATA\Cadence\uninstall.exe"
    ; _?= runs the uninstaller in place so ExecWait really waits for it.
    ExecWait '"$LOCALAPPDATA\Cadence\uninstall.exe" /S _?=$LOCALAPPDATA\Cadence'
    ; Running in place, it can't delete itself.
    Delete "$LOCALAPPDATA\Cadence\uninstall.exe"
    RMDir "$LOCALAPPDATA\Cadence"
  ${EndIf}
!macroend
