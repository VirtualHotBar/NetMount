; Windows keeps executable files locked while their processes are running.
; Stop only the sidecars from this installation before replacing their files.

!include "LogicLib.nsh"

!macro NM_STOP_LOCKING_SIDECARS
  DetailPrint "Stopping sidecars from this NetMount installation..."
  Push $0
  System::Call 'Kernel32::SetEnvironmentVariable(t "NETMOUNT_NSIS_INSTALL_DIR", t "$INSTDIR") i.r0'
  ${If} $0 != 0
    ; Pass the path as data, including when the installation path has quotes.
    nsExec::ExecToLog /TIMEOUT=15000 `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$binaries = [IO.Path]::GetFullPath([IO.Path]::Combine($$env:NETMOUNT_NSIS_INSTALL_DIR, 'binaries')); Get-Process -Name rclone*,openlist* -ErrorAction SilentlyContinue | ForEach-Object { try { $$binary = $$_.Path; if ($$binary -and [IO.Path]::GetDirectoryName($$binary) -ieq $$binaries -and [IO.Path]::GetFileName($$binary) -imatch '^(rclone|openlist)(-(x86_64|aarch64|i686)-pc-windows-msvc)?[.]exe$$') { $$_.Kill(); [void]$$_.WaitForExit(5000) } } catch {} }"`
    Pop $0
    System::Call 'Kernel32::SetEnvironmentVariable(t "NETMOUNT_NSIS_INSTALL_DIR", p 0)'
  ${EndIf}
  Pop $0
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro NM_STOP_LOCKING_SIDECARS
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro NM_STOP_LOCKING_SIDECARS
!macroend

; NetMount stores its installed profile under %USERPROFILE%\.netmount and
; %USERPROFILE%\.cache\netmount instead of Tauri's app-data directories.
; Include those owned directories when the uninstaller's "Delete app data"
; option is selected. Custom cache and transfer directories are user-owned
; locations and are intentionally left untouched.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    ExpandEnvStrings $0 "%USERPROFILE%"
    ${If} $0 != ""
      RmDir /r "$0\.netmount"
      RmDir /r "$0\.cache\netmount"
    ${EndIf}
  ${EndIf}
!macroend
