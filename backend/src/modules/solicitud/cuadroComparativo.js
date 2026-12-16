// Puerto nuevo (sin equivalente en la app Next.js original -- el "cuadro
// comparativo" ahí era un archivo adjunto, ver CLAUDE.md) -- mismo patrón
// que cronograma.js: POST/PUT hacen lo mismo, borran el CuadroComparativo
// existente de la solicitud y lo recrean completo dentro de una transacción
// (proveedores + items en cascada).
//
// El body manda cada proveedor con un `clientId` string generado en el
// frontend (nunca un id real todavía, ver CuadroComparativoBuilder.jsx) --
// acá se crean los proveedores primero, se arma un mapa clientId -> id real
// con los ids que Postgres acaba de asignar, y recién con ESE mapa se
// remapea el `precios` de cada ítem (que el frontend arma keyed por
// clientId) antes de insertarlo. Los totales (valorTotal por ítem, subtotal/
// AIU/IVA/costo total por proveedor) NUNCA se calculan ni se guardan acá --
// se calculan en el frontend en cada render, mismo criterio que
// valorEnLetras en solicitud.service.js.
const asyncHandler = require('../../utils/asyncHandler');
const { ok, created } = require('../../utils/ApiResponse');
const ApiError = require('../../utils/ApiError');
const sequelize = require('../../config/db');
const Solicitud = require('./solicitud.model');
const CuadroComparativo = require('./cuadroComparativo.model');
const CuadroComparativoProveedor = require('./cuadroComparativoProveedor.model');
const CuadroComparativoItem = require('./cuadroComparativoItem.model');
const Tercero = require('../tercero/tercero.model');
const { getRolesPorCodigo } = require('../../utils/permisos');
const { accionQueMeToca, puedeEditarSolicitud } = require('./solicitud.autorizacion');

const MAX_ANOTACION = 2000;
// Tamaño máximo de las columnas de texto corto de cada ítem (cuadroComparativoItem.model.js). Actividad y alcance son TEXT.
const MAX_CAMPO_ITEM = { codigoItem: ['Código ítem', 100], codigoInsumo: ['Código insumo', 100], unidad: ['Unidad', 60] };

