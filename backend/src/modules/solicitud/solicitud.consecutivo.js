// Puerto literal de src/lib/utils.ts (abbreviate, normalizeFrenteName,
// buildConsecutivo) + src/lib/consecutivo.ts (resolveConsecutivoAbbrs) de la
// app Next.js original. Formato: {TIPO_ABREV}-{PROY_ABBR}-{FRENTE_NORMALIZED}-{NNN} (Directa: con `D-` adelante).
// Hasta 2026-12-07 llevaba además el prefijo `SOL-`; se quitó también de las solicitudes existentes (migración
// 20261207130000).
const crypto = require('crypto');
const sequelize = require('../../config/db');
const Proyecto = require('../proyecto/proyecto.model');
const Frente = require('../frente/frente.model');

const TIPO_ABREV = {
  ORDEN_SERVICIO: 'ODS',
  CONTRATO: 'CONT',
  OTROSI_TIEMPO: 'OST',
  OTROSI_TIEMPO_CANTIDAD: 'OSTC',
  TRAMITE_CUENTA: 'TCC',
  TRAMITE_FACTURAS: 'TFC',
  TRAMITE_CUENTAS_RECURRENTES: 'TCR',
  TRAMITE_CUENTAS_OCASIONALES: 'TCO',
  TRAMITE_BONIFICACIONES_COMISIONES: 'TBC',
};

// Primeras `letterLength` letras mayúsculas de un nombre, sin acentos/espacios.
function abbreviate(name, letterLength) {
  const normalized = Array.from(name.normalize('NFD'))
    .filter((ch) => {
      const cp = ch.codePointAt(0) ?? 0;
      return cp < 0x0300 || cp > 0x036f;
    })
    .join('')
    .toUpperCase();
  return normalized.replace(/[^A-Z]/g, '').slice(0, letterLength).padEnd(letterLength, 'X');
}

