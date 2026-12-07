// Importaciones de evaluaciones en dos pasos (de la app Evaluaciones; unificación con Contratación, fase 5, 2026-12-02):
// `previsualizar` lee el archivo y devuelve lo que se haría (sin escribir nada), con coincidencias y avisos; `aplicar` recibe lo
// revisado (se puede corregir tercero, frente o especialidad, o excluir filas) y lo escribe.
// Cambios frente a la app original: solo se evalúa a TERCEROS de Contratación (una fila sin tercero no se importa; decisión del
// usuario), el contrato es la SOLICITUD (por su consecutivo) y los frentes son los de Contratación. Ya no se importan contratos ni
// proveedores: esos datos viven en Contratación.
const XLSX = require('xlsx');
const { Op } = require('sequelize');
const ApiError = require('../../utils/ApiError');
const sequelize = require('../../config/db');
const { Evaluacion, EvaluacionImportacion } = require('./evaluacion.model');
const Tercero = require('../tercero/tercero.model');
const Solicitud = require('../solicitud/solicitud.model');
const Frente = require('../frente/frente.model');
const Proyecto = require('../proyecto/proyecto.model');
const Especialidad = require('../especialidad/especialidad.model');
const Usuario = require('../usuario/usuario.model');
const imp = require('../../utils/evaluacionImportadores');
const { sugerirFrente } = require('../../utils/evaluacionSugerencias');
const { normalizarNit, normalizarTexto, clave, nucleoRazonSocial } = require('../../utils/evaluacionTexto');
const { bandaDe, NA } = require('../../utils/evaluacionPuntaje');
const formatos = require('./evaluacionFormato.service');
const evaluacionesSvc = require('./evaluacion.service');
const { parametros } = require('./evaluacionCatalogo.service');

// ── Lectura de archivos ──
function leerLibro(buffer) {
  try {
    const libro = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    return libro.SheetNames.map((nombre) => ({ nombre, filas: XLSX.utils.sheet_to_json(libro.Sheets[nombre], { header: 1, raw: true, defval: null, blankrows: true }) }));
  } catch {
    throw new ApiError(422, 'No se pudo leer el archivo: debe ser un Excel (.xlsx o .xls)');
  }
}
const hojaPreferida = (hojas, re) => hojas.find((h) => re.test(h.nombre)) ?? hojas[0];

async function textoPdf(buffer) {
  const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: false }).promise;
  } catch {
    throw new ApiError(422, 'No se pudo leer el PDF');
  }
  const paginas = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const contenido = await (await doc.getPage(i)).getTextContent();
    paginas.push(contenido.items.map((it) => it.str).join(' '));
  }
  return paginas.join('\n');
}

// ── Coincidencias con los datos de Contratación ──
async function catalogos() {
  const [frentes, especialidades, terceros] = await Promise.all([
    Frente.findAll({ include: [{ model: Proyecto, as: 'proyecto', attributes: ['nombre'] }] }),
    Especialidad.findAll({ attributes: ['id', 'nombre'] }),
    Tercero.findAll({ attributes: ['id', 'razon_social', 'nit'] }),
  ]);
  return {
    frentes: frentes.map((f) => ({ id: f.id, codigo: f.codigo, nombre: f.nombre, etapa: f.etapa, proyecto: f.proyecto?.nombre ?? null })),
    especialidades: especialidades.map((e) => ({ id: e.id, nombre: e.nombre })),
    terceros: terceros.map((t) => ({ id: t.id, razonSocial: t.razon_social, nit: t.nit, nitNormal: normalizarNit(t.nit), clave: clave(t.razon_social), nucleo: nucleoRazonSocial(t.razon_social) })),
  };
}
const resumenTercero = (t) => (t ? { id: t.id, nit: t.nit, razonSocial: t.razonSocial } : null);
const resumenFrente = (f) => (f ? { id: f.id, codigo: f.codigo, nombre: f.nombre, proyecto: f.proyecto, etapa: f.etapa != null ? `E${f.etapa}` : null } : null);
const resumenEspecialidad = (e) => (e ? { id: e.id, nombre: e.nombre } : null);

