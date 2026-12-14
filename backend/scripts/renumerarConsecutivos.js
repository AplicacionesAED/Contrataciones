// Deja la numeración de consecutivos sin huecos (2026-12-14). Desde ese día un borrador no gasta número (lo recibe al
// enviarse), pero antes los borradores eliminados o abandonados sí lo gastaban. Este script:
//   1. A los BORRADORES que tienen número se lo quita (quedan con código temporal BORR-…, como los borradores nuevos).
//   2. En cada serie (mismo prefijo: tipo, proyecto y frente) renumera las solicitudes NO completadas por fecha de
//      creación, ocupando los números libres más bajos. Las COMPLETADAS conservan su número (pueden estar en PDF, Adpro o
//      evaluaciones fuera de la app).
//   3. Corrige el texto de las notificaciones ya enviadas, deja cada contador (`contador_consecutivos`) en el último
//      número usado de su serie y renombra las carpetas de Google Drive (<raiz>/<Directas|Indirectas>/<consecutivo>).
// Por defecto es SIMULACRO (no escribe nada, solo lista los cambios). Con --aplicar escribe en la base dentro de una
// transacción y guarda un respaldo JSON con cada cambio (número anterior -> nuevo) en --salida (por defecto, la carpeta
// actual). Correrlo de nuevo no cambia nada si ya no hay huecos.
//
//   node scripts/renumerarConsecutivos.js
//   node scripts/renumerarConsecutivos.js --aplicar [--salida=C:/ruta/respaldos] [--sin-drive]
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { QueryTypes } = require('sequelize');
const sequelize = require('../src/config/db');
const { TIPO_ABREV, consecutivoBorrador, esConsecutivoBorrador } = require('../src/modules/solicitud/solicitud.consecutivo');

const APLICAR = process.argv.includes('--aplicar');
const SIN_DRIVE = process.argv.includes('--sin-drive');
const SALIDA = (process.argv.find((a) => a.startsWith('--salida=')) ?? '').slice('--salida='.length) || '.';
const RE_NUMERO = /^(.*)-(\d{3,})$/;
const ABREV_A_TIPO = Object.fromEntries(Object.entries(TIPO_ABREV).map(([tipo, abrev]) => [abrev, tipo]));

// "D-ODS-BK-ISLALAGUNA" -> "DIRECTA-ORDEN_SERVICIO-BK-ISLALAGUNA"; "ODS-BK-KALA1" -> "ORDEN_SERVICIO-BK-KALA1"
// (misma clave que generarConsecutivo en solicitud.consecutivo.js). null si el prefijo no tiene la forma esperada.
function claveContador(prefijo, categoria) {
  const partes = prefijo.split('-');
  if (categoria === 'DIRECTA') {
    if (partes[0] !== 'D') return null;
    partes.shift();
  }
  const tipo = ABREV_A_TIPO[partes[0]];
  if (!tipo) return null;
  return `${categoria === 'DIRECTA' ? 'DIRECTA-' : ''}${tipo}-${partes.slice(1).join('-')}`;
}

const pad = (n, largo) => String(n).padStart(Math.max(3, largo), '0');

// Calcula todos los cambios sin escribir nada. Exportado para probarlo aparte.
function planificar(filas) {
  const cambios = []; // { id, estado, categoria, anterior, nuevo, motivo }
  const series = new Map(); // prefijo -> { categoria, filas: [] }

  for (const s of filas) {
    if (esConsecutivoBorrador(s.consecutivo)) continue;
    const m = RE_NUMERO.exec(s.consecutivo);
    // La serie se registra también por sus borradores: si todas sus solicitudes eran borradores, queda vacía y su
    // contador debe volver a 0 (si no, el primer envío tomaría el número siguiente al último borrador).
    const clave = m ? `${s.categoria}|${m[1]}` : null;
    if (clave && !series.has(clave)) series.set(clave, { prefijo: m[1], categoria: s.categoria, filas: [] });
    if (s.estado === 'BORRADOR') {
      cambios.push({ id: s.id, estado: s.estado, categoria: s.categoria, anterior: s.consecutivo, nuevo: consecutivoBorrador(), motivo: 'borrador: queda sin número' });
      continue;
    }
    if (!m) continue; // forma desconocida: no se toca
    series.get(clave).filas.push({ ...s, numero: Number(m[2]), largo: m[2].length });
  }

  const contadores = []; // { clave, ultimo, prefijo }
  for (const serie of series.values()) {
    const fijas = serie.filas.filter((f) => f.estado === 'COMPLETADA');
    const movibles = serie.filas
      .filter((f) => f.estado !== 'COMPLETADA')
      .sort((a, b) => new Date(a.creado_en) - new Date(b.creado_en) || a.numero - b.numero || a.id - b.id);
    const ocupados = new Set(fijas.map((f) => f.numero));
    let candidato = 1;
    let ultimo = Math.max(0, ...fijas.map((f) => f.numero));
    for (const f of movibles) {
      while (ocupados.has(candidato)) candidato++;
      ocupados.add(candidato);
      ultimo = Math.max(ultimo, candidato);
      if (candidato !== f.numero) {
        cambios.push({ id: f.id, estado: f.estado, categoria: f.categoria, anterior: f.consecutivo, nuevo: `${serie.prefijo}-${pad(candidato, f.largo)}`, motivo: 'renumerada' });
      }
      candidato++;
    }
    const clave = claveContador(serie.prefijo, serie.categoria);
    if (clave) contadores.push({ clave, ultimo, prefijo: serie.prefijo });
  }
  return { cambios, contadores };
}

