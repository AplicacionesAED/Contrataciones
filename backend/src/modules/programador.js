// Programador diario de la sincronización de terceros desde SharePoint (pedido del usuario, 2026-12-16; antes solo
// corría cuando alguien pulsaba el botón de Terceros). Mismo patrón que el programador de Cartera.
//
// Corre una vez al día a las AUTO_SYNC_HORA (por defecto 08:00, hora de Bogotá): trae el Excel de debida diligencia
// (SEGUIMIENTO DEBIDA DILIGENCIA.xlsx, sitio COMPRAS) y actualiza aprobación, confidencialidad y SAGRILAFT de los
// terceros. El botón manual sigue funcionando.
// Vive en el proceso del servidor (un solo contenedor): sin dependencias nuevas. Si el servidor está apagado a esa
// hora, ese día no corre (no se recupera al volver a arrancar, para que un despliegue a media mañana no la dispare de
// nuevo). AUTO_SYNC=false lo desactiva.
const DEFAULT_HORA = '08:00';
const ZONA = 'America/Bogota';

let ultimoDiaEjecutado = null;
let ejecutando = false;
let ultimaEjecucion = null;

function ahoraBogota(fecha = new Date()) {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(fecha)
      .map((p) => [p.type, p.value])
  );
  return { dia: `${partes.year}-${partes.month}-${partes.day}`, minutos: Number(partes.hour) * 60 + Number(partes.minute) };
}

function minutosDeHora(texto) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(texto || '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

async function ejecutarSincronizacion() {
  if (ejecutando) return null;
  ejecutando = true;
  const t0 = Date.now();
  try {
    console.log('[programador] Iniciando sincronización de terceros desde SharePoint');
    const stats = await require('./tercero/tercero.sync').sincronizarTerceros();
    ultimaEjecucion = { en: new Date().toISOString(), ok: true, ...stats };
    console.log(`[programador] Terceros sincronizados: ${stats.total - stats.errors} de ${stats.total} (errores: ${stats.errors}) en ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (err) {
    ultimaEjecucion = { en: new Date().toISOString(), ok: false, error: err.message };
    console.error('[programador] Sincronización de terceros falló:', err.message);
  } finally {
    ejecutando = false;
  }
  return ultimaEjecucion;
}

function iniciar() {
  if (process.env.AUTO_SYNC === 'false') return;
  const hora = process.env.AUTO_SYNC_HORA || DEFAULT_HORA;
  const objetivo = minutosDeHora(hora);
  if (objetivo == null) {
    console.error(`[programador] Hora inválida (AUTO_SYNC_HORA="${hora}"), se esperaba HH:MM. No se programa nada.`);
    return;
  }
  // Si el servidor arranca ya pasada la hora de hoy, hoy se da por ejecutado (ver nota arriba).
  const inicio = ahoraBogota();
  if (inicio.minutos >= objetivo) ultimoDiaEjecutado = inicio.dia;
  console.log(`[programador] Sincronización de terceros todos los días a las ${hora} (hora de Bogotá)`);

  setInterval(() => {
    const { dia, minutos } = ahoraBogota();
    if (minutos < objetivo || ultimoDiaEjecutado === dia) return;
    ultimoDiaEjecutado = dia;
    ejecutarSincronizacion();
  }, 60 * 1000).unref();
}

const estado = () => ({ ejecutando, ultimaEjecucion, ultimoDiaEjecutado });

module.exports = { iniciar, ejecutarSincronizacion, estado };
