' Abre el sistema Canta Claro como programa de escritorio (ventana propia, sin consola).
' Sirve para las dos formas de uso:
'  - instalado con INSTALAR.bat: hay un config.ini en la carpeta de arriba (puerto, datos, copias) y Node propio en la carpeta node.
'  - sin config.ini (carpeta de Drive): puerto 3019 y datos en %LOCALAPPDATA%\CantaClaro2019.
' Arranca el servidor oculto si hace falta y lo apaga cuando se cierra la ventana.
Option Explicit
Dim sh, fso, env, dir, raiz, cfg, node, url, api, datos, nombre, puerto, edge, perfil, i, t0, yaAndaba
Dim actualizo, ok, marca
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

' Desde el Drive: el acceso del escritorio usa una copia del icono en esta compu
' (si apunta al Drive, Windows lo muestra en blanco cuando el archivo todavía no bajó)
If Not fso.FileExists(cfg) Then CopiarIcono
Sub CopiarIcono()
  On Error Resume Next
  Dim carpeta, lnk, acceso
  carpeta = sh.ExpandEnvironmentStrings("%USERPROFILE%") & "\CantaClaro2019-icono"
  If Not fso.FolderExists(carpeta) Then fso.CreateFolder carpeta
  fso.CopyFile dir & "\public\icono.ico", carpeta & "\icono.ico", True
  lnk = sh.SpecialFolders("Desktop") & "\Canta Claro 2019.lnk"
  If fso.FileExists(lnk) Then
    Set acceso = sh.CreateShortcut(lnk)
    If acceso.IconLocation <> carpeta & "\icono.ico,0" Then acceso.IconLocation = carpeta & "\icono.ico,0": acceso.Save
  End If
  On Error GoTo 0
End Sub

url = "http://localhost:" & puerto & "/"
marca = datos & "\arrancando.marca"
' Las consultas internas van directo a 127.0.0.1: "localhost" prueba antes ::1 y en Windows eso demora unos 2 segundos
api = "http://127.0.0.1:" & puerto & "/"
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
  h.open "GET", api & "api/meta", False
  h.send
  Anda = (Err.Number = 0 And h.status = 200)
  On Error GoTo 0
End Function

' Avisa al sistema que se va a abrir una ventana (asi no se apaga mientras abre). Falso si no esta o se esta cerrando.
Function Abriendo()
  On Error Resume Next
  Abriendo = False
  If Servidores() = 0 Then Exit Function
  Dim h
  Set h = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  h.setTimeouts 1000, 1000, 3000, 3000
  h.open "POST", api & "api/abriendo", False
  h.send
  Abriendo = (Err.Number = 0 And h.status = 200)
  If Err.Number = 0 And h.status = 404 Then Abriendo = Anda()  ' servidor de una version anterior
  On Error GoTo 0
End Function

' Hay una ventana abierta (o abriendose) del sistema
Function Abierto()
  On Error Resume Next
  Abierto = False
  If Servidores() = 0 Then Exit Function
  Dim h
  Set h = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  h.setTimeouts 1000, 1000, 3000, 3000
  h.open "GET", api & "api/abierto", False
  h.send
  Abierto = (Err.Number = 0 And h.status = 200)
  On Error GoTo 0
End Function

Function Arrancando()
  On Error Resume Next
  Arrancando = False
  If fso.FileExists(marca) Then Arrancando = (DateDiff("s", fso.GetFile(marca).DateLastModified, Now) < 120)
  On Error GoTo 0
End Function
Sub Marcar(si)
  On Error Resume Next
  If si Then fso.CreateTextFile(marca, True).WriteLine Now Else fso.DeleteFile marca, True
  On Error GoTo 0
End Sub

Sub Apagar()
  On Error Resume Next
  Dim h
  Set h = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  h.setTimeouts 2000, 2000, 60000, 60000
  h.open "POST", api & "api/apagar", False
  h.send
  On Error GoTo 0
End Sub

Function Correr(args, esperar)
  Correr = sh.Run("cmd /c """ & Q(node) & " --no-warnings " & args & " >> " & Q(datos & "\servidor.log") & " 2>&1""", 0, esperar)
End Function

' Cuantos procesos de esta carpeta hay corriendo: servidores (llevan la carpeta del programa como argumento)
' o lanzadores (este mismo INICIAR.vbs). -1 si no se pudo averiguar.
Function Contar(exe, marca)
  On Error Resume Next
  Dim w, p, n
  n = 0
  Set w = GetObject("winmgmts:\\.\root\cimv2")
  For Each p In w.ExecQuery("SELECT CommandLine FROM Win32_Process WHERE Name = '" & exe & "'")
    If InStr(1, p.CommandLine, marca, 1) > 0 Then n = n + 1
  Next
  If Err.Number <> 0 Then n = -1
  Contar = n
  On Error GoTo 0
End Function
Function Servidores()
  Servidores = Contar("node.exe", "src\server.js " & Q(dir))
End Function

Function Arrancar()
  Dim t, ultimo
  ' Si todavia se esta apagando el anterior (guarda la copia al cerrar), se espera a que termine
  t = Now
  Do While Servidores() > 0 And DateDiff("s", t, Now) < 120
    WScript.Sleep 1000
  Loop
  Correr "src\server.js " & Q(dir), False
  ultimo = Now
  Arrancar = False
  ' Hasta 15 minutos (lo normal son segundos; si no hay base, la arma desde BACKUP-2019).
  ' Si no quedo ninguno corriendo (por ejemplo, el puerto estaba ocupado), se lanza otra vez cada 10 segundos.
  t = Now
  Do While DateDiff("s", t, Now) < 900
    WScript.Sleep 500
    If Anda() Then Arrancar = True: Exit Do
    If DateDiff("s", ultimo, Now) >= 10 Then
      If Servidores() = 0 Then Correr "src\server.js " & Q(dir), False
      ultimo = Now
    End If
  Loop
End Function

' Doble clic repetido: si otro lanzador ya esta arrancando el sistema (marca en la carpeta de datos), se espera
' a que termine; si el otro abrio la ventana, este no hace nada. Un lanzador que solo espera que termine de
' cerrarse Edge no deja marca, asi que no frena a nadie.
If Arrancando() Then
  t0 = Now
  Do While Arrancando() And DateDiff("s", t0, Now) < 120
    WScript.Sleep 500
  Loop
  If Abierto() Then WScript.Quit 0
End If
Marcar True

yaAndaba = Abriendo()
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
    Marcar False
    WScript.Quit 1
  End If
  Abriendo
End If
Marcar False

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

' Se cerro la ventana: pedir que se apague (lo hace cuando no queda ninguna ventana abierta y guarda la copia de seguridad despues)
Apagar
