; Wait for a normal shutdown. Never override a cancelled draft prompt by
; force-closing the application. Do not run binaries from a selected directory.
!macro customCheckAppRunning
  Push $R7
  Push $R8
  StrCpy $R7 0
  relayCheck:
    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R8
    StrCmp $R8 603 relayDone
    StrCmp $R8 0 0 relayRetry
    IntCmp $R7 40 relayRetry relayWait relayRetry
  relayWait:
    Sleep 250
    IntOp $R7 $R7 + 1
    Goto relayCheck
  relayRetry:
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "請先儲存工作，從系統匣結束 RelayClient，再按「重試」。若程式已關閉，請稍候再試。" /SD IDCANCEL IDRETRY relayCheck
    ${nsProcess::Unload}
    SetErrorLevel 1
    Quit
  relayDone:
    ${nsProcess::Unload}
    Pop $R8
    Pop $R7
!macroend
