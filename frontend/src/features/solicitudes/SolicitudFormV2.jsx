// Puerto simplificado de solicitudForm.tsx (1181 líneas en el original) --
// misma validación y flujo de negocio (frentes asignados, contratista
// filtrado por debida diligencia, asunto auto-generado, valor en letras,
// cronograma con mínimo de días hábiles, subida real de los 3 documentos vía
// POST /upload -- Fase 8), sin el editor de tercero embebido (ya vive en
// TerceroDetallePage, Fase 3).
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, ChevronDown, Pencil } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext.jsx';
import { numeroALetras, categoriaSlug, tipoContratoLabel, formatCurrency, LIMITE_ORDEN_SERVICIO_DIRECTA } from '../../utils/solicitudes.js';
import { listFrentes } from '../../api/frentes.js';
import { listTerceros, updateTercero } from '../../api/terceros.js';
import { createSolicitud, updateSolicitud, cambiarEstado, guardarCronograma, guardarCuadroComparativo, guardarMemoria, completarHistorico, importarHistorico } from '../../api/solicitudes.js';
import { getMinStartDate } from '../../utils/holidays.js';
import { CronogramaBuilder } from './CronogramaBuilder.jsx';
import { AvisoEvaluacionTercero } from '../evaluaciones/DesempenoEvaluaciones.jsx';
import { normalizarCuadroComparativo, calcularTotalesProveedor } from './CuadroComparativoBuilder.jsx';
import { CuadroComparativoGrid } from './CuadroComparativoGrid.jsx';
import { faltantesCuadro, filaEmpezada } from '../../utils/cuadroComparativo.js';
import { MemoriaTablaEditor } from './MemoriaTablaEditor.jsx';
import { OtrosisHistoricosBuilder, validarOtrosisHistoricos } from './OtrosisHistoricosBuilder.jsx';
import { BackLink } from '../../components/ui/BackLink.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Field, Select, TextInput, Textarea } from '../../components/ui/Field.jsx';
import { FileField } from '../../components/ui/FileField.jsx';
import { Combobox } from '../../components/ui/Combobox.jsx';
import styles from './Solicitudes.module.css';
import f from './Formulario.module.css';
import v from './FormularioV2.module.css';
import { useReflejarVista } from '../../hooks/useVistaEnUrl';

// Fieles a como se veía "Formato de Solicitud" en la app original -- ver
// CLAUDE.md 2026-09-09 ("Formato de Solicitud restaurado"). Solo son texto
// de ejemplo (placeholder), no defaults reales.
const PLACEHOLDER_ALCANCE = 'Ej: Suministro e instalación de equipos de climatización en las torres A y B del proyecto...';

// "Datos del contratista" en Formato de Solicitud -- mismos 6 campos de
// contacto que ya muestra SolicitudDetallePage.jsx (vienen del Tercero
// seleccionado, camelCase). `null` se muestra como "Sin información" en vez
// de dejar el valor en blanco, igual que el original.
const CAMPOS_CONTRATISTA = [
  ['Razón social', 'razonSocial'],
  ['NIT', 'nit'],
  ['Representante legal', 'representanteLegal'],
  ['Cédula representante', 'cedulaRepresentante'],
  ['Correo de firma', 'correoFirma'],
  ['Dirección representante', 'direccionRepresentante'],
  ['Teléfono representante', 'telefonoRepresentante'],
];

// Campos del contratista que se editan acá mismo -- son de "contacto" en el backend (tercero.schema.js): los puede
// editar cualquier usuario autenticado, sin el permiso 'editar_terceros'.
const CAMPOS_EDITABLES_CONTRATISTA = ['nit', 'representanteLegal', 'cedulaRepresentante', 'correoFirma', 'direccionRepresentante', 'telefonoRepresentante'];

// Ejemplos para los campos del contratista cuando se editan (rediseno 2026-12-02: ningun campo vacio sin pista).
const PLACEHOLDER_CONTRATISTA = {
  nit: 'Ej: 900123456-7',
  representanteLegal: 'Nombre completo',
  cedulaRepresentante: 'Ej: 1047123456',
  correoFirma: 'correo@empresa.com',
  direccionRepresentante: 'Ej: Cra 3 # 8-120, Cartagena',
  telefonoRepresentante: 'Ej: 300 123 4567',
};

const CONTRATANTE_NOMBRE = 'PROMOTORA BARLOVENTO DEL MAR S.A.S';
const CONTRATANTE_NIT = '901307871';

const CRONOGRAMA_VACIO = { tieneFases: false, fechaInicio: '', fechaFin: '', fases: [], actividades: [{ descripcion: '', fechaInicio: '', fechaFin: '' }] };

