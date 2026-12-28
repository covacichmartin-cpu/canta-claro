# Canta Claro

Sistema local para una disquería: catálogo, precios, stock, movimientos, listados en PDF, tienda web básica
y Mercado Libre simulado. Corre en la PC (Node.js + SQLite) y se abre en su propia ventana.

**Acá está solo el programa.** Los datos del negocio (base, archivos del sistema viejo, copias, informes y fotos)
viven en cada PC y nunca se publican: `.gitignore` es una lista blanca que deja pasar únicamente el código.

## Cómo se abre
- `INICIAR.vbs`: lo que ejecuta el acceso directo. Busca si hay versión nueva, arranca el servidor oculto y abre la ventana.
  Al cerrar la ventana hace una copia de seguridad y apaga el servidor.
- `INICIAR.bat`: igual, pero con ventana de texto, para ver errores.
- `DETENER.vbs`: apaga el servidor si quedó corriendo.

Necesita Node.js 22.13 o más nuevo (el instalador trae el suyo). No usa paquetes externos.

## Dónde quedan los datos
- Instalado con `INSTALAR.bat`: lo dice `config.ini`, en la carpeta de arriba (puerto, datos, copias, listados).
- Sin `config.ini`: puerto 3019, datos en `%LOCALAPPDATA%\CantaClaro2019`, copias en `Documentos\Canta Claro 2019 - Copias`.
- Si no hay base, se arma leyendo los `.dbf` del sistema viejo desde la carpeta `BACKUP-2019` (solo se leen).

## Teclado
Todo se maneja con teclado; la barra de abajo muestra las teclas. **F1** (o el botón Ayuda de arriba) explica cómo se hace cada cosa.
Las teclas se cambian en `public/teclado.js` (tabla TECLAS) y los textos de la ayuda en `public/ayuda.js` (lista TEMAS).

## Fotos de tapa
- Con el programa abierto se buscan solas, de a una, empezando por los discos con stock. Los casetes no se buscan.
- Fuentes: MusicBrainz, Discogs, Apple Music y Deezer, por código de barras y, si no, por artista + título.
- Discogs necesita una clave gratuita: se carga con F8 y queda solo en esa PC.
- En la ficha: F2 tapa en grande, F3 contratapa en grande, F9 volver a buscar, F6 cargar una foto propia (`PUT /api/tapas/<id>/foto`).
- Las imágenes quedan en la carpeta `tapas` de los datos de cada PC y además se comparten entre las PCs en `CANTACLARO2019\TAPAS COMPARTIDAS` (Drive): cada PC sube las que bajó, trae las de las otras (solo de discos con stock, primero las tapas; si un disco pasa a tener stock, entra en la pasada siguiente) y no vuelve a buscar lo que otra ya buscó. Detalle en `src/tapas_compartidas.js`. Stock y ventas no se comparten.

## Copias de seguridad
Se hacen al cerrar, antes de cada actualización, una vez por día y con F9. No se borra ninguna sola.

Además se pueden mandar al Drive de Canta Claro (`src/copias_drive.js`): se activa con F9, como admin, solo en la compu del negocio.
La carpeta se reconoce por la marca `Canta Claro - Copias\_canta_claro.json`, no por la letra. Si no hay Drive o internet, sale después.
**Traer base de…** (`src/ver_base.js`) abre la última copia en otro puerto y otra carpeta, solo para mirar.

## Usuarios
- `src/usuarios.js`. `admin` puede todo; los demás crean y modifican artículos, stock, precios y tapas. Los permisos los controla el servidor.
- En la versión instalada el ingreso es obligatorio y la primera vez se crean las contraseñas. Sin `config.ini` ni `usuarios.json`, no se pide.
- Quedan en `usuarios.json`, en los datos de cada PC (solo la huella). No van en las copias ni en el repositorio. Protege el uso del programa, no los archivos de la PC.

## Vencimiento
La versión instalada vence en la fecha `VENCE` de `src/licencia.js`. Después queda solo para consultar (siguen las copias y la actualización). Se renueva cambiando la fecha y publicando.

## Actualizaciones automáticas
- Al abrir, el programa compara su `version.json` con el de este repositorio (`cantaClaro.fuenteActualizaciones` en `package.json`).
- Si hay versión nueva: copia los datos, baja los archivos, verifica la huella (sha256) de cada uno, guarda la versión
  anterior y reemplaza solo archivos del programa. Si la nueva no arranca, vuelve sola a la anterior.
- Sin internet o sin GitHub, sigue con la versión que tiene.
- Registro: `actualizacion\registro.log`, en la carpeta de datos.
- También a mano: **F12** (o el botón Actualizar de la barra de abajo). Si baja una versión nueva, hay que cerrar y volver a abrir.
- Las comisiones del desarrollador no están en el código: salen de `comisiones.json`, en la carpeta de arriba del programa, solo en las PCs que las usan. Sin ese archivo valen 0 y no se muestran.
- **Para publicar:** doble clic en `PUBLICAR.bat`. Numera la versión, arma `version.json`, muestra los archivos y los sube.

## Estructura
- `src/server.js`: servidor web y API · `src/db.js`: esquema · `src/pdf.js`: listados
- `src/buscar_tapas.js`: fotos · `src/copia.js`: copias · `src/actualizar.js` y `src/publicar.js`: versiones
- `src/dbf.js`, `src/importar*.js`, `src/armar2019.js`: importación del sistema viejo
- `public/`: pantallas