// Nombre completo del frente en mayúsculas, sin acentos/espacios/especiales
// (dígitos se conservan). Ej. "KALA 1" -> "KALA1".
function normalizeFrenteName(name) {
  return Array.from(name.normalize('NFD'))
    .filter((ch) => {
      const cp = ch.codePointAt(0) ?? 0;
      return cp < 0x0300 || cp > 0x036f;
    })
    .join('')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

// Las directas llevan un segmento `D` adelante para distinguirse a simple vista; las indirectas no llevan prefijo.
function buildConsecutivo(tipo, proyAbbr, frenAbbr, numero, categoria) {
  const abrev = TIPO_ABREV[tipo] ?? tipo;
  const num = String(numero).padStart(3, '0');
  const prefix = categoria === 'DIRECTA' ? 'D-' : '';
  return `${prefix}${abrev}-${proyAbbr}-${frenAbbr}-${num}`;
}

// Compartido por la creación normal, la de otrosí, y el import histórico --
// las tres necesitan exactamente la misma regla de abreviación.
async function resolveConsecutivoAbbrs(proyectoId, firstFrenteId) {
  const [proyecto, frente] = await Promise.all([
    Proyecto.findByPk(proyectoId, { attributes: ['nombre', 'codigo_consecutivo'] }),
    firstFrenteId ? Frente.findByPk(firstFrenteId, { attributes: ['nombre'] }) : Promise.resolve(null),
  ]);

  const proyAbbr = proyecto?.codigo_consecutivo?.trim() || abbreviate(proyecto?.nombre ?? String(proyectoId), 3);
  const frenAbbr = normalizeFrenteName(frente?.nombre ?? String(firstFrenteId ?? ''));

  return { proyAbbr, frenAbbr };
}

// Genera el consecutivo siguiente para (tipo, proyecto, frente) de forma
// transaccional -- SIEMPRE recibe la `transaction` ya abierta por el caller
// (nunca abre la suya propia). Un INSERT ... ON CONFLICT DO UPDATE atómico
// (no find-then-increment) es obligatorio acá: dos requests concurrentes
// creando una solicitud del mismo tipo/proyecto/frente no pueden terminar con
// el mismo consecutivo -- Postgres toma el lock de fila en el propio UPSERT,
// un find-then-increment separado tendría una carrera entre el find y el
// update.
async function generarConsecutivo(tipo, categoria, proyectoId, firstFrenteId, transaction) {
  const { proyAbbr, frenAbbr } = await resolveConsecutivoAbbrs(proyectoId, firstFrenteId);
  // La key de INDIRECTA se deja *bit a bit* igual a como estaba antes de que
  // existiera `categoria` -- cualquier cambio acá rompería la continuidad de
  // los contadores reales ya poblados por la Fase 9 (esta key es la PK de
  // contador_consecutivos). Las directas usan una key nueva, propia, que
  // arranca en 1 sin colisión posible con la indirecta del mismo tipo/frente.
  const key = categoria === 'DIRECTA' ? `DIRECTA-${tipo}-${proyAbbr}-${frenAbbr}` : `${tipo}-${proyAbbr}-${frenAbbr}`;

  const [rows] = await sequelize.query(
    `INSERT INTO contador_consecutivos (tipo, anio, ultimo) VALUES ($1, $2, 1)
     ON CONFLICT (tipo) DO UPDATE SET ultimo = contador_consecutivos.ultimo + 1
     RETURNING ultimo`,
    { bind: [key, new Date().getFullYear()], transaction }
  );

  return buildConsecutivo(tipo, proyAbbr, frenAbbr, rows[0].ultimo, categoria);
}

// Borradores sin número (2026-12-14): un borrador nuevo NO consume consecutivo -- lo recibe al enviarse
// (solicitud.estado.js#ENVIAR) o al completar un histórico. Mientras tanto la columna (NOT NULL, única) guarda un código
// temporal que nunca se muestra: la API lo devuelve como `null` (consecutivoVisible) y la UI dice "Borrador". Así,
// eliminar o abandonar un borrador no deja huecos en la numeración.
const PREFIJO_BORRADOR = 'BORR-';
const consecutivoBorrador = () => `${PREFIJO_BORRADOR}${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
const esConsecutivoBorrador = (c) => typeof c === 'string' && c.startsWith(PREFIJO_BORRADOR);
const consecutivoVisible = (c) => (esConsecutivoBorrador(c) ? null : c ?? null);

// "D-ODS-BK-ISLALAGUNA-007" -> { prefijo: "D-ODS-BK-ISLALAGUNA", numero: 7 } (null si no tiene esa forma).
const RE_NUMERO = /^(.*)-(\d{3,})$/;
function partirConsecutivo(consecutivo) {
  const m = RE_NUMERO.exec(consecutivo ?? '');
  return m ? { prefijo: m[1], numero: Number(m[2]) } : null;
}

// Prefijo -> clave de `contador_consecutivos`, la misma que arma generarConsecutivo:
// "D-ODS-BK-ISLALAGUNA" -> "DIRECTA-ORDEN_SERVICIO-BK-ISLALAGUNA"; "ODS-BK-KALA1" -> "ORDEN_SERVICIO-BK-KALA1".
const ABREV_A_TIPO = Object.fromEntries(Object.entries(TIPO_ABREV).map(([tipo, abrev]) => [abrev, tipo]));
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

// Al eliminar una solicitud con número (2026-12-14), el contador de su serie vuelve al número más alto que sigue
// existiendo: si era la última, el siguiente envío reutiliza su número y no queda hueco. Si había otras después, su
// número queda libre en medio (no se reasigna). Llamar DESPUÉS de borrarla, dentro de la misma transacción.
async function ajustarContadorTrasEliminar(consecutivo, categoria, transaction) {
  const partes = partirConsecutivo(consecutivo);
  const clave = partes && claveContador(partes.prefijo, categoria);
  if (!clave) return;
  const [filas] = await sequelize.query(
    `SELECT consecutivo FROM solicitudes WHERE categoria = $1 AND consecutivo LIKE $2`,
    { bind: [categoria, `${partes.prefijo.replace(/[\\%_]/g, '\\$&')}-%`], transaction }
  );
  const restantes = filas.map((f) => partirConsecutivo(f.consecutivo)).filter((p) => p && p.prefijo === partes.prefijo).map((p) => p.numero);
  const ultimo = Math.max(0, ...restantes);
  await sequelize.query(`UPDATE contador_consecutivos SET ultimo = $1 WHERE tipo = $2 AND ultimo > $1`, { bind: [ultimo, clave], transaction });
}

module.exports = { partirConsecutivo, claveContador, ajustarContadorTrasEliminar, consecutivoBorrador, esConsecutivoBorrador, consecutivoVisible, TIPO_ABREV, abbreviate, normalizeFrenteName, buildConsecutivo, resolveConsecutivoAbbrs, generarConsecutivo };