const upsertCuadroComparativo = asyncHandler(async (req, res) => {
  const numId = Number(req.params.id);
  if (!Number.isInteger(numId)) throw new ApiError(400, 'ID inválido');

  const solicitud = await Solicitud.findByPk(numId);
  if (!solicitud) throw new ApiError(404, 'Solicitud no encontrada');

  // Mismo criterio de permiso que cronograma.js -- quien arma la solicitud
  // (el solicitante) o Contratos/Admin pueden fijar/reemplazar el cuadro.
  const userId = req.usuario.id;
  const userRoles = req.usuario.roles ?? [];
  // Resuelto por código, no por el string 'CONTRATOS' a secas (2026-09-18) --
  // ver utils/permisos.js#getRolesPorCodigo.
  const nombreContratos = (await getRolesPorCodigo()).CONTRATOS;
  // 2026-12-07: también quien puede EDITAR la solicitud en este momento (puedeEditarSolicitud: hoy, el Residente
  // Administrativo en su paso de revisión) -- podía abrir "Editar solicitud" pero al guardar esta parte recibía el 403.
  if (solicitud.solicitante_id !== Number(userId) && !userRoles.includes(nombreContratos) && !(await puedeEditarSolicitud(solicitud, req.usuario))) {
    throw new ApiError(403, 'No tienes permiso para modificar el cuadro comparativo de esta solicitud');
  }

  const proveedoresBody = Array.isArray(req.body.proveedores) ? req.body.proveedores : [];
  const itemsBody = Array.isArray(req.body.items) ? req.body.items : [];

  // Un texto más largo que su columna hacía fallar el guardado con un 500 genérico (2026-12-14): se avisa qué ítem y campo.
  itemsBody.forEach((it, i) => {
    for (const [campo, [nombre, max]] of Object.entries(MAX_CAMPO_ITEM)) {
      const largo = String(it?.[campo] ?? '').length;
      if (largo > max) throw new ApiError(400, `Ítem ${i + 1} del cuadro comparativo: "${nombre}" tiene ${largo} caracteres y el máximo es ${max}.`);
    }
  });

  const cuadroId = await sequelize.transaction(async (transaction) => {
    const existente = await CuadroComparativo.findOne({ where: { solicitud_id: numId }, transaction });
    // Anotaciones de los pasos (2026-12-01): el borra-y-recrea las perdería. Se leen de la BASE (nunca del body, así
    // quien guarda el cuadro no puede alterarlas) y se copian al ítem nuevo que llega con el mismo `id` que tenía. Si el
    // `id` ya no existe (el formulario reintentó un guardado sin recargar y manda ids viejos), se empareja por
    // código ítem + código insumo + actividad.
    const anotacionPorItemId = new Map();
    const anotacionPorContenido = new Map();
    const claveContenido = (codigoItem, codigoInsumo, actividad) => `${codigoItem ?? ''}|${codigoInsumo ?? ''}|${String(actividad ?? '').trim()}`;
    if (existente) {
      const anteriores = await CuadroComparativoItem.findAll({ where: { cuadro_id: existente.id }, attributes: ['id', 'codigo_item', 'codigo_insumo', 'actividad', 'anotacion', 'anotacion_por', 'anotacion_fecha'], transaction });
      for (const a of anteriores) {
        if (!a.anotacion) continue;
        anotacionPorItemId.set(a.id, a);
        const clave = claveContenido(a.codigo_item, a.codigo_insumo, a.actividad);
        if (!anotacionPorContenido.has(clave)) anotacionPorContenido.set(clave, a);
      }
      await existente.destroy({ transaction }); // cascade borra proveedores/items
    }
    const anotacionDe = (it) => anotacionPorItemId.get(Number(it.id)) ?? anotacionPorContenido.get(claveContenido(it.codigoItem || null, it.codigoInsumo || null, it.actividad));

    const creado = await CuadroComparativo.create({ solicitud_id: numId }, { transaction });

    // clientId -> id real, para remapear `precios` de cada ítem más abajo --
    // se crea uno por uno (no bulkCreate) porque necesitamos el id real de
    // CADA fila apenas se crea, no solo al final.
    const idPorClientId = {};
    // Un proveedor sin nombre toma el del contratista de la solicitud (2026-12-16): antes se descartaba y con él todos los
    // precios del cuadro, sin ningún error (pasó al editar una orden cuyo contratista no tenía la debida diligencia
    // aprobada y por eso no aparecía en el formulario).
    const nombreContratista = solicitud.tercero_id ? (await Tercero.findByPk(solicitud.tercero_id, { attributes: ['razon_social'], transaction }))?.razon_social : null;
    for (const [i, p] of proveedoresBody.entries()) {
      const nombreProveedor = String(p.nombre ?? '').trim() || String(nombreContratista ?? '').trim();
      if (!nombreProveedor) continue;
      const proveedorCreado = await CuadroComparativoProveedor.create(
        {
          cuadro_id: creado.id,
          nombre: nombreProveedor,
          seleccionado: Boolean(p.seleccionado),
          administracion_pct: Number(p.administracionPct) || 0,
          imprevisto_pct: Number(p.imprevistoPct) || 0,
          utilidad_pct: Number(p.utilidadPct) || 0,
          iva_utilidad_pct: Number(p.ivaUtilidadPct) || 0,
          orden: i,
        },
        { transaction }
      );
      if (p.clientId) idPorClientId[p.clientId] = proveedorCreado.id;
    }

    const itemsValidos = itemsBody.filter((it) => it.actividad && it.actividad.trim());
    if (itemsValidos.length > 0) {
      await CuadroComparativoItem.bulkCreate(
        itemsValidos.map((it, i) => ({
          cuadro_id: creado.id,
          codigo_item: it.codigoItem || null,
          codigo_insumo: it.codigoInsumo || null,
          actividad: it.actividad.trim(),
          alcance: it.alcance || null,
          unidad: it.unidad || null,
          cantidad: Number(it.cantidad) || 0,
          // "La cantidad deben ser independiente" -- cantidad_real
          // ("Cantidades reales") es un campo aparte de cantidad
          // ("Pendiente por consumir"), nunca derivado de ella. Ver el
          // comentario grande en cuadroComparativoItem.model.js.
          cantidad_real: Number(it.cantidadReal) || 0,
          // "VR. Unit" de Pendiente por consumir -- el único precio nuevo
          // que se guarda; "V. Total"/"V. Total según PPTO" se calculan en
          // el frontend a partir de este valor (ver cuadroComparativoItem.model.js).
          valor_unitario_pendiente: Number(it.valorUnitarioPendiente) || 0,
          observaciones: it.observaciones || null,
          anotacion: anotacionDe(it)?.anotacion ?? null,
          anotacion_por: anotacionDe(it)?.anotacion_por ?? null,
          anotacion_fecha: anotacionDe(it)?.anotacion_fecha ?? null,
          precios: Object.fromEntries(
            Object.entries(it.precios ?? {})
              .map(([clientId, valor]) => [idPorClientId[clientId], valor])
              .filter(([idReal]) => idReal != null)
          ),
          orden: i,
        })),
        { transaction }
      );
    }

    return creado.id;
  });

  const cuadro = await CuadroComparativo.findByPk(cuadroId, {
    include: [
      { model: CuadroComparativoProveedor, as: 'proveedores', separate: true, order: [['orden', 'ASC']] },
      { model: CuadroComparativoItem, as: 'items', separate: true, order: [['orden', 'ASC']] },
    ],
  });

  created(res, cuadro);
});

