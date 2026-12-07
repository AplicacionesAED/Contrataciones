// El consecutivo de las solicitudes dejó de llevar el prefijo "SOL-" (2026-12-07, migración 20261207130000). Las
// carpetas de Drive <raiz>/<Directas|Indirectas>/<consecutivo> se llaman igual que el consecutivo: este script les quita
// el prefijo para que sigan coincidiendo (si no, el siguiente guardado de la solicitud crea una carpeta nueva y mueve
// ahí sus archivos, y la vieja queda vacía).
// Por defecto es SIMULACRO (no renombra nada): agregar --aplicar. Idempotente: solo toca carpetas que empiezan por
// "SOL-"; si ya existe una carpeta con el nombre nuevo, la deja como está y lo informa.
//
//   node scripts/renombrarCarpetasSinSol.js            (simulacro)
//   node scripts/renombrarCarpetasSinSol.js --aplicar
require('dotenv').config();
const googleDrive = require('../src/services/googleDrive');

const APLICAR = process.argv.includes('--aplicar');

async function main() {
  let renombradas = 0;
  let omitidas = 0;
  for (const categoria of ['DIRECTA', 'INDIRECTA']) {
    const carpetas = await googleDrive.listarCarpetasCategoria(categoria);
    const nombres = new Set(carpetas.map((c) => c.name));
    console.log(`${categoria}: ${carpetas.length} carpetas`);
    for (const c of carpetas) {
      if (!c.name.startsWith('SOL-')) continue;
      const nuevo = c.name.slice(4);
      if (nombres.has(nuevo)) {
        console.log(`  ! ${c.name}: ya existe ${nuevo}, se deja como está`);
        omitidas++;
        continue;
      }
      console.log(`  ${APLICAR ? '+' : '-'} ${c.name} -> ${nuevo}`);
      if (APLICAR) await googleDrive.renombrar(c.id, nuevo);
      nombres.add(nuevo);
      renombradas++;
    }
  }
  console.log(`${APLICAR ? 'Renombradas' : 'Se renombrarían'}: ${renombradas}. Omitidas: ${omitidas}.${APLICAR ? '' : ' (simulacro: agrega --aplicar)'}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
