' Abre el sistema Canta Claro como programa de escritorio (ventana propia, sin consola).
' Sirve para las dos formas de uso:
'  - instalado con INSTALAR.bat: hay un config.ini en la carpeta de arriba (puerto, datos, copias) y Node propio en la carpeta node.
'  - sin config.ini (carpeta de Drive): puerto 3019 y datos en %LOCALAPPDATA%\CantaClaro2019.
' Arranca el servidor oculto si hace falta y lo apaga cuando se cierra la ventana.
Option Explicit
Dim sh, fso, env, dir, raiz, cfg, node, url, datos, nombre, puerto, edge, perfil, i, t0, yaAndaba
Dim actualizo, ok
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
Set env = sh.Environment("Process")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
raiz = fso.GetParentFolderName(dir)

' Valores sin config.ini
puerto = "3019"
nombre = "Canta Claro"
datos = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\CantaClaro2019"

cfg = raiz & "\config.ini"
If fso.FileExists(cfg) Then
  puerto = "3020"
  datos = raiz & "\datos"
  Dim f, linea, p, k, v
  Set f = fso.OpenTextFile(cfg, 1)
  Do While Not f.AtEndOfStream
    linea = Trim(f.ReadLine)
    p = InStr(linea, "=")
    If p > 1 And Left(linea, 1) <> ";" Then
      k = UCase(Trim(Left(linea, p - 1)))
      v = sh.ExpandEnvironmentStrings(Trim(Mid(linea, p + 1)))
      Select Case k
        Case "PUERTO": puerto = v
        Case "NOMBRE": nombre = v
        Case "DATOS": datos = v
        Case "COPIAS": env("DISQUERIA_COPIAS") = v
        Case "LISTADOS": env("DISQUERIA_LISTADOS") = v
      End Select
    End If
  Loop
  f.Close
End If

url = "http://localhost:" & puerto & "/"
perfil = datos & "\ventana"
If Not fso.FolderExists(datos) Then fso.CreateFolder datos
env("PORT") = puerto
env("DISQUERIA_DATA") = datos
env("CHALTEN_DIR") = raiz & "\BACKUP-2019"
env("CHALTEN_2019_DIR") = raiz & "\BACKUP-2019"

node = raiz & "\node\node.exe"
If Not fso.FileExists(node) Then node = "node"

Function Q(s)
  Q = """" & s & """"
End Function

Function Anda()
  On Error Resume Next
  Dim h
  Set h = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  h.setTimeouts 1000, 1000, 3000, 3000
  h.open "GET", url & "api/meta", False
  h.send
  Anda = (Err.Number = 0 And h.status = 200)
  On Error GoTo 0
End Function

Sub Apagar()
  On Error Resume Next
  Dim h
  Set h = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  h.setTimeouts 2000, 2000, 60000, 60000
  h.open "POST", url & "api/apagar", False
  h.send
  On Error GoTo 0
End Sub

Function Correr(args, esperar)
  Correr = sh.Run("cmd /c """ & Q(node) & " --no-warnings " & args & " >> " & Q(datos & "\servidor.log") & " 2>&1""", 0, esperar)
End Function

' Cuantos servidores de esta carpeta estan corriendo (el que se esta apagando cuenta)
Function Servidores()
  On Error Resume Next
  Dim w, p, n
  n = 0
  Set w = GetObject("winmgmts:\\.\root\cimv2")
  For Each p In w.ExecQuery("SELECT CommandLine FROM Win32_Process WHERE Name = 'node.exe'")
    If InStr(1, p.CommandLine, "src\server.js", 1) > 0 And InStr(1, p.CommandLine, dir, 1) > 0 Then n = n + 1
  Next
  If Err.Number <> 0 Then n = -1
  Servidores = n
  On Error GoTo 0
End Function

Function Arrancar()
  Correr "src\server.js", False
  ' Hasta 15 minutos (lo normal son segundos; si no hay base, la arma desde BACKUP-2019).
  ' Si el anterior todavia se estaba apagando (guarda la copia al cerrar), el nuevo no pudo arrancar:
  ' cada 10 segundos, si no queda ninguno corriendo, se lanza otra vez.
  For i = 1 To 1800
    WScript.Sleep 500
    If Anda() Then Exit For
    If i Mod 20 = 0 Then
      If Servidores() = 0 Then Correr "src\server.js", False
    End If
  Next
  Arrancar = Anda()
End Function

yaAndaba = Anda()
If Not yaAndaba Then
  sh.CurrentDirectory = dir
  ' Buscar version nueva del programa: si no hay fuente configurada o no hay internet, sigue igual sin avisar
  actualizo = Correr("src\actualizar.js", True)
  ok = Arrancar()
  If Not ok And actualizo = 10 Then
    Correr "src\actualizar.js --revertir", True
    ok = Arrancar()
  End If
  If Not ok Then
    MsgBox "El sistema no pudo arrancar." & vbCrLf & "Revisa el archivo:" & vbCrLf & datos & "\servidor.log", vbExclamation, nombre
    WScript.Quit 1
  End If
End If

edge = sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe"
If Not fso.FileExists(edge) Then edge = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe"
If Not fso.FileExists(edge) Then
  sh.Run url  ' sin Edge: se abre en el navegador comun
  WScript.Quit 0
End If

' Ventana propia (modo aplicacion, perfil separado, sin extensiones) y esperamos a que se cierre
t0 = Timer
sh.Run Q(edge) & " --app=" & url & " --user-data-dir=" & Q(perfil) & " --no-first-run --no-default-browser-check --disable-extensions --disable-sync --window-size=1280,800", 1, True

' Si volvio enseguida es porque la ventana ya estaba abierta (doble clic repetido): no apagar
If Abs(Timer - t0) < 4 Then WScript.Quit 0

' Se cerro la ventana: apagar el servidor (hace la copia de seguridad al cerrar)
Apagar