// PUT /solicitudes/:id/cuadro-comparativo/items/:itemId/anotacion { anotacion } -- 2026-12-01: quien tiene el paso
// actual (accionQueMeToca, la misma regla de "Requiere tu atención") o un admin deja su anotación en un ítem, aparte de
// las observaciones del solicitante. Texto vacío = borra la anotación. Se guarda quién y cuándo (la última prevalece).
const anotarItem = asyncHandler(async (req, res) => {
  const numId = Number(req.params.id);
  const itemId = Number(req.params.itemId);
  if (!Number.isInteger(numId) || !Number.isInteger(itemId)) throw new ApiError(400, 'ID inválido');

  const solicitud = await Solicitud.findByPk(numId);
  if (!solicitud) throw new ApiError(404, 'Solicitud no encontrada');
  if (!req.usuario.esAdmin && !(await accionQueMeToca(solicitud, req.usuario))) {
    throw new ApiError(403, 'Solo quien tiene el paso actual de la solicitud puede anotar el cuadro comparativo');
  }

  const cuadro = await CuadroComparativo.findOne({ where: { solicitud_id: numId }, attributes: ['id'] });
  const item = cuadro ? await CuadroComparativoItem.findOne({ where: { id: itemId, cuadro_id: cuadro.id } }) : null;
  if (!item) throw new ApiError(404, 'Ítem del cuadro comparativo no encontrado');

  const texto = typeof req.body?.anotacion === 'string' ? req.body.anotacion.trim() : '';
  if (texto.length > MAX_ANOTACION) throw new ApiError(400, `La anotación no puede superar ${MAX_ANOTACION} caracteres`);
  await item.update(texto ? { anotacion: texto, anotacion_por: req.usuario.nombre ?? null, anotacion_fecha: new Date() } : { anotacion: null, anotacion_por: null, anotacion_fecha: null });

  ok(res, { id: item.id, anotacion: item.anotacion, anotacionPor: item.anotacion_por, anotacionFecha: item.anotacion_fecha });
});

module.exports = { upsertCuadroComparativo, anotarItem };
