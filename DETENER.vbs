' Apaga el sistema Canta Claro que corre en segundo plano (usa el puerto de config.ini).
Option Explicit
Dim sh, fso, raiz, cfg, f, linea, puerto, h, ok
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
raiz = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
puerto = "3019"
cfg = raiz & "\config.ini"
If fso.FileExists(cfg) Then
  puerto = "3020"
  Set f = fso.OpenTextFile(cfg, 1)
  Do While Not f.AtEndOfStream
    linea = Trim(f.ReadLine)
    If UCase(Left(linea, 7)) = "PUERTO=" Then puerto = Trim(Mid(linea, 8))
  Loop
  f.Close
End If
On Error Resume Next
Set h = CreateObject("MSXML2.ServerXMLHTTP.6.0")
h.setTimeouts 2000, 2000, 60000, 60000
h.open "POST", "http://127.0.0.1:" & puerto & "/api/apagar?ya=1", False
h.send
ok = (Err.Number = 0 And h.status = 200)
On Error GoTo 0
If WScript.Arguments.Count > 0 Then WScript.Quit 0  ' modo silencioso (lo usa DESINSTALAR.bat)
If ok Then
  MsgBox "El sistema se apago (y guardo una copia de seguridad).", vbInformation, "Canta Claro"
Else
  MsgBox "El sistema no estaba corriendo.", vbInformation, "Canta Claro"
End If
