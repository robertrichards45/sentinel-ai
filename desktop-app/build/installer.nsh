; Save the installer's own file name next to the app. When it was downloaded from a phone setup link it is
; "Alice-Setup-<code>.exe", and Alice uses that code once to pair herself with that phone. Updates write
; "installer.exe", which carries no code and is ignored.
!macro customInstall
  FileOpen $0 "$INSTDIR\setup-from.txt" w
  FileWrite $0 "$EXEFILE"
  FileClose $0
!macroend