// Tercero por NIT (sin puntos ni dígito de verificación) o, sin NIT, por la razón social exacta o sin el tipo de sociedad.
function terceroPor({ nit, nombre }, terceros) {
  const n = normalizarNit(nit);
  if (n) {
    const t = terceros.find((x) => x.nitNormal === n);
    if (t) return t;
  }
  if (!nombre || clave(nombre).length < 4) return null;
  const exactos = terceros.filter((t) => t.clave === clave(nombre));
  if (exactos.length === 1) return exactos[0];
  const porNucleo = terceros.filter((t) => t.nucleo === nucleoRazonSocial(nombre));
  return porNucleo.length === 1 ? porNucleo[0] : null;
}

// Especialidad por texto ("1. MAMPOSTERIA Y PAÑETE", "MAMPOSTERIA").
function especialidadPorTexto(texto, especialidades) {
  if (!texto) return null;
  const t = clave(texto.replace(/^\d+\.\s*/, ''));
  return especialidades.find((e) => clave(e.nombre) === t) ?? (t.length > 4 ? especialidades.find((e) => clave(e.nombre).includes(t) || t.includes(clave(e.nombre))) : null) ?? null;
}

// Frente por código de obra o por nombre + etapa (el nombre solo no basta: "Urbanismo" existe en todos los proyectos).
function frentePorTexto({ codigo, texto, etapa }, frentes) {
  if (codigo) {
    const f = frentes.find((x) => x.codigo && x.codigo === String(codigo).toUpperCase());
    if (f) return f;
  }
  const s = sugerirFrente(`${texto ?? ''} ${etapa ? `ETAPA ${String(etapa).replace(/^E/, '')}` : ''}`, frentes);
  return s?.frente ?? null;
}

// ── Evaluaciones importadas: se crean FINALIZADAS con consecutivo oficial y quedan marcadas con su origen ──
async function crearImportada(d, usuario, transaction) {
  const formato = await formatos.vigente(d.tipo);
  const tercero = await Tercero.findByPk(d.terceroId, { transaction });
  if (!tercero) throw new ApiError(422, `${d.origenDetalle ?? 'Fila'}: el tercero no existe`);
  const fila = {
    tipo: d.tipo,
    estado: 'FINALIZADA',
    origen: d.origen,
    origen_detalle: d.origenDetalle ? String(d.origenDetalle).slice(0, 255) : null,
    formato_version_id: formato.id,
    tercero_id: tercero.id,
    solicitud_id: d.solicitudId ?? null,
    contratista: tercero.razon_social,
    nit: normalizarNit(tercero.nit) || null,
    especialidad_id: d.especialidadId ?? null,
    frente_id: d.frenteId ?? null,
    frente_texto: d.frenteTexto ?? null,
    etapa: d.etapa ?? null,
    codigo_obra: d.codigoObra ?? null,
    estado_obra: d.tipo === 'EI' ? null : d.estadoObra ?? null,
    fecha: d.fecha,
    evaluador_nombre: d.evaluadorNombre ?? null,
    evaluador_cedula: d.evaluadorCedula ?? null,
    respuestas: d.respuestas ?? {},
    puntaje: d.puntaje,
    puntaje_archivo: d.puntajeArchivo ?? null,
    justificacion: d.justificacion ?? null,
    observaciones: d.observaciones ?? null,
    finalizada_en: new Date(),
    creado_por: usuario.id,
    actualizado_por: usuario.id,
  };
  if (fila.frente_id && !fila.codigo_obra) fila.codigo_obra = (await Frente.findByPk(fila.frente_id, { transaction }))?.codigo ?? null;
  fila.consecutivo = await evaluacionesSvc.siguienteConsecutivo(fila.tipo, fila.fecha, transaction);
  const e = await Evaluacion.create(fila, { transaction });
  await evaluacionesSvc.registrar(e.id, usuario, 'IMPORTAR', { origen: d.origen, detalle: d.origenDetalle ?? null }, transaction);
  return e;
}

