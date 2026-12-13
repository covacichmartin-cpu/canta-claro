// Arma la base de CANTACLARO2019 desde cero, solo con los datos de CHALTEN al 20/09/2019
// (carpeta BACKUP-2019, copia de Z RECUPERADOS\BACKUP-2019). No usa nada de la base 2017 ni del sistema anterior.
// Uso: node src/armar2019.js            (si la base ya existe, no hace nada)
//      node src/armar2019.js --forzar   (borra la base de CANTACLARO2019 y la vuelve a armar)
const fs = require('fs');
const path = require('path');
const { readDbf } = require('./dbf');
const { abrir, ESQUEMA, VISTA, DB_PATH, VENTAS_DIR } = require('./db');

if (fs.existsSync(DB_PATH) && !process.argv.includes('--forzar')) {
  console.log(`La base ya existe en ${DB_PATH}. Para armarla de nuevo: node src/armar2019.js --forzar`);
  process.exit(0);
}
for (const ext of ['', '-wal', '-shm']) fs.rmSync(DB_PATH + ext, { force: true });

const db = abrir();
db.exec(ESQUEMA);
db.exec(VISTA);
db.exec('CREATE TABLE IF NOT EXISTS config (clave TEXT PRIMARY KEY, valor TEXT)');
const listas = readDbf(path.join(VENTAS_DIR, 'COD_LPR.DBF')).rows;
const insL = db.prepare('INSERT OR REPLACE INTO listas (lista, nombre) VALUES (?, ?)');
for (const r of listas) if (r.LISTA) insL.run(r.LISTA, r.DESCRIPC);
db.prepare("INSERT OR REPLACE INTO config (clave, valor) VALUES ('armado_desde', 'CHALTEN 2019 limpio')").run();
db.close();
console.log(`Base vacía creada en ${DB_PATH}. Cargando CHALTEN 2019...`);
require('child_process').execFileSync(process.execPath, ['--no-warnings', path.join(__dirname, 'importar2019.js'), VENTAS_DIR], { stdio: 'inherit' });
