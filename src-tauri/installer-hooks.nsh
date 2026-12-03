!macro NSIS_HOOK_PREINSTALL
  DetailPrint "Closing existing Issei instances..."
  nsExec::Exec 'taskkill /F /IM issei.exe'
!macroend

!macro NSIS_HOOK_POSTINSTALL
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DetailPrint "Closing existing Issei instances..."
  nsExec::Exec 'taskkill /F /IM issei.exe'
!macroend