// Ya existe una evaluación igual (mismo tipo, tercero, fecha y puntaje): evita duplicar al importar dos veces el mismo archivo.
async function existeIgual({ tipo, terceroId, fecha, puntaje }) {
  if (!terceroId) return false;
  return Boolean(await Evaluacion.findOne({ where: { tercero_id: terceroId, tipo, fecha, puntaje, estado: { [Op.ne]: 'ANULADA' } }, attributes: ['id'] }));
}

// ── Informe mensual de seguimiento (Excel con varias hojas) ──
async function previsualizarMensual(buffer) {
  const hojas = imp.analizarLibroMensual(leerLibro(buffer));
  const { frentes, especialidades, terceros } = await catalogos();
  const params = await parametros();
  for (const h of hojas) {
    if (h.omitida) continue;
    h.frente = resumenFrente(frentePorTexto({ texto: h.frenteTexto, etapa: h.etapa }, frentes));
    for (const e of h.evaluaciones) {
      e.tercero = resumenTercero(terceroPor({ nombre: e.contratista }, terceros));
      e.especialidad = resumenEspecialidad(especialidadPorTexto(e.especialidadTexto, especialidades));
      e.banda = bandaDe(e.puntaje, params.bandas);
      // Validación del total: diferencia de más de 1 punto entre el recálculo y la columna del total del archivo.
      e.aviso = e.puntaje === null ? 'Sin calificaciones' : e.diferencia !== null && Math.abs(e.diferencia) > 1 ? `El total del archivo (${e.puntajeArchivo}) no coincide con el recalculado (${e.puntaje})` : null;
      e.duplicada = h.fecha && e.puntaje !== null ? await existeIgual({ tipo: 'ES', terceroId: e.tercero?.id, fecha: h.fecha, puntaje: e.puntaje }) : false;
    }
  }
  const validas = hojas.filter((h) => !h.omitida).flatMap((h) => h.evaluaciones);
  return { hojas, resumen: { hojas: hojas.length, evaluaciones: validas.length, conAviso: validas.filter((e) => e.aviso).length, duplicadas: validas.filter((e) => e.duplicada).length, sinTercero: validas.filter((e) => !e.tercero).length } };
}

async function aplicarMensual({ hojas }, usuario, archivo) {
  let creadas = 0;
  let sinTercero = 0;
  await sequelize.transaction(async (transaction) => {
    for (const h of hojas) {
      if (!h.fecha) throw new ApiError(422, `La hoja "${h.hoja}" no tiene fecha: escríbela antes de importar`);
      for (const e of h.evaluaciones) {
        if (e.puntaje === null || e.puntaje === undefined) continue;
        if (!e.tercero?.id) {
          sinTercero += 1;
          continue;
        }
        // Las 6 calificaciones del informe se guardan sobre los criterios del formato ES (el criterio "Documentación del sistema de
        // calidad" no existe en el informe: queda como no aplica). El puntaje es el del informe (sus propios pesos).
        const respuestas = { c3: { valor: NA, aclaracion: 'No se califica en el informe mensual' } };
        imp.CRITERIOS_MENSUAL.forEach((c, i) => {
          respuestas[c.criterioEs] = { valor: e.calificaciones[i] === null ? NA : Math.round(e.calificaciones[i]), aclaracion: null };
        });
        await crearImportada(
          {
            tipo: 'ES',
            origen: 'IMPORT_EXCEL',
            origenDetalle: `${archivo ?? 'Excel'} · hoja ${h.hoja} · fila ${e.filaArchivo}`,
            terceroId: e.tercero.id,
            especialidadId: e.especialidad?.id,
            frenteId: h.frente?.id,
            frenteTexto: h.frenteTexto,
            etapa: h.etapa ?? h.frente?.etapa,
            estadoObra: e.estadoObra ?? 'ACTIVO',
            fecha: h.fecha,
            respuestas,
            puntaje: e.puntaje,
            puntajeArchivo: e.puntajeArchivo,
            justificacion: e.justificacion,
          },
          usuario,
          transaction
        );
        creadas += 1;
      }
    }
    await EvaluacionImportacion.create({ tipo: 'INFORME_MENSUAL', archivo, resumen: { creadas, sinTercero }, usuario_id: usuario.id }, { transaction });
  });
  return { creadas, sinTercero };
}