function diasHastaVencer(fecha) {
  if (!fecha) return null;
  return Math.ceil((new Date(fecha).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

function terceroSeleccionable(t) {
  // Mismo filtro que el original: aprobado en debida diligencia, marcado
  // como confidencial, y sin SAGRILAFT vencido -- ver la nota sobre este
  // filtro en SOLICITUDES/CLAUDE.md (confidencialidad como requisito llamó la
  // atención en la revisión, se porta tal cual).
  if (!t.aprobadoDebidaDiligencia || !t.confidencialidad) return false;
  const dias = diasHastaVencer(t.fechaVencimientoSagrilaft);
  if (dias !== null && dias <= 0) return false;
  return true;
}

// `historico` (pedido explícito del usuario, 2026-09-25) -- reusa este mismo
// formulario, campo por campo, para "Importar registro histórico" cuando el
// tipo es CONTRATO/ORDEN_SERVICIO (los únicos con formulario "normal" real
// en la app) en vez del puñado de campos sueltos que tenía
// ImportarHistoricoPage.jsx -- el resto (detección Directa/Indirecta, tipos
// de contrato disponibles, Cronograma solo en Indirecta, Memoria solo en
// Directa, Cuadro Comparativo con proveedor único en Directa, etc.) ya lo
// resuelve `categoriaEfectiva`/`tratarComoContrato` sin ningún cambio extra.
//
// 2026-09-25, seguimiento: "que también se pueda guardar borrador... y que
// se pueda volver a la edición" -- un histórico ya NO fuerza validación
// estricta ni un único botón "Importar": se comporta exactamente como una
// solicitud normal (Guardar borrador con validación laxa / Importar con
// validación estricta), la única diferencia real es el paso final. Crear/
// editar usa los mismos `createSolicitud`/`updateSolicitud` de siempre (el
// create manda `importadoHistorico: true` para que nazca marcado desde
// BORRADOR, ver solicitud.service.js#crearNormal) -- así un borrador
// histórico se guarda, se lista, y se edita exactamente igual que cualquier
// otro borrador (`EditarSolicitudPage.jsx` no necesita saber que es
// histórico). El único paso NUEVO es `completarHistorico()` en vez de
// `cambiarEstado(id, 'ENVIAR')` al finalizar -- salta directo a COMPLETADA
// sin pasar por la máquina de aprobaciones (nunca hay quién apruebe algo
// que ya ocurrió).
//
// `esHistorico` combina el prop explícito (entrando a crear uno nuevo,
// prop `historico` en la ruta) con el flag ya persistido en el registro
// (`initialData.importadoHistorico`, al volver a editar un borrador
// histórico ya guardado -- EditarSolicitudPage.jsx nunca pasa `historico`
// a mano, lo detecta solo desde acá).
export function SolicitudFormV2({ tipoSolicitud, categoria, isEdit = false, initialData, historico = false }) {
  const { usuario } = useAuth();
  const navigate = useNavigate();
  const esHistorico = historico || initialData?.importadoHistorico === true;
  // Al editar, la categoría real es la del registro ya creado (no editable) --
  // el prop `categoria` solo aplica al crear, viene de la ruta
  // /solicitudes-directas|indirectas/nueva/... por la que se entró.
  const categoriaEfectiva = isEdit ? initialData.categoria : categoria;

  // 2026-09-09 "en directos, Orden de Servicio debe tener el mismo formato
  // que Contrato... de momento debe ser exactamente igual" -- pedido
  // explícito del usuario, confirmado el alcance con él: mismas secciones/
  // textos/validaciones que Contrato (incluida la sección "Tipo de
  // contrato"), EXCEPTO el plazo mínimo del cronograma (2 días hábiles para
  // Orden de Servicio, 13 para Contrato -- ver `minDays` más abajo, es una
  // regla de negocio, no un tema de formato). Solo aplica a DIRECTA -- en
  // INDIRECTA, Orden de Servicio sigue exactamente como estaba (sin esta
  // sección, tipoContrato fijo a OTROS_SERVICIOS sin pedir selección).
  const tratarComoContrato = tipoSolicitud === 'CONTRATO' || categoriaEfectiva === 'DIRECTA';

  // Los otrosís históricos solo aplican a CONTRATO -- las Órdenes de
  // Servicio no admiten otrosí en absoluto (solicitud.importarHistorico.js
  // rechaza un padre ORDEN_SERVICIO), así que en Directa (que ya no crea/
  // importa CONTRATO, solo Orden de Servicio) esta sección nunca aparece.
  const permiteOtrosisHistoricos = esHistorico && tipoSolicitud === 'CONTRATO';

  const [frentes, setFrentes] = useState([]);
  const [terceros, setTerceros] = useState([]);
  const [editandoTercero, setEditandoTercero] = useState(false);
  const [terceroForm, setTerceroForm] = useState({});
  const [guardandoTercero, setGuardandoTercero] = useState(false);
  const [errorTercero, setErrorTercero] = useState(null);

  const [form, setForm] = useState({
    frentesIds: initialData?.frentesIds ?? [],
    terceroId: initialData?.terceroId ?? '',
    // "No siga siendo OBRA, en directos que sea Todo Costo y en indirectos
    // Otros Servicios" -- pedido explícito del usuario: el valor guardado
    // (no solo la etiqueta) ahora es distinto por categoría, ver
    // tiposContratoDisponibles más abajo. Para Orden de Servicio en
    // INDIRECTA (sin radio, un solo valor posible) se fuerza directo -- en
    // DIRECTA, `tratarComoContrato` ya es true, así que Orden de Servicio
    // pasa por el mismo radio que Contrato y arranca vacío igual que él.
    tipoContrato: tratarComoContrato ? initialData?.tipoContrato ?? '' : 'OTROS_SERVICIOS',
    descripcionActividad: initialData?.descripcionActividad ?? '',
    plazoEjecucion: initialData?.plazoEjecucion ?? '',
    formaPago: initialData?.formaPago ?? '',
    valorFinal: initialData?.valorFinal ?? '',
    asunto: initialData?.asunto ?? '',
    alcance: initialData?.alcance ?? '',
    terminosReferencia: initialData?.terminosReferencia ?? '',
    condicionesEspeciales: initialData?.condicionesEspeciales ?? '',
    archivoCotizacion: initialData?.archivoCotizacion ?? '',
    archivoPreBEP: initialData?.archivoPreBEP ?? '',
  });
  const [cronograma, setCronograma] = useState(() =>
    initialData?.cronograma
      ? { tieneFases: initialData.cronograma.tieneFases, fechaInicio: initialData.cronograma.fechaInicio, fechaFin: initialData.cronograma.fechaFin, fases: initialData.cronograma.fases, actividades: initialData.cronograma.actividades.length > 0 ? initialData.cronograma.actividades : CRONOGRAMA_VACIO.actividades }
      : CRONOGRAMA_VACIO
  );
  const [cronogramaError, setCronogramaError] = useState('');
  const [cuadroComparativo, setCuadroComparativo] = useState(() => normalizarCuadroComparativo(initialData?.cuadroComparativo));
  // Memoria: solo para Solicitudes Directas por ahora (pedido explícito del
  // usuario), ver la sección "Memoria" más abajo, gateada por
  // categoriaEfectiva.
  // La Memoria es una tabla pegada desde Excel, guardada como HTML. Una
  // memoria vieja (columnas/filas, sin HTML) no se edita: se muestra en el
  // detalle y se reemplaza si se pega una tabla nueva.
  const [memoriaHtml, setMemoriaHtml] = useState(initialData?.memoria?.contenidoHtml ?? '');
  const memoriaHtmlInicial = initialData?.memoria?.contenidoHtml ?? '';
  const imagenesIniciales = initialData?.memoria?.imagenes ?? [];
  const [memoriaImagenes, setMemoriaImagenes] = useState(imagenesIniciales);
  const memoriaFormatoAnterior = !memoriaHtmlInicial && imagenesIniciales.length === 0 && (initialData?.memoria?.filas?.length ?? 0) > 0;
  // Otrosís históricos a importar junto con el contrato (2026-09-28, pedido
  // explícito) -- solo CONTRATO (nunca Orden de Servicio, que no admite
  // otrosí, ver el gate más abajo). No hay forma de persistir esto como
  // borrador (un otrosí histórico exige un padre ya COMPLETADA, y mientras
  // el contrato sigue en BORRADOR no existe todavía) -- por eso arranca
  // vacío incluso al reabrir un borrador ya guardado (`isEdit`), y solo se
  // envían al backend en el paso "Importar" (ver guardar() más abajo).
  const [otrosisHistoricos, setOtrosisHistoricos] = useState([]);
  const [otrosisHistoricosError, setOtrosisHistoricosError] = useState('');
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(null);
  // Id de la solicitud que este formulario ya creó (2026-12-14). Si "Guardar"/"Enviar" crea la solicitud y luego
  // falla un paso posterior (cuadro, memoria, envío), el reintento la ACTUALIZA en vez de crear otra: antes cada
  // reintento dejaba un borrador duplicado.
  const [idCreado, setIdCreado] = useState(null);
  const [busquedaFrente, setBusquedaFrente] = useState('');
  const [datosAbiertos, setDatosAbiertos] = useState(false);
  const [pasoKey, setPasoKey] = useState('quien');
  // El paso se refleja en la direccion (?paso=) para que el panel de Uso del portal sepa en cual se trabaja; no se lee al
  // entrar: el formulario siempre arranca en el primero.
  useReflejarVista(pasoKey, 'quien', 'paso');
  const [visitados, setVisitados] = useState(() => new Set(['quien']));

  useEffect(() => {
    listFrentes().then((res) => {
      const rol0 = usuario.roles[0];
      // Resuelto por código, no por los strings a secas (2026-09-18) -- si
      // un admin renombra CONTRATOS/CONTROLES/DIRECTOR_CONTROLES, esto no
      // debe dejar de reconocerlos. Ver utils/permisos.js (backend)#getRolesPorCodigo,
      // expuesto acá en `usuario.rolesPorCodigo` (GET /usuarios/me).
      const rp = usuario.rolesPorCodigo ?? {};
      const verTodos = usuario.esAdmin || usuario.roles.includes(rp.CONTRATOS) || usuario.roles.includes(rp.CONTROLES) || usuario.roles.includes(rp.DIRECTOR_CONTROLES);
      if (verTodos) {
        setFrentes(res.data);
      } else {
        const asignados = res.data.filter((f) => f.usuarioIdsPorCategoria?.[categoriaEfectiva]?.includes(usuario.id));
        setFrentes(asignados.length > 0 ? asignados : res.data);
      }
      void rol0;
    });
    listTerceros(true).then((res) => {
      // Al editar, el contratista de la solicitud entra a la lista aunque ya no tenga la debida diligencia aprobada
      // (2026-12-16): si no aparecía, el cuadro comparativo se quedaba sin nombre de proveedor y, al guardar, perdía el
      // proveedor y todos sus precios.
      const actual = initialData?.tercero;
      setTerceros(actual && !res.data.some((t) => t.id === actual.id) ? [...res.data, actual] : res.data);
    });
  }, [usuario]);

  useEffect(() => {
    setVisitados((prev) => (prev.has(pasoKey) ? prev : new Set(prev).add(pasoKey)));
  }, [pasoKey]);

  useEffect(() => {
    setEditandoTercero(false);
    setDatosAbiertos(false);
    setErrorTercero(null);
  }, [form.terceroId]);

  function empezarEdicionTercero() {
    setTerceroForm(Object.fromEntries(CAMPOS_EDITABLES_CONTRATISTA.map((c) => [c, terceroSeleccionado[c] ?? ''])));
    setErrorTercero(null);
    setEditandoTercero(true);
  }

  async function guardarTercero() {
    setGuardandoTercero(true);
    setErrorTercero(null);
    try {
      await updateTercero(terceroSeleccionado.id, Object.fromEntries(CAMPOS_EDITABLES_CONTRATISTA.map((c) => [c, terceroForm[c]?.trim() || null])));
      const res = await listTerceros(true);
      setTerceros(res.data);
      setEditandoTercero(false);
    } catch (err) {
      setErrorTercero(err.message);
    } finally {
      setGuardandoTercero(false);
    }
  }

  const terceroSeleccionado = useMemo(() => terceros.find((t) => t.id === form.terceroId) ?? null, [terceros, form.terceroId]);

  // Datos del contratista que aparecen "Sin información": para enviar tienen que estar todos (no aplica a un histórico).
  // TEMPORAL (pruebas, 2026-11-10): igual que SolicitudForm, VALIDAR_DATOS_CONTRATISTA = false desactiva esta exigencia (el
  // backend tiene su espejo en solicitud.estado.js). Volver a true para reactivarla.
  const VALIDAR_DATOS_CONTRATISTA = false;
  const faltantesContratista = VALIDAR_DATOS_CONTRATISTA && terceroSeleccionado && !esHistorico
    ? CAMPOS_CONTRATISTA.filter(([, campo]) => !String(terceroSeleccionado[campo] ?? '').trim()).map(([label]) => label)
    : [];
  // El filtrado por texto ahora vive DENTRO de <Combobox> (su propio query
  // interno) -- acá solo se restringe a los elegibles (debida diligencia +
  // confidencialidad, ver terceroSeleccionable arriba), un solo control en
  // vez de un buscador de texto suelto + un <select> gigante aparte.
  const terceroOpciones = useMemo(() => {
    return terceros.filter(terceroSeleccionable).map((t) => ({
      value: t.id,
      label: t.especialidades?.length ? `${t.razonSocial} — ${t.especialidades.map((e) => e.nombre).join(', ')}` : t.razonSocial,
    }));
  }, [terceros]);

  // "Valor final (IVA incluido)" es AUTOMÁTICO -- pedido explícito del
  // usuario (2026-09-21): sale del Costo Total del proveedor seleccionado
  // en el Cuadro Comparativo (misma fórmula que su tarjeta "Costo total" --
  // `calcularTotalesProveedor`, única fuente de verdad). Ya no tiene campo
  // propio en el FORMULARIO ("consume espacio" -- se quitó de acá, el
  // detalle de la solicitud lo sigue mostrando igual que siempre); esto
  // solo calcula `form.valorFinal`/`valorEnLetras` para que buildPayload()
  // los mande al guardar. Se redondea al peso porque el resto del backend
  // guarda `valor_final` como un entero, no un decimal.
  // Fuente única para los totales del proveedor seleccionado -- antes
  // `costoTotalCuadro` repetía a mano la misma búsqueda de "proveedor
  // seleccionado" que ya hace calcularTotalesProveedor(); ahora el "sin IVA"
  // (2026-10-20, ver más abajo) la reusa tal cual, sin duplicar el criterio.
  const totalesCuadroSeleccionado = useMemo(() => {
    const proveedor = cuadroComparativo.proveedores.find((p) => p.seleccionado) ?? cuadroComparativo.proveedores[0];
    if (!proveedor || cuadroComparativo.items.length === 0) return null;
    return calcularTotalesProveedor(cuadroComparativo.items, proveedor);
  }, [cuadroComparativo]);

  const costoTotalCuadro = totalesCuadroSeleccionado?.costoTotal ?? 0;

  useEffect(() => {
    setForm((prev) => ({ ...prev, valorFinal: costoTotalCuadro > 0 ? String(Math.round(costoTotalCuadro)) : '' }));
  }, [costoTotalCuadro]);

  const valorEnLetras = form.valorFinal > 0 ? numeroALetras(Number(form.valorFinal)) : '';

  // "Orden de Servicio en Directa solo para valores < $50.000.000" (pedido
  // explícito del usuario, 2026-10-20) -- por encima del tope, el negocio
  // exige un proceso de licitación en vez de una Orden de Servicio simple.
  // Acotado a DIRECTA+ORDEN_SERVICIO, confirmado con el usuario -- Indirecta
  // no tiene este tope. Se compara contra `costoTotalCuadro` (CON IVA sobre
  // utilidad, el mismo que ya alimenta form.valorFinal), no contra el
  // subtotal sin IVA. El backend (solicitud.estado.js) repite esta misma
  // regla al ENVIAR -- esto acá es para bloquear el botón y avisar antes de
  // intentarlo, no la única puerta.
  const aplicaTopeOrdenServicio = tipoSolicitud === 'ORDEN_SERVICIO' && categoriaEfectiva === 'DIRECTA';
  const superaTopeOrdenServicio = aplicaTopeOrdenServicio && costoTotalCuadro >= LIMITE_ORDEN_SERVICIO_DIRECTA;
  const mensajeTopeOrdenServicio = superaTopeOrdenServicio
    ? `Esta Orden de Servicio (${formatCurrency(Math.round(costoTotalCuadro))}) supera el tope de ${formatCurrency(LIMITE_ORDEN_SERVICIO_DIRECTA)} permitido para este tipo de solicitud. Un valor igual o superior amerita un proceso de licitación -- no se puede enviar como Orden de Servicio.`
    : '';

  // Compartido entre el auto-generado del asunto, buildPayload() (para
  // resolver proyectoId), y la sección "Formato de Solicitud" (Área/frente +
  // Proyecto) -- una sola fuente en vez de repetir el mismo `.filter()` en
  // tres lugares.
  const frentesSeleccionados = useMemo(() => frentes.filter((f) => form.frentesIds.includes(f.id)), [frentes, form.frentesIds]);

  // "En los contratos directos no existen los contratos de tipo Diseño" --
  // Diseño solo aplica a Indirecta. "Todo Costo"/"Otros Servicios" ya no son
  // la misma etiqueta sobre un mismo valor 'OBRA' -- son valores DISTINTOS
  // por categoría (pedido explícito: "eso de OBRA no es necesario").
  const tiposContratoDisponibles = categoriaEfectiva === 'DIRECTA' ? ['TODO_COSTO', 'SUMINISTRO_MATERIALES', 'MANO_OBRA', 'SERVICIOS', 'TRANSPORTE', 'ALQUILER'] : ['OTROS_SERVICIOS', 'DISENO'];

  // El asunto siempre se autogenera (ya no hay campo para editarlo): se recalcula al cambiar frente, contratista u objeto.
  useEffect(() => {
    const nombresFrentes = frentesSeleccionados.map((f) => f.nombre).join(', ');
    const nombreTercero = terceroSeleccionado?.razonSocial ?? '';
    const desc = form.descripcionActividad.length > 80 ? `${form.descripcionActividad.slice(0, 80)}...` : form.descripcionActividad;
    if (nombresFrentes || nombreTercero || desc) {
      const prefijo = tipoSolicitud === 'ORDEN_SERVICIO' ? 'ORDEN DE SERVICIO' : 'CONTRATO';
      setForm((prev) => ({ ...prev, asunto: `[${prefijo}] – ${nombresFrentes || 'Frente(s)'} – ${nombreTercero || 'Contratista'} – ${desc}` }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.frentesIds, form.descripcionActividad, terceroSeleccionado, frentes]);

  function toggleFrente(id) {
    setForm((prev) => ({ ...prev, frentesIds: prev.frentesIds.includes(id) ? prev.frentesIds.filter((x) => x !== id) : [...prev.frentesIds, id] }));
  }

  function validarCronograma() {
    const todas = cronograma.tieneFases ? cronograma.fases.flatMap((f) => f.actividades) : cronograma.actividades;
    if (!todas.some((a) => a.descripcion.trim().length > 0)) {
      setCronogramaError('Debes registrar al menos una actividad en el cronograma.');
      return false;
    }
    if (!todas.every((a) => a.descripcion.trim().length > 0)) {
      setCronogramaError('Todas las actividades del cronograma deben tener una descripción.');
      return false;
    }
    setCronogramaError('');
    return true;
  }

  async function guardarCronogramaSiAplica(solicitudId) {
    if (!cronograma.fechaInicio || !cronograma.fechaFin) return true;
    try {
      await guardarCronograma(solicitudId, cronograma);
      return true;
    } catch (err) {
      setError(err.message ?? 'Error al guardar el cronograma');
      return false;
    }
  }

  async function guardarCuadroComparativoSiAplica(solicitudId) {
    if (cuadroComparativo.proveedores.length === 0 && cuadroComparativo.items.length === 0) return true;
    try {
      await guardarCuadroComparativo(solicitudId, cuadroComparativo);
      return true;
    } catch (err) {
      setError(err.message ?? 'Error al guardar el cuadro comparativo');
      return false;
    }
  }

  async function guardarMemoriaSiAplica(solicitudId) {
    if (categoriaEfectiva !== 'DIRECTA') return true;
    // Sin cambios no se llama: una memoria vieja sin tabla nueva se conserva, y una solicitud sin memoria no crea nada.
    const sinCambios = memoriaHtml === memoriaHtmlInicial && JSON.stringify(memoriaImagenes) === JSON.stringify(imagenesIniciales);
    const sinMemoria = !memoriaHtml && memoriaImagenes.length === 0 && !memoriaHtmlInicial && imagenesIniciales.length === 0;
    if (sinCambios || sinMemoria) return true;
    try {
      await guardarMemoria(solicitudId, { contenidoHtml: memoriaHtml, imagenes: memoriaImagenes });
      return true;
    } catch (err) {
      setError(err.message ?? 'Error al guardar la memoria');
      return false;
    }
  }

  function validar({ paraEnviar }) {
    const nuevos = {};
    // "Guardar borrador"/"Guardar cambios" (paraEnviar=false) solo exige lo
    // mismo que exige el backend para crear/actualizar un BORRADOR --
    // frentesIds (hace falta para resolver proyectoId, ver buildPayload).
    // Bug real encontrado (2026-09-19): antes esta función exigía CASI
    // TODOS los campos sin importar `paraEnviar`, así que un borrador
    // incompleto (el caso de uso real de un borrador) nunca lograba
    // guardarse -- se comportaba igual que "Guardar y enviar". El resto de
    // validaciones (objeto, contratista, valor, cuadro comparativo, etc.)
    // solo aplica cuando de verdad se va a enviar.
    if (form.frentesIds.length === 0) nuevos.frentesIds = 'Selecciona al menos un frente de trabajo';
    if (paraEnviar) {
      if (!form.terceroId) nuevos.terceroId = 'Selecciona un contratista';
      if (tratarComoContrato && !form.tipoContrato) nuevos.tipoContrato = 'Selecciona el tipo de contrato';
      if (faltantesContratista.length > 0) nuevos.datosContratista = `Completa los datos del contratista para enviar: ${faltantesContratista.join(', ')}.`;
      if (form.descripcionActividad.trim().length < 50) nuevos.descripcionActividad = 'La descripción debe tener al menos 50 caracteres';
      if (!form.plazoEjecucion.trim()) nuevos.plazoEjecucion = 'El plazo de ejecución es obligatorio';
      if (!form.formaPago.trim()) nuevos.formaPago = 'La forma de pago es obligatoria';
      if (!form.asunto.trim()) nuevos.asunto = 'El asunto es obligatorio';
      if (cuadroComparativo.proveedores.length === 0 || cuadroComparativo.items.length === 0) {
        nuevos.cuadroComparativo = 'El cuadro comparativo es obligatorio: agrega al menos un proveedor y un ítem';
      } else if (!(Number(form.valorFinal) > 0)) {
        // "Valor final" ya no tiene campo propio en el formulario (viene
        // solo del Cuadro Comparativo, ver costoTotalCuadro más arriba) --
        // si el Costo Total da $0, el error se muestra bajo esa sección
        // (única visible), no en un campo que ya no existe en pantalla.
        nuevos.cuadroComparativo = 'El Costo Total del Cuadro Comparativo debe ser mayor a $0 -- revisa los precios y cantidades cargados ahí.';
      }
      if (superaTopeOrdenServicio) nuevos.topeOrdenServicio = mensajeTopeOrdenServicio;
      if (!form.archivoCotizacion.trim()) nuevos.archivoCotizacion = 'La cotización es obligatoria';
      if (form.tipoContrato === 'DISENO' && !form.archivoPreBEP.trim()) nuevos.archivoPreBEP = 'El PreBEP es obligatorio para contratos de diseño';
    }
    setErrores(nuevos);
    return Object.keys(nuevos).length === 0;
  }

  function buildPayload() {
    const firstFrente = frentesSeleccionados[0];
    return {
      tipo: tipoSolicitud,
      categoria: categoriaEfectiva,
      // /frentes (Fase 2) devuelve la instancia Sequelize cruda -- snake_case
      // (proyecto_id), no camelCase -- a diferencia de tercero.service.js/
      // solicitud.service.js, que sí traducen a camelCase.
      proyectoId: firstFrente?.proyecto_id,
      frentesIds: form.frentesIds,
      // Un borrador puede guardarse sin estos campos -- `form.terceroId`/
      // `form.valorFinal` vacíos no deben convertirse en `0` (un valor real,
      // distinto de "todavía sin dato"), sino en `null` (nulable en el
      // schema del backend).
      terceroId: form.terceroId ? Number(form.terceroId) : null,
      descripcionActividad: form.descripcionActividad || null,
      plazoEjecucion: form.plazoEjecucion || null,
      formaPago: form.formaPago || null,
      valorFinal: form.valorFinal ? Number(form.valorFinal) : null,
      tipoContrato: form.tipoContrato || null,
      asunto: form.asunto || null,
      contratanteNombre: CONTRATANTE_NOMBRE,
      contratanteNit: CONTRATANTE_NIT,
      alcance: form.alcance || null,
      // "Términos de referencia"/"Condiciones especiales" no aplican en
      // Directa (pedido explícito del usuario, 2026-09-21) -- se ocultan
      // del formulario más abajo, y acá se fuerza `null` para que un valor
      // viejo (de una solicitud editada que cambió de categoría antes de
      // esta regla, caso teórico) no se arrastre sin poder limpiarse desde
      // la UI.
      terminosReferencia: categoriaEfectiva === 'DIRECTA' ? null : form.terminosReferencia || null,
      condicionesEspeciales: categoriaEfectiva === 'DIRECTA' ? null : form.condicionesEspeciales || null,
      valorEnLetras: valorEnLetras || null,
      archivoCotizacion: form.archivoCotizacion || null,
      archivoPreBEP: form.archivoPreBEP || null,
    };
  }

  async function guardar(paraEnviar) {
    // Mismo criterio que una solicitud normal -- "Guardar borrador"
    // (paraEnviar=false) valida laxo incluso para un histórico, "Importar"/
    // "Guardar y enviar" (paraEnviar=true) valida estricto.
    if (!validar({ paraEnviar })) {
      irAPrimerPendiente(paraEnviar);
      return;
    }
    // Mismo criterio que validar() -- el cronograma completo solo hace
    // falta para enviar, un borrador puede guardarse sin ninguna actividad
    // todavía.
    // Cronograma no aplica en Directa -- no hay UI para llenarlo, así que
    // tampoco se exige al enviar (ver el gate categoriaEfectiva === 'INDIRECTA'
    // de la sección más abajo).
    if (paraEnviar && categoriaEfectiva === 'INDIRECTA' && !validarCronograma()) {
      setPasoKey('cronograma');
      return;
    }
    if (paraEnviar && permiteOtrosisHistoricos) {
      const errs = validarOtrosisHistoricos(otrosisHistoricos);
      if (errs.length > 0) {
        setOtrosisHistoricosError(errs.join(' '));
        setPasoKey('otrosis');
        return;
      }
      setOtrosisHistoricosError('');
    }
    setGuardando(paraEnviar ? (esHistorico ? 'importar' : 'enviar') : 'borrador');
    setError(null);
    try {
      const payload = buildPayload();
      const idExistente = isEdit ? initialData.id : idCreado;
      const res = idExistente
        ? await updateSolicitud(idExistente, payload)
        : await createSolicitud(esHistorico ? { ...payload, importadoHistorico: true } : payload);
      const solicitudId = idExistente ?? res.data.id;
      if (!idExistente) setIdCreado(solicitudId);

      if (!(await guardarCronogramaSiAplica(solicitudId))) return;
      if (!(await guardarCuadroComparativoSiAplica(solicitudId))) return;
      if (!(await guardarMemoriaSiAplica(solicitudId))) return;

      if (paraEnviar) {
        if (esHistorico) {
          await completarHistorico(solicitudId);
          // Cada otrosí histórico se crea aparte (mismo endpoint que
          // ImportarOtrosiHistoricoPage.jsx), en orden ascendente de número
          // -- un OTROSI_TIEMPO_CANTIDAD sin valorFinal propio hereda el del
          // otrosí COMPLETADA más reciente (pickMostRecentOtrosi, backend),
          // así que crear en orden importa para que ese heredado sea el
          // correcto. Si alguno falla, el catch de abajo lo muestra y NO
          // navega -- el contrato y los otrosís ya creados quedan a salvo,
          // se puede completar el resto luego desde
          // /solicitudes/importar-historico (Otrosí de un contrato existente).
          const ordenados = [...otrosisHistoricos].sort((a, b) => Number(a.numeroOtrosi) - Number(b.numeroOtrosi));
          for (const o of ordenados) {
            const valor = o.tipo === 'OTROSI_TIEMPO_CANTIDAD' && o.valorFinal ? Number(o.valorFinal) : null;
            await importarHistorico({
              modo: 'OTROSI',
              categoria: categoriaEfectiva,
              tipo: o.tipo,
              solicitudPadreId: solicitudId,
              numeroOtrosi: Number(o.numeroOtrosi),
              valorFinal: valor,
              valorEnLetras: valor ? numeroALetras(valor) : null,
              fechaInicio: o.fechaInicio,
              fechaFin: o.fechaFin,
            });
          }
        } else {
          const accion = isEdit && (initialData.estado === 'DEVUELTA' || initialData.estado === 'EN_REVISION') ? 'REENVIAR' : 'ENVIAR';
          await cambiarEstado(solicitudId, accion);
        }
      }
      navigate(`/solicitudes/${solicitudId}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(null);
    }
  }

  // Frentes agrupados por proyecto y, dentro de cada uno, por etapa (filtrados por la busqueda). Solo cambia como se
  // muestran: el estado (`form.frentesIds`) y lo que se envia siguen siendo los ids de siempre.
  const gruposPorProyecto = useMemo(() => {
    const q = busquedaFrente.trim().toLowerCase();
    const visibles = q ? frentes.filter((fr) => fr.nombre.toLowerCase().includes(q)) : frentes;
    const proyectos = [];
    for (const fr of [...visibles].sort((a, b) => (a.etapa ?? 999) - (b.etapa ?? 999))) {
      const nombre = fr.proyecto?.nombre ?? 'Sin proyecto';
      let pr = proyectos.find((x) => x.nombre === nombre);
      if (!pr) proyectos.push((pr = { nombre, grupos: [] }));
      const etapa = fr.etapa ?? null;
      const g = pr.grupos.find((x) => x.etapa === etapa);
      if (g) g.frentes.push(fr);
      else pr.grupos.push({ etapa, frentes: [fr] });
    }
    return proyectos.sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [frentes, busquedaFrente]);
  const nombresProyectos = useMemo(() => [...new Set(frentes.map((fr) => fr.proyecto?.nombre ?? 'Sin proyecto'))], [frentes]);

  function toggleEtapa(ids) {
    setForm((prev) => {
      const todas = ids.every((id) => prev.frentesIds.includes(id));
      return { ...prev, frentesIds: todas ? prev.frentesIds.filter((id) => !ids.includes(id)) : [...prev.frentesIds, ...ids.filter((id) => !prev.frentesIds.includes(id))] };
    });
  }

  // Datos de contacto del contratista que faltan (los 5 que se completan aqui mismo; el NIT viene de la ficha).
  const datosVacios = terceroSeleccionado
    ? CAMPOS_EDITABLES_CONTRATISTA.filter((c) => c !== 'nit' && !String(terceroSeleccionado[c] ?? '').trim()).length
    : 0;

  // ---- Avance del formulario (panel lateral): las MISMAS reglas que validar({ paraEnviar: true }), solo para mostrar
  // que falta antes de enviar. No bloquea nada ni cambia ninguna validacion. ----
  const pidCuadro = cuadroComparativo.proveedores?.[0]?.clientId ?? '';
  const faltasCuadro = useMemo(() => faltantesCuadro(cuadroComparativo.items, pidCuadro), [cuadroComparativo.items, pidCuadro]);
  const itemsConDatos = useMemo(() => cuadroComparativo.items.filter((it) => filaEmpezada(it, pidCuadro)).length, [cuadroComparativo.items, pidCuadro]);
  const actividadesCronograma = cronograma.tieneFases ? cronograma.fases.flatMap((fa) => fa.actividades) : cronograma.actividades;
  const requisitosEnvio = [
    { ok: form.frentesIds.length > 0, label: 'Frente(s) de trabajo', ancla: 'sec-frentes' },
    { ok: Boolean(form.terceroId), label: 'Contratista', ancla: 'sec-contratista' },
    { ok: faltantesContratista.length === 0, label: faltantesContratista.length ? `Datos del contratista (${faltantesContratista.join(', ')})` : 'Datos del contratista', ancla: 'sec-contratista' },
    ...(tratarComoContrato ? [{ ok: Boolean(form.tipoContrato), label: 'Tipo de contrato', ancla: 'sec-contratista' }] : []),
    { ok: form.descripcionActividad.trim().length >= 50, label: 'Objeto', detalle: `${Math.min(form.descripcionActividad.trim().length, 50)}/50 caracteres`, ancla: 'sec-info' },
    { ok: Boolean(form.plazoEjecucion.trim()), label: 'Plazo de ejecución', ancla: 'sec-info' },
    { ok: Boolean(form.formaPago.trim()), label: 'Forma de pago', ancla: 'sec-info' },
    // Cuadro comparativo: un requisito por dato faltante (los mismos que marca la cuadrícula), no uno solo.
    ...(itemsConDatos === 0 ? [{ ok: false, label: 'Al menos un ítem en el cuadro comparativo', ancla: 'sec-cuadro' }] : faltasCuadro.map((m) => ({ ok: false, label: m.texto, ancla: 'sec-cuadro' }))),
    ...(itemsConDatos > 0 && faltasCuadro.length === 0 && !(Number(form.valorFinal) > 0) ? [{ ok: false, label: 'Costo total del cuadro mayor a $0', ancla: 'sec-cuadro' }] : []),
    { ok: Boolean(form.archivoCotizacion.trim()), label: 'Cotización', ancla: 'sec-docs' },
    ...(form.tipoContrato === 'DISENO' ? [{ ok: Boolean(form.archivoPreBEP.trim()), label: 'PreBEP (PDF)', ancla: 'sec-docs' }] : []),
    { ok: Boolean(form.asunto.trim()), label: 'Asunto', ancla: 'sec-asunto' },
    { ok: Boolean(form.alcance.trim()), label: 'Alcance', ancla: 'sec-info' },
    ...(categoriaEfectiva === 'INDIRECTA' ? [{ ok: actividadesCronograma.length > 0 && actividadesCronograma.every((a) => a.descripcion.trim().length > 0), label: 'Cronograma', ancla: 'sec-cronograma' }] : []),
  ];

  // ---- Pasos (mismo patron que el wizard de crear empleado del HRMS). Todas las secciones siguen montadas, solo se oculta
  // la de los pasos inactivos: asi ningun editor (memoria, cuadro, cronograma) pierde su estado al navegar. ----
  // V2: los pasos se agrupan por unidad de trabajo (quien/donde -> que -> valor y soporte), lo de menor esfuerzo primero y
  // lo pesado (cuadro, memoria) al final, y un paso final de revision antes de enviar. El total de pasos no cambia en el camino.
  const pasos = [
    { key: 'quien', label: 'Quién y dónde', descripcion: 'Elige el frente de trabajo y el contratista. Con esto se completan solos los datos de contacto y el asunto.' },
    { key: 'que', label: 'Qué se contrata', descripcion: 'Describe el objeto, el plazo y la forma de pago.' },
    { key: 'valor', label: 'Valor y soporte' },
    ...(categoriaEfectiva === 'DIRECTA' ? [{ key: 'memoria', label: 'Memoria', descripcion: 'Pega la tabla de memoria desde Excel y sus imágenes.', opcional: true }] : []),
    ...(categoriaEfectiva === 'INDIRECTA' ? [{ key: 'cronograma', label: 'Cronograma', descripcion: 'Registra las actividades y sus fechas.' }] : []),
    ...(permiteOtrosisHistoricos ? [{ key: 'otrosis', label: 'Otrosís históricos', descripcion: 'Agrega los otrosís que tuvo este contrato antes del sistema.', opcional: true }] : []),
    { key: 'revisar', label: 'Revisar y enviar', descripcion: 'Confirma que todo está bien antes de enviar.' },
  ];
  const PASO_DE_ANCLA = { 'sec-frentes': 'quien', 'sec-contratista': 'quien', 'sec-info': 'que', 'sec-docs': 'valor', 'sec-cuadro': 'valor', 'sec-asunto': 'que', 'sec-cronograma': 'cronograma' };
  const pasoIdx = Math.max(0, pasos.findIndex((p) => p.key === pasoKey));
  const esUltimoPaso = pasoIdx === pasos.length - 1;
  // Que le falta a cada paso (mismos requisitos que exige "Guardar y enviar"). Un paso ya visitado sin todo lo requerido
  // se marca con alerta en el stepper y se lista en un aviso; no bloquea nada (un borrador puede guardarse incompleto).
  const pendientesPorPaso = Object.fromEntries(pasos.map((p) => [p.key, requisitosEnvio.filter((r) => !r.ok && PASO_DE_ANCLA[r.ancla] === p.key).map((r) => r.label)]));
  // "Ya pasado" = cualquier paso hasta el mas lejano al que se llego (aunque se haya saltado con el stepper), no solo los tocados.
  const masLejano = Math.max(0, ...pasos.map((p, i) => (visitados.has(p.key) ? i : 0)));
  // Un paso solo se marca (check / alerta) si se visito o si tiene requisitos obligatorios que ya se pasaron. Los pasos sin
  // requisitos (Memoria opcional, Revisar y enviar) no se marcan por haberse "saltado": se quedan con su numero.
  const tieneRequisitos = (p) => requisitosEnvio.some((r) => PASO_DE_ANCLA[r.ancla] === p.key);
  const estadoPaso = (p, i) => {
    if (i === pasoIdx) return 'actual';
    if (!tieneRequisitos(p)) return visitados.has(p.key) && p.key !== 'revisar' ? 'ok' : 'pendiente';
    return i < masLejano || visitados.has(p.key) ? (pendientesPorPaso[p.key].length > 0 ? 'alerta' : 'ok') : 'pendiente';
  };
  const faltantesTotal = requisitosEnvio.filter((r) => !r.ok).length;
  // El pie cuenta lo mismo que marca el stepper en el paso actual (`pendientesPorPaso`); en "Revisar y enviar" cuenta todo.
  const pendientesAqui = pasoKey === 'revisar' ? faltantesTotal : pendientesPorPaso[pasoKey]?.length ?? 0;
  const plural = (n) => `${n} ${n === 1 ? 'dato obligatorio por completar' : 'datos obligatorios por completar'}`;
  const textoPendientes = pendientesAqui > 0 ? plural(pendientesAqui) : faltantesTotal === 0 ? 'Todo completo' : `Este paso está completo · faltan ${faltantesTotal} en otros pasos`;
  // Avanzar (con "Siguiente", el stepper o el panel lateral) exige haber completado lo obligatorio de cada paso que se
  // deja atras; retroceder siempre se puede, y "Guardar borrador" sigue sin exigirlo. Si hay un paso incompleto en el
  // camino, se queda (o vuelve) en ese paso y se avisa que le falta.
  const [intentoAvanzar, setIntentoAvanzar] = useState(null);
  // TEMPORAL (pruebas, 2026-11-10): igual que SolicitudForm, BLOQUEAR_AVANCE_PASOS = false permite avanzar sin completar el
  // paso. Volver a true para reactivarlo. admin@aed.com.co queda exento siempre (el envio sigue validando).
  const BLOQUEAR_AVANCE_PASOS = false;
  const pasoBloqueante = (destinoKey) => {
    if (!BLOQUEAR_AVANCE_PASOS || usuario?.email?.toLowerCase() === 'admin@aed.com.co') return undefined;
    const destinoIdx = pasos.findIndex((p) => p.key === destinoKey);
    return destinoIdx > pasoIdx ? pasos.slice(pasoIdx, destinoIdx).find((p) => pendientesPorPaso[p.key].length > 0) : undefined;
  };
  const irAPaso = (key) => {
    const bloqueante = pasoBloqueante(key);
    if (bloqueante) {
      setIntentoAvanzar(bloqueante.key);
      key = bloqueante.key;
    }
    setPasoKey(key);
    setTimeout(() => document.getElementById('form-stepper')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };
  const irA = (ancla) => {
    const destino = PASO_DE_ANCLA[ancla] ?? 'frente';
    if (pasoBloqueante(destino)) {
      irAPaso(destino);
      return;
    }
    setPasoKey(destino);
    setTimeout(() => document.getElementById(ancla)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };
  // Al fallar la validacion, lleva al primer paso con algo pendiente (un borrador solo exige el frente).
  function irAPrimerPendiente(paraEnviar) {
    const pendiente = paraEnviar ? requisitosEnvio.find((r) => !r.ok) : requisitosEnvio[0];
    if (pendiente) irA(pendiente.ancla);
    else if (superaTopeOrdenServicio) setPasoKey('valor');
  }


  // "Este paso" del rediseno 2026-12-02 (mockups "… · Este paso"): lo que pide el paso, con una nota corta donde ayuda.
  const minInicioCronograma = (() => {
    const fecha = getMinStartDate(tipoSolicitud === 'ORDEN_SERVICIO' ? 2 : 13);
    return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`;
  })();
  const NOTA_REQUISITO = {
    'Frente(s) de trabajo': frentesSeleccionados.map((fr) => fr.nombre).join(', ') || 'elige al menos uno',
    Contratista: terceroSeleccionado ? [terceroSeleccionado.razonSocial, form.tipoContrato ? tipoContratoLabel(form.tipoContrato) : ''].filter(Boolean).join(' · ') : '',
  };
  const itemsEstePaso =
    pasoKey === 'memoria'
      ? [
          { label: 'Tabla pegada desde Excel', ok: Boolean(memoriaHtml) },
          { label: `${memoriaImagenes.length} ${memoriaImagenes.length === 1 ? 'imagen' : 'imágenes'}`, ok: memoriaImagenes.length > 0 },
        ]
      : pasoKey === 'cronograma'
        ? [
            { label: 'Fechas de inicio y fin', ok: Boolean(cronograma.fechaInicio && cronograma.fechaFin) },
            { label: `Inicio a ${tipoSolicitud === 'ORDEN_SERVICIO' ? 2 : 13} días hábiles o más`, ok: Boolean(cronograma.fechaInicio) && cronograma.fechaInicio >= minInicioCronograma },
            { label: 'Actividades con descripción', ok: actividadesCronograma.length > 0 && actividadesCronograma.every((a) => a.descripcion.trim().length > 0) },
          ]
        : requisitosEnvio.filter((r) => PASO_DE_ANCLA[r.ancla] === pasoKey).map((r) => ({ label: r.label, ok: r.ok, nota: NOTA_REQUISITO[r.label] }));
  const NOTA_PASO = {
    memoria: 'La memoria es opcional en Directas. Si no la usas, sigue a Revisar y enviar.',
    cronograma: 'Al final podrás exportar el cronograma a Excel desde el detalle de la solicitud.',
  };
  const faltanParaEnviar = requisitosEnvio.filter((r) => !r.ok).length;
  const esOrdenDirecta = categoriaEfectiva === 'DIRECTA' && tipoSolicitud === 'ORDEN_SERVICIO';
  return (
    <div className={`${f.root} ${v.pagina} ${pasoKey === 'valor' ? v.paginaAncha : ''}`}>
      <BackLink to={`/solicitudes-${categoriaSlug(categoriaEfectiva)}/nueva`}>Nueva solicitud</BackLink>
      <h1 className={styles.title}>
        {esHistorico ? (isEdit ? 'Editar borrador histórico — ' : 'Importar ') : isEdit ? 'Editar ' : ''}{tipoSolicitud === 'ORDEN_SERVICIO' ? 'Orden de servicio' : 'Contrato'} · {categoriaEfectiva === 'DIRECTA' ? 'Directa' : 'Indirecta'}
      </h1>
      {!esHistorico && <p className={v.subtitulo}>{pasos.length} pasos. Puedes guardar el borrador en cualquier momento y seguir después.</p>}
      {esHistorico && (
        <p style={{ margin: '-8px 0 0', color: 'var(--color-ink-muted)' }}>
          {isEdit
            ? 'Seguí completando este registro histórico. Podés guardar otro borrador o importarlo cuando esté listo.'
            : `Registra este ${tipoSolicitud === 'ORDEN_SERVICIO' ? 'orden de servicio' : 'contrato'} anterior a este sistema con toda su información, como si fuera una solicitud real ya completada. Podés guardarlo como borrador y volver más tarde.`}
        </p>
      )}

      {error && <p className={styles.errorBanner}>{error}</p>}

      <ol id="form-stepper" className={`${f.stepper} ${v.stepperCompacto}`} aria-label="Pasos del formulario">
        {pasos.map((p, i) => {
          const estado = estadoPaso(p, i);
          return (
            <li
              key={p.key}
              className={`${f.stepperItem} ${estado === 'ok' ? f.stepperDone : ''} ${estado === 'actual' ? f.stepperCurrent : ''} ${estado === 'alerta' ? f.stepperAlerta : ''}`}
              aria-current={estado === 'actual' ? 'step' : undefined}
            >
              <button type="button" className={f.stepperBtn} onClick={() => irAPaso(p.key)} title={estado === 'alerta' ? `Falta: ${pendientesPorPaso[p.key].join(', ')}` : undefined}>
                <span className={f.stepperDot}>{estado === 'ok' ? '✓' : estado === 'alerta' ? '!' : i + 1}</span>
                <span className={f.stepperLabel} title={p.label}>{p.label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {(pasoKey === 'valor' || pasoKey === 'revisar') && pasos[pasoIdx].descripcion && <p className={v.apoyo}>{pasos[pasoIdx].descripcion}{pasos[pasoIdx].opcional ? ' (opcional)' : ''}</p>}

      <div className={v.cuerpo}>
      <div className={v.contenido}>
      <div className={v.card} hidden={pasoKey === 'valor'}>
      <div className={f.panel} hidden={pasoKey !== 'quien'}>
      <div id="sec-frentes" className={v.seccion}>
        <div className={v.seccionHead}>
          <h2 className={styles.sectionTitle}>Frente(s) de trabajo{nombresProyectos.length === 1 && <span className={v.proyectoTitulo}> · {nombresProyectos[0]}</span>}</h2>
          {frentes.length > 8 && (
            <input type="search" className={v.buscar} value={busquedaFrente} onChange={(e) => setBusquedaFrente(e.target.value)} placeholder="Buscar frente…" aria-label="Buscar frente de trabajo" />
          )}
        </div>
        {gruposPorProyecto.map((pr) => (
          <div key={pr.nombre} className={v.proyecto}>
            {nombresProyectos.length > 1 && <p className={v.proyectoNombre}>{pr.nombre}</p>}
            {pr.grupos.map((g) => {
              const ids = g.frentes.map((fr) => fr.id);
              const todas = ids.every((id) => form.frentesIds.includes(id));
              const etapaTxt = g.etapa != null ? `Etapa ${g.etapa}` : 'Sin etapa';
              return (
                <div key={g.etapa ?? 'sin-etapa'} className={v.etapaFila} role="group" aria-label={etapaTxt}>
                  <span className={v.etapaLabel}>{etapaTxt}</span>
                  <div className={v.chips}>
                    {g.frentes.map((fr) => (
                      <label key={fr.id} className={`${v.chip} ${form.frentesIds.includes(fr.id) ? v.chipActivo : ''}`}>
                        <input type="checkbox" className={v.chipInput} checked={form.frentesIds.includes(fr.id)} onChange={() => toggleFrente(fr.id)} />
                        <span>{fr.nombre}</span>
                      </label>
                    ))}
                  </div>
                  <button type="button" className={v.enlace} onClick={() => toggleEtapa(ids)}>
                    {todas ? 'Deseleccionar toda la etapa' : 'Seleccionar toda la etapa'}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
        {gruposPorProyecto.length === 0 && <p className={v.vacio}>Ningún frente coincide con la búsqueda.</p>}
        {errores.frentesIds && <p style={{ color: 'var(--color-danger-ink)', fontSize: 'var(--text-data-size)' }}>{errores.frentesIds}</p>}
      </div>

      </div>
      <div className={f.panel} hidden={pasoKey !== 'quien'}>
      <div id="sec-contratista" className={v.seccion}>
        <h2 className={styles.sectionTitle}>Contratista</h2>
        <div className={v.filaContratista}>
          <div className={f.bloque}>
            <label className={f.bloqueTitulo} htmlFor="v2-contratista">Contratista aprobado</label>
            <Combobox
              id="v2-contratista"
              options={terceroOpciones}
              value={form.terceroId || ''}
              onChange={(id) => setForm({ ...form, terceroId: id })}
              placeholder="Buscar contratista aprobado..."
              emptyMessage="Sin contratistas que coincidan."
              invalid={Boolean(errores.terceroId)}
            />
            {errores.terceroId && <p style={{ color: 'var(--color-danger-ink)', fontSize: 'var(--text-data-size)' }}>{errores.terceroId}</p>}
            {/* EI vencida o alerta crítica del contratista: solo avisa (unificación con Evaluaciones, 2026-12-02). */}
            <AvisoEvaluacionTercero terceroId={form.terceroId || null} />
          </div>

          {tratarComoContrato && (
            <div className={f.bloque}>
              <label className={f.bloqueTitulo} htmlFor="v2-tipo-contrato">Tipo de contrato</label>
              <Select id="v2-tipo-contrato" value={form.tipoContrato} invalid={Boolean(errores.tipoContrato)} onChange={(e) => setForm({ ...form, tipoContrato: e.target.value })}>
                <option value="">Selecciona…</option>
                {tiposContratoDisponibles.map((opt) => (
                  <option key={opt} value={opt}>{tipoContratoLabel(opt)}</option>
                ))}
              </Select>
              {errores.tipoContrato && <p style={{ color: 'var(--color-danger-ink)', fontSize: 'var(--text-data-size)' }}>{errores.tipoContrato}</p>}
            </div>
          )}
        </div>

        {terceroSeleccionado && (
          <div className={f.bloque}>
            <div className={`${v.franja} ${datosVacios > 0 ? v.franjaAviso : ''}`}>
              <span className={f.datosAvatar} aria-hidden="true">{(terceroSeleccionado.razonSocial || '?').trim().charAt(0).toUpperCase()}</span>
              <div className={v.franjaNombre}>
                <strong>{terceroSeleccionado.razonSocial || 'Sin razón social'}</strong>
                <span>NIT {terceroSeleccionado.nit || 'sin información'}</span>
              </div>
              {datosVacios > 0 ? (
                <span className={v.franjaEstado}><AlertTriangle size={14} aria-hidden="true" /> Faltan {datosVacios} {datosVacios === 1 ? 'dato' : 'datos'}</span>
              ) : (
                <span className={v.franjaOk}><Check size={14} aria-hidden="true" /> Datos completos</span>
              )}
              <button type="button" className={f.datosEditar} onClick={() => { setDatosAbiertos(true); if (!editandoTercero) empezarEdicionTercero(); }} disabled={editandoTercero}>
                <Pencil size={14} aria-hidden="true" /> {datosVacios > 0 ? 'Completar' : 'Editar datos'}
              </button>
              <button type="button" className={v.chevron} aria-expanded={datosAbiertos} aria-controls="v2-datos-contratista" aria-label={datosAbiertos ? 'Ocultar datos del contratista' : 'Ver datos del contratista'} onClick={() => setDatosAbiertos((x) => !x)}>
                <ChevronDown size={18} aria-hidden="true" className={datosAbiertos ? v.chevronAbierto : ''} />
              </button>
            </div>
            {datosAbiertos && (
              <div id="v2-datos-contratista" className={`${f.datosCard} ${editandoTercero ? f.datosEditando : ''}`}>
                {editandoTercero ? (
                  <>
                    <p className={f.datosAviso}>Los cambios se guardan en la ficha del contratista y aplican a todas sus solicitudes.</p>
                    <div className={`${f.datosGrid} ${v.datosGrid3}`}>
                      {[['NIT', 'nit'], ...CAMPOS_CONTRATISTA.filter(([, campo]) => campo !== 'razonSocial' && campo !== 'nit')].map(([label, campo]) => (
                        <Field key={campo} label={label}>
                          {(p) => <TextInput {...p} type={campo === 'correoFirma' ? 'email' : 'text'} value={terceroForm[campo] ?? ''} onChange={(e) => setTerceroForm({ ...terceroForm, [campo]: e.target.value })} placeholder={PLACEHOLDER_CONTRATISTA[campo]} />}
                        </Field>
                      ))}
                    </div>
                    {errorTercero && <p className={styles.errorBanner}>{errorTercero}</p>}
                    <div className={f.datosAcciones}>
                      <Button type="button" variant="secondary" onClick={() => setEditandoTercero(false)} disabled={guardandoTercero}>Cancelar</Button>
                      <Button type="button" onClick={guardarTercero} disabled={guardandoTercero}>{guardandoTercero ? 'Guardando…' : 'Guardar datos'}</Button>
                    </div>
                  </>
                ) : (
                  <dl className={`${f.datosGrid} ${v.datosGrid3}`}>
                    {CAMPOS_CONTRATISTA.filter(([, campo]) => campo !== 'razonSocial' && campo !== 'nit').map(([label, campo]) => (
                      <div key={campo} className={f.dato}>
                        <dt>{label}</dt>
                        <dd>{terceroSeleccionado[campo] || <span className={v.sinDato}>Sin información</span>}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            )}
            {errores.datosContratista && <p style={{ color: 'var(--color-danger-ink)', fontSize: 'var(--text-data-size)' }}>{errores.datosContratista}</p>}
          </div>
        )}
      </div>

      </div>
      <div className={f.panel} hidden={pasoKey !== 'que'}>
      <div id="sec-info" className={v.seccion}>
        <h2 className={styles.sectionTitle}>Información del formulario</h2>
        <Field label="Objeto" required error={errores.descripcionActividad} helper="Mínimo 50 caracteres">
          {(p) => <Textarea {...p} rows={2} value={form.descripcionActividad} onChange={(e) => setForm({ ...form, descripcionActividad: e.target.value })} placeholder="Ej: Suministro e instalación de ventanería en aluminio para la torre 2, pisos 1 a 8" />}
        </Field>
        <div className={styles.fieldRow}>
          <Field className="fieldMd" label="Plazo de ejecución" required error={errores.plazoEjecucion}>
            {(p) => <TextInput {...p} value={form.plazoEjecucion} onChange={(e) => setForm({ ...form, plazoEjecucion: e.target.value })} placeholder="Ej: 25 días calendario a partir del anticipo" />}
          </Field>
          {/* `rows={1}` a propósito -- mismo alto que "Plazo de ejecución"
              de al lado (pedido explícito), crece solo si el texto no
              entra en una línea (ver Field.jsx#Textarea, auto-crecimiento
              sin resize manual). */}
          <Field className="fieldLg" label="Forma de pago" required error={errores.formaPago}>
            {(p) => <Textarea {...p} rows={1} value={form.formaPago} onChange={(e) => setForm({ ...form, formaPago: e.target.value })} placeholder="Ej: 50% anticipo, 50% a la entrega" />}
          </Field>
        </div>
        <Field label="Alcance">
          {(p) => <Textarea {...p} rows={2} value={form.alcance} onChange={(e) => setForm({ ...form, alcance: e.target.value })} placeholder={PLACEHOLDER_ALCANCE} />}
        </Field>
      </div>

      </div>
      <div className={f.panel} hidden={pasoKey !== 'memoria'}>
      {/* Solo Solicitudes Directas por ahora (pedido explícito del
          usuario) -- opcional, no bloquea Enviar. */}
      {categoriaEfectiva === 'DIRECTA' && (
        <div className={v.seccion}>
          <h2 className={styles.sectionTitle}>Memoria</h2>
          <MemoriaTablaEditor value={memoriaHtml} onChange={setMemoriaHtml} imagenes={memoriaImagenes} onImagenesChange={setMemoriaImagenes} avisoFormatoAnterior={memoriaFormatoAnterior} />
        </div>
      )}

      {/* "Valor final (IVA incluido)" se quita del FORMULARIO (pedido
          explícito del usuario, 2026-09-21 -- "consume espacio", ya es
          automático desde el Cuadro Comparativo de arriba, no hace falta
          mostrarlo dos veces acá). El cálculo (costoTotalCuadro más arriba)
          y el guardado en `form.valorFinal`/`valorEnLetras` NO se tocan --
          el detalle de la solicitud (SolicitudDetallePage.jsx) lo sigue
          mostrando exactamente igual que antes, sin cambios ahí. */}

      </div>
      <div className={f.panel} hidden={pasoKey !== 'cronograma'}>
      {categoriaEfectiva === 'INDIRECTA' && (
        <div id="sec-cronograma" className={v.seccion}>
          <h2 className={styles.sectionTitle}>Cronograma</h2>
          <CronogramaBuilder value={cronograma} onChange={(data) => { setCronograma(data); setCronogramaError(''); }} minDays={tipoSolicitud === 'ORDEN_SERVICIO' ? 2 : 13} />
          {cronogramaError && <p style={{ color: 'var(--color-danger-ink)', fontSize: 'var(--text-data-size)' }}>{cronogramaError}</p>}
        </div>
      )}

      {/* "Debajo del todo" -- pedido explícito del usuario (2026-09-28),
          última sección del formulario antes de los botones. Para importar
          de una vez el historial de modificaciones de un contrato viejo, sin
          tener que repetir el flujo de /solicitudes/importar-historico
          (Otrosí de un contrato existente) uno por uno después. Cada fila se
          crea recién al hacer clic en "Importar" (ver guardar() más arriba)
          -- un otrosí histórico exige un padre ya COMPLETADA, que este
          contrato todavía no es mientras sigue en borrador. */}
      </div>
      <div className={f.panel} hidden={pasoKey !== 'otrosis'}>
      {permiteOtrosisHistoricos && (
        <div className={v.seccion}>
          <h2 className={styles.sectionTitle}>Otrosís históricos</h2>
          <p style={{ margin: '-4px 0 6px', fontSize: 'var(--text-label-size)', color: 'var(--color-ink-muted)' }}>
            Si este contrato tuvo otrosís antes de este sistema, agrégalos acá -- se importan junto con el contrato al hacer clic en "Importar". Si no tuvo ninguno, dejalo vacío.
          </p>
          <OtrosisHistoricosBuilder value={otrosisHistoricos} onChange={setOtrosisHistoricos} />
          {otrosisHistoricosError && <p style={{ color: 'var(--color-danger-ink)', fontSize: 'var(--text-data-size)', marginTop: 8 }}>{otrosisHistoricosError}</p>}
        </div>
      )}

      </div>

      <div className={f.panel} hidden={pasoKey !== 'revisar'}>
        <div className={v.resumen}>
          {[
            { clave: 'quien', titulo: 'Quién y dónde', filas: [
              ['Frente(s)', frentesSeleccionados.map((fr) => fr.nombre).join(', ') || '—'],
              ['Contratista', terceroSeleccionado?.razonSocial || '—'],
              ...(tratarComoContrato ? [['Tipo de contrato', form.tipoContrato ? tipoContratoLabel(form.tipoContrato) : '—']] : []),
            ] },
            { clave: 'que', titulo: 'Qué se contrata', filas: [
              ['Objeto', form.descripcionActividad || '—'],
              ['Plazo de ejecución', form.plazoEjecucion || '—'],
              ['Forma de pago', form.formaPago || '—'],
              ['Alcance', form.alcance || 'Sin alcance'],
            ] },
            { clave: 'valor', titulo: 'Valor y soporte', filas: [
              ['Cotización', form.archivoCotizacion ? 'Adjunta' : '—'],
              ['Ítems con datos', String(itemsConDatos)],
            ] },
            ...(categoriaEfectiva === 'DIRECTA' ? [{ clave: 'memoria', titulo: 'Memoria', filas: [
              ['Tabla', memoriaHtml ? 'Pegada desde Excel' : 'Sin tabla'],
              ['Imágenes', String(memoriaImagenes.length)],
            ] }] : []),
          ].map((t) => {
            const falta = pendientesPorPaso[t.clave] ?? [];
            return (
              <section key={t.clave} className={`${v.tarjeta} ${falta.length > 0 ? v.tarjetaPendiente : v.tarjetaOk}`}>
                <div className={v.tarjetaHead}>
                  <h3>{t.titulo}</h3>
                  <button type="button" className={v.editar} onClick={() => irAPaso(t.clave)}>Editar · paso {pasos.findIndex((p) => p.key === t.clave) + 1}</button>
                </div>
                <dl className={v.filas}>
                  {t.filas.map(([k, val]) => (
                    <div key={k}><dt>{k}</dt><dd>{val}</dd></div>
                  ))}
                </dl>
                {falta.length > 0 && (
                  <ul className={v.faltaLista}>
                    {falta.map((l) => <li key={l}>Falta: {l}</li>)}
                  </ul>
                )}
              </section>
            );
          })}
          {/* El costo total va en el panel "Listo para enviar" (mockup "Orden de servicio · Revisar y enviar"). */}
          {superaTopeOrdenServicio && <p className={styles.errorBanner}>{mensajeTopeOrdenServicio}</p>}
          <p style={{ margin: 0, color: 'var(--color-ink-muted)', fontSize: 'var(--text-data-size)' }}>
            Asunto: {form.asunto || '—'}
          </p>
        </div>
      </div>

      </div>

      <div className={f.panel} hidden={pasoKey !== 'valor'}>
        {/* "En Directos no se puede agregar más de un proveedor: es el tercero seleccionado" -- el proveedor único se sincroniza
            dentro de la cuadrícula. El orden/formato y los totales viven en CuadroComparativoGrid; el costo total que sale de
            acá sigue siendo calcularTotalesProveedor (misma función de siempre). */}
        <CuadroComparativoGrid
          value={cuadroComparativo}
          onChange={setCuadroComparativo}
          nombreProveedor={terceroSeleccionado?.razonSocial ?? ''}
          nitProveedor={terceroSeleccionado?.nit ?? ''}
          contexto={{
            proyecto: [...new Set(frentesSeleccionados.map((fr) => fr.proyecto?.nombre).filter(Boolean))].join(', '),
            objeto: form.descripcionActividad.trim(),
            tipoContrato: form.tipoContrato ? tipoContratoLabel(form.tipoContrato) : '',
          }}
          cotizacion={form.archivoCotizacion}
          onCotizacionChange={(url) => setForm((prev) => ({ ...prev, archivoCotizacion: url }))}
          errorCotizacion={errores.archivoCotizacion}
          sinAiu={form.tipoContrato === 'TRANSPORTE'}
        >
          {errores.cuadroComparativo && <p style={{ color: 'var(--color-danger-ink)', fontSize: 'var(--text-data-size)', marginTop: 8 }}>{errores.cuadroComparativo}</p>}
          {superaTopeOrdenServicio && <p className={styles.errorBanner} style={{ marginTop: 8 }}>{mensajeTopeOrdenServicio}</p>}
        </CuadroComparativoGrid>
        {form.tipoContrato === 'DISENO' && (
          <div className={v.card}>
            <Field label="PreBEP (Plan preliminar de ejecución BIM)" required error={errores.archivoPreBEP}>
              {(p) => <FileField {...p} accept=".pdf" value={form.archivoPreBEP} onChange={(url) => setForm({ ...form, archivoPreBEP: url })} />}
            </Field>
          </div>
        )}
      </div>

      {intentoAvanzar === pasoKey && pendientesPorPaso[pasoKey]?.length > 0 && (
        <div className={f.alerta} role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>Completa este paso para continuar</strong>
            <ul>
              {pendientesPorPaso[pasoKey].slice(0, 6).map((label) => (
                <li key={label}>{label}</li>
              ))}
              {pendientesPorPaso[pasoKey].length > 6 && <li>y {pendientesPorPaso[pasoKey].length - 6} más</li>}
            </ul>
          </div>
        </div>
      )}


      </div>
      {pasoKey === 'revisar' ? (
        <aside className={v.estePaso} aria-label="Listo para enviar">
          <h2>{faltanParaEnviar === 0 ? 'Listo para enviar' : 'Antes de enviar'}</h2>
          <p className={faltanParaEnviar === 0 ? v.listoOk : v.listoFalta}>
            {faltanParaEnviar === 0 ? '✓ Todo lo obligatorio está completo' : `Faltan ${faltanParaEnviar} ${faltanParaEnviar === 1 ? 'dato obligatorio' : 'datos obligatorios'}`}
          </p>
          <div className={v.listoTotal}>
            <span>Costo total</span>
            <strong>{costoTotalCuadro > 0 ? formatCurrency(Math.round(costoTotalCuadro)) : '—'}</strong>
            {costoTotalCuadro > 0 && <em>{numeroALetras(Math.round(costoTotalCuadro))}</em>}
            {esOrdenDirecta && costoTotalCuadro > 0 && costoTotalCuadro <= LIMITE_ORDEN_SERVICIO_DIRECTA && (
              <small>Quedan {formatCurrency(Math.round(LIMITE_ORDEN_SERVICIO_DIRECTA - costoTotalCuadro))} para el tope de {formatCurrency(LIMITE_ORDEN_SERVICIO_DIRECTA)} de una orden directa.</small>
            )}
          </div>
          <div className={v.listoDespues}>
            <strong>Qué pasa después</strong>
            <ol>
              <li>Recibe su consecutivo.</li>
              <li>Pasa a la primera aprobación del frente{frentesSeleccionados.length > 0 ? ` ${frentesSeleccionados.map((fr) => fr.nombre).join(', ')}` : ''}.</li>
              <li>La sigues en el detalle; si te la devuelven, la corriges y la reenvías.</li>
            </ol>
          </div>
        </aside>
      ) : pasoKey !== 'valor' && (
        <aside className={v.estePaso} aria-label="Lo que pide este paso">
          <h2>Este paso</h2>
          {itemsEstePaso.length > 0 ? (
            <ul>
              {itemsEstePaso.map((r) => (
                <li key={r.label} className={r.ok ? v.estePasoOk : undefined}>
                  <span className={v.estePasoMarca}>{r.ok ? '✓' : '•'}</span>
                  <span>
                    {r.label}
                    {r.nota && <small className={v.estePasoDetalle}>{r.nota}</small>}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={v.estePasoNota}>Este paso no tiene campos obligatorios.</p>
          )}
          {pasoKey === 'quien' && form.asunto && (
            <div className={v.estePasoAsunto}>
              <span>Asunto que se genera</span>
              <p>{form.asunto}</p>
            </div>
          )}
          {(NOTA_PASO[pasoKey] || pasos[pasoIdx].descripcion) && <p className={v.estePasoNota}>{NOTA_PASO[pasoKey] || pasos[pasoIdx].descripcion}</p>}
        </aside>
      )}
      </div>

      <div className={v.pie}>
        <Button type="button" variant="secondary" onClick={() => (pasoIdx === 0 ? navigate(`/solicitudes-${categoriaSlug(categoriaEfectiva)}/nueva`) : irAPaso(pasos[pasoIdx - 1].key))} disabled={(pasoIdx === 0 && (isEdit || esHistorico)) || guardando != null}>
          <ArrowLeft size={16} aria-hidden="true" /> {pasoIdx === 0 ? 'Nueva solicitud' : pasos[pasoIdx - 1].label}
        </Button>
        <span className={v.pieEstado} role="status">
          {guardando === 'borrador' && 'Guardando borrador… '}
          {textoPendientes}
        </span>
        <div className={f.pieAcciones}>
        {esHistorico ? (
          // Un histórico siempre ofrece las dos acciones, tanto al crear
          // como al volver a editar un borrador ya guardado -- "Importar"
          // es el equivalente a "Enviar", pero salta directo a COMPLETADA
          // (completarHistorico(), ver guardar() más arriba).
          <>
            <Button type="button" variant="secondary" onClick={() => guardar(false)} disabled={guardando != null}>
              {guardando === 'borrador' ? 'Guardando…' : isEdit ? 'Guardar cambios' : 'Guardar borrador'}
            </Button>
            {esUltimoPaso && (
              <Button type="button" onClick={() => guardar(true)} disabled={guardando != null}>
                {guardando === 'importar' ? 'Importando…' : 'Importar'}
              </Button>
            )}
          </>
        ) : (
          <>
            <Button type="button" variant={isEdit ? 'primary' : 'secondary'} onClick={() => guardar(false)} disabled={guardando != null}>
              {guardando === 'borrador' ? 'Guardando…' : isEdit ? 'Guardar cambios' : 'Guardar borrador'}
            </Button>
            {!isEdit && esUltimoPaso && (
              <Button type="button" onClick={() => guardar(true)} disabled={guardando != null}>
                {guardando === 'enviar' ? 'Enviando…' : 'Enviar solicitud'}
              </Button>
            )}
          </>
        )}
        {!esUltimoPaso && (
          <Button type="button" onClick={() => irAPaso(pasos[pasoIdx + 1].key)} disabled={guardando != null}>
            Siguiente: {pasos[pasoIdx + 1].label} <ArrowRight size={16} aria-hidden="true" />
          </Button>
        )}
        </div>
      </div>
    </div>
  );
}