async function aplicarEnBase({ cambios, contadores }, transaction) {
  const q = (sql, replacements) => sequelize.query(sql, { replacements, transaction });
  // Dos pasos para no chocar con la restricción UNIQUE al intercambiar números (A->B mientras B->C).
  for (const c of cambios) await q('UPDATE solicitudes SET consecutivo = :tmp WHERE id = :id', { tmp: `TMP-RENUM-${c.id}`, id: c.id });
  for (const c of cambios) await q('UPDATE solicitudes SET consecutivo = :nuevo WHERE id = :id', { nuevo: c.nuevo, id: c.id });

  // Notificaciones: también en dos pasos (marcador intermedio) para no encadenar reemplazos. \m y \M = límites de palabra.
  const renumeradas = cambios.filter((c) => c.motivo === 'renumerada');
  const re = (texto) => `\\m${texto.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}\\M`;
  for (const c of renumeradas) {
    await q(`UPDATE notificaciones SET titulo = regexp_replace(titulo, :re, :marca, 'g'), mensaje = regexp_replace(mensaje, :re, :marca, 'g') WHERE titulo ~ :re OR mensaje ~ :re`, { re: re(c.anterior), marca: `\u0001${c.id}\u0001` });
  }
  for (const c of renumeradas) {
    await q(`UPDATE notificaciones SET titulo = replace(titulo, :marca, :nuevo), mensaje = replace(mensaje, :marca, :nuevo) WHERE titulo LIKE :like OR mensaje LIKE :like`, { marca: `\u0001${c.id}\u0001`, nuevo: c.nuevo, like: `%\u0001${c.id}\u0001%` });
  }

  for (const k of contadores) {
    await q(
      `INSERT INTO contador_consecutivos (tipo, anio, ultimo) VALUES (:clave, :anio, :ultimo)
       ON CONFLICT (tipo) DO UPDATE SET ultimo = :ultimo`,
      { clave: k.clave, anio: new Date().getFullYear(), ultimo: k.ultimo }
    );
  }
}

// Carpetas de Drive: dos pasos (nombre temporal) para no chocar entre ellas. Una carpeta que no existe se ignora.
async function renombrarCarpetas(cambios) {
  const googleDrive = require('../src/services/googleDrive');
  let renombradas = 0;
  for (const categoria of ['DIRECTA', 'INDIRECTA']) {
    const delGrupo = cambios.filter((c) => c.categoria === categoria);
    if (delGrupo.length === 0) continue;
    const carpetas = await googleDrive.listarCarpetasCategoria(categoria);
    const porNombre = new Map(carpetas.map((c) => [c.name, c.id]));
    const pendientes = delGrupo.map((c) => ({ ...c, carpetaId: porNombre.get(c.anterior) })).filter((c) => c.carpetaId);
    for (const c of pendientes) await googleDrive.renombrar(c.carpetaId, `TMP-RENUM-${c.id}`);
    for (const c of pendientes) {
      await googleDrive.renombrar(c.carpetaId, c.nuevo);
      renombradas++;
    }
  }
  return renombradas;
}

async function main() {
  const filas = await sequelize.query('SELECT id, consecutivo, categoria, estado, creado_en FROM solicitudes ORDER BY id', { type: QueryTypes.SELECT });
  const plan = planificar(filas);
  const { cambios, contadores } = plan;

  console.log(`Solicitudes: ${filas.length}. Cambios: ${cambios.length} (${cambios.filter((c) => c.motivo !== 'renumerada').length} borradores quedan sin número, ${cambios.filter((c) => c.motivo === 'renumerada').length} renumeradas).`);
  for (const c of cambios) console.log(`  [${c.estado}] ${c.anterior} -> ${c.motivo === 'renumerada' ? c.nuevo : '(sin número)'}`);
  console.log(`Contadores a ajustar: ${contadores.length}`);
  for (const k of contadores) console.log(`  ${k.clave} = ${k.ultimo}`);

  if (!APLICAR) {
    console.log('\nSIMULACRO: no se cambió nada. Agrega --aplicar para escribir.');
    return;
  }
  if (cambios.length === 0 && contadores.length === 0) {
    console.log('Nada que cambiar.');
    return;
  }

  const respaldo = path.resolve(SALIDA, `renumeracion-consecutivos-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.mkdirSync(path.dirname(respaldo), { recursive: true });
  fs.writeFileSync(respaldo, JSON.stringify({ fecha: new Date().toISOString(), cambios, contadores }, null, 2));
  console.log(`\nRespaldo: ${respaldo}`);

  await sequelize.transaction((transaction) => aplicarEnBase(plan, transaction));
  console.log('Base actualizada.');

  if (SIN_DRIVE) {
    console.log('Drive: omitido (--sin-drive).');
  } else {
    try {
      console.log(`Drive: ${await renombrarCarpetas(cambios)} carpetas renombradas.`);
    } catch (err) {
      console.error(`Drive: no se pudieron renombrar las carpetas (${err.message}). La base ya quedó bien; los archivos se reubican solos en el siguiente guardado de cada solicitud.`);
    }
  }
}

if (require.main === module) {
  main()
    .then(() => sequelize.close())
    .catch(async (err) => {
      console.error(err);
      await sequelize.close();
      process.exit(1);
    });
}

module.exports = { planificar, aplicarEnBase, claveContador };