// ── PDF de una evaluación (formato del sistema anterior: solo trae el total) ──
async function previsualizarPdf(buffer, nombreArchivo) {
  const datos = imp.analizarTextoPdf(await textoPdf(buffer), nombreArchivo);
  const { frentes, especialidades, terceros } = await catalogos();
  const params = await parametros();
  const tercero = terceroPor({ nit: datos.nit, nombre: datos.contratista }, terceros);
  const faltantes = ['contratista', 'puntaje', 'fecha'].filter((k) => !datos[k]);
  if (!tercero) faltantes.push('tercero');
  return {
    archivo: nombreArchivo,
    ...datos,
    tercero: resumenTercero(tercero),
    especialidad: resumenEspecialidad(especialidadPorTexto(datos.especialidadTexto, especialidades)),
    frente: resumenFrente(frentePorTexto({ texto: datos.frenteTexto, etapa: datos.etapa }, frentes)),
    banda: bandaDe(datos.puntaje, params.bandas),
    faltantes,
    duplicada: datos.fecha && datos.puntaje !== null ? await existeIgual({ tipo: datos.tipo, terceroId: tercero?.id, fecha: datos.fecha, puntaje: datos.puntaje }) : false,
  };
}

async function aplicarPdf({ items }, usuario) {
  let creadas = 0;
  await sequelize.transaction(async (transaction) => {
    for (const it of items) {
      if (!it.tercero?.id) throw new ApiError(422, `${it.archivo}: elige el tercero evaluado`);
      if (!(it.puntaje >= 0 && it.puntaje <= 500)) throw new ApiError(422, `${it.archivo}: el puntaje debe estar entre 0 y 500`);
      if (!it.fecha) throw new ApiError(422, `${it.archivo}: falta la fecha`);
      await crearImportada(
        {
          tipo: it.tipo,
          origen: 'IMPORT_PDF',
          origenDetalle: it.archivo,
          terceroId: it.tercero.id,
          especialidadId: it.especialidad?.id,
          frenteId: it.frente?.id,
          frenteTexto: it.frenteTexto,
          etapa: it.etapa ?? it.frente?.etapa,
          estadoObra: it.tipo === 'EI' ? null : 'ACTIVO',
          fecha: it.fecha,
          puntaje: Math.round(Number(it.puntaje) * 10) / 10,
        },
        usuario,
        transaction
      );
      creadas += 1;
    }
    await EvaluacionImportacion.create({ tipo: 'PDF', archivo: items.map((i) => i.archivo).join(', ').slice(0, 255), resumen: { creadas }, usuario_id: usuario.id }, { transaction });
  });
  return { creadas };
}

// ── Base maestra histórica (Excel con las columnas del export): cada fila da hasta 3 evaluaciones (EI, ES, EF) ──
async function previsualizarHistorico(buffer) {
  const hoja = hojaPreferida(leerLibro(buffer), /base|evaluacion/i);
  const r = imp.analizarHistorico(hoja.filas);
  if (r.error) throw new ApiError(422, r.error);
  const { frentes, especialidades, terceros } = await catalogos();
  // La columna CONTRATO (o SOLICITUD, la del export de Contratación) se cruza con el consecutivo de la solicitud.
  const solicitudes = new Map((await Solicitud.findAll({ where: { estado: 'COMPLETADA' }, attributes: ['id', 'consecutivo'] })).map((s) => [normalizarTexto(s.consecutivo), s.id]));
  const items = r.filas.map((f) => {
    const tercero = terceroPor({ nit: f.nit, nombre: f.contratista }, terceros);
    return {
      ...f,
      tercero: resumenTercero(tercero),
      especialidad: resumenEspecialidad(especialidadPorTexto(f.especialidadTexto, especialidades)),
      frente: resumenFrente(frentePorTexto({ codigo: f.codigoObra, texto: f.frenteTexto, etapa: f.etapa }, frentes)),
      // Los archivos anteriores al 2026-12-07 traen el consecutivo con el prefijo `SOL-`, que ya no existe.
      solicitudId: f.contrato ? solicitudes.get(normalizarTexto(String(f.contrato).replace(/^\s*SOL-/i, ''))) ?? null : null,
      evaluaciones: [f.ei !== null ? 'EI' : null, f.es !== null ? 'ES' : null, f.ef !== null ? 'EF' : null].filter(Boolean),
      avisos: [
        !tercero ? 'Sin tercero en Contratación: no se importa' : null,
        f.ei !== null && !f.fechaEi ? 'Tiene puntaje E.I sin fecha: se usará la fecha de corte' : null,
        [f.ei, f.es, f.ef].some((p) => p !== null && (p < 0 || p > 500)) ? 'Hay un puntaje fuera de 0-500' : null,
      ].filter(Boolean),
    };
  });
  return { hoja: hoja.nombre, items, resumen: { filas: items.length, evaluaciones: items.reduce((s, i) => s + i.evaluaciones.length, 0), sinTercero: items.filter((i) => !i.tercero).length, sinFrente: items.filter((i) => !i.frente).length } };
}

// `fechaCorte`: la base maestra no trae fecha de las E.S y E.F (ni de una E.I sin fecha); se usa esta.
async function aplicarHistorico({ items, fechaCorte }, usuario, archivo) {
  if (!fechaCorte) throw new ApiError(422, 'Indica la fecha de corte para las evaluaciones sin fecha');
  let creadas = 0;
  let omitidas = 0;
  let sinTercero = 0;
  await sequelize.transaction(async (transaction) => {
    for (const it of items) {
      if (!it.tercero?.id) {
        sinTercero += 1;
        continue;
      }
      for (const tipo of ['EI', 'ES', 'EF']) {
        const puntaje = it[tipo.toLowerCase()];
        if (puntaje === null || puntaje === undefined || puntaje < 0 || puntaje > 500) continue;
        const fecha = tipo === 'EI' ? it.fechaEi ?? fechaCorte : fechaCorte;
        if (await existeIgual({ tipo, terceroId: it.tercero.id, fecha, puntaje: Math.round(puntaje * 10) / 10 })) {
          omitidas += 1;
          continue;
        }
        await crearImportada(
          {
            tipo,
            origen: 'IMPORT_HISTORICO',
            origenDetalle: `${archivo ?? 'Base maestra'} · fila ${it.filaArchivo}`,
            terceroId: it.tercero.id,
            solicitudId: tipo === 'EI' ? null : it.solicitudId,
            especialidadId: it.especialidad?.id,
            frenteId: it.frente?.id,
            frenteTexto: it.frenteTexto,
            etapa: it.etapa ?? it.frente?.etapa,
            codigoObra: it.frente?.codigo ?? null,
            estadoObra: it.estadoObra ?? 'ACTIVO',
            fecha,
            puntaje: Math.round(puntaje * 10) / 10,
            justificacion: it.justificacion?.[tipo] ?? null,
            observaciones: it.observaciones,
            evaluadorNombre: it.evaluador,
            evaluadorCedula: it.cedula,
          },
          usuario,
          transaction
        );
        creadas += 1;
      }
    }
    await EvaluacionImportacion.create({ tipo: 'HISTORICO', archivo, resumen: { creadas, omitidas, sinTercero }, usuario_id: usuario.id }, { transaction });
  });
  return { creadas, omitidas, sinTercero };
}

async function historial() {
  const filas = await EvaluacionImportacion.findAll({ include: [{ model: Usuario, as: 'usuario', attributes: ['id', 'nombre'] }], order: [['creado_en', 'DESC']], limit: 50 });
  return filas.map((i) => ({ id: i.id, tipo: i.tipo, archivo: i.archivo, resumen: i.resumen, usuario: i.usuario?.nombre ?? null, fecha: i.creado_en }));
}

module.exports = {
  previsualizar: { mensual: previsualizarMensual, pdf: previsualizarPdf, historico: previsualizarHistorico },
  aplicar: { mensual: aplicarMensual, pdf: aplicarPdf, historico: aplicarHistorico },
  historial,
};
