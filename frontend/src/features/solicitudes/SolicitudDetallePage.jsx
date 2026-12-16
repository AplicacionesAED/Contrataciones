// Puerto de (app)/solicitudes/[id]/page.tsx -- el detalle completo, no solo
// un resumen. Cubre todo lo que mostraba el original: banner de otrosí-hijo,
// info del solicitante (cargo/correo/fecha aprobación/director aprobador),
// proyecto+frentes+etapas, datos completos de la solicitud (tercero,
// tipo de contrato, alcance, condiciones especiales), y la sección de
// Documentos Adjuntos (los 6 archivos subidos + los anexos externos) --
// esta última no existía en el puerto original de la Fase 4 y es la que el
// usuario reportó como faltante.
import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Paperclip, Link2, ExternalLink, GitMerge, Clock, CheckCircle2, UserRound, Ban, Download } from 'lucide-react';
import { getSolicitud, descargarDocumento, descargarOrdenServicio, descargarCronogramaExport, anotarItemCuadro } from '../../api/solicitudes.js';
import { API_BASE_URL } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { usuarioTienePermiso } from '../../utils/permisos.js';
import { CargaDetalle, ErrorCarga, RegistroNoEncontrado, SinPermiso, useAvisos } from '../../components/estados/index.js';
import { TIPO_SOLICITUD_LABELS, ESTADO_LABELS, CATEGORIA_LABELS, CATEGORIA_BADGE_VARIANT, formatCurrency, numeroALetras, categoriaSlug, tipoContratoLabel } from '../../utils/solicitudes.js';
import { Badge } from '../../components/ui/Badge.jsx';
import { SolicitudBadge } from './SolicitudBadge.jsx';
import { HistoricoBadge } from './HistoricoBadge.jsx';
import { EstadoTimeline, siguientePasoFlujo } from './EstadoTimeline.jsx';
import { DesempenoEvaluaciones } from '../evaluaciones/DesempenoEvaluaciones.jsx';
import { HistorialSeguimiento } from './HistorialSeguimiento.jsx';
import { SolicitudActions } from './SolicitudActions.jsx';
import {
  calcularValorTotalItem,
  calcularTotalesProveedor,
  calcularValorTotalPendiente,
  calcularValorTotalSegunPpto,
  calcularTotalCantidadPendiente,
  calcularTotalValorPendiente,
  calcularTotalCantidadReal,
  calcularTotalValorSegunPpto,
  CAMPOS_AIU,
  normalizarCuadroComparativo,
} from './CuadroComparativoBuilder.jsx';
import { CuadroComparativoGrid } from './CuadroComparativoGrid.jsx';
import { calcularValorCalculada, calcularTotalColumna, ImagenAutenticada, normalizarMemoria } from './MemoriaBuilder.jsx';
import { MemoriaTablaVista } from './MemoriaTablaEditor.jsx';
import { BackLink } from '../../components/ui/BackLink.jsx';
import { Button } from '../../components/ui/Button.jsx';
import styles from './Solicitudes.module.css';
import b from './Bandeja.module.css';
import d from './Detalle.module.css';
import { leerVista, useReflejarVista } from '../../hooks/useVistaEnUrl';

// Mismos 6 campos de archivo que el original mostraba en "Documentos
// Adjuntos" -- archivoGeneradorGastos/archivoEvaluacionInicial nunca se
// llenan desde ningún formulario (ni acá ni en el original, ver
// SolicitudForm.jsx), pero si algún día tienen valor (import histórico,
// dato legado) igual se muestran.
const ARCHIVOS_LABELS = [
  ['archivoCuadroComparativo', 'Cuadro Comparativo'],
  ['archivoCotizacion', 'Cotización'],
  ['archivoGeneradorGastos', 'Generador de Gastos'],
  ['archivoEvaluacionInicial', 'Evaluación Inicial'],
  ['archivoFormatoSolicitud', 'Formato de Solicitud'],
  ['archivoPreBEP', 'PreBEP'],
];

function detectarPlataforma(url) {
  if (/sharepoint\.com|1drv\.ms|onedrive\.live\.com/i.test(url)) return 'SharePoint';
  if (/drive\.google\.com|docs\.google\.com/i.test(url)) return 'Google Drive';
  if (/dropbox\.com/i.test(url)) return 'Dropbox';
  return 'Enlace';
}

// Un archivo subido por esta app guarda una ruta relativa ("/files/...");
// un anexo externo ya es una URL absoluta -- solo el primero necesita el
// prefijo del backend para poder abrirse desde el origen del frontend.
function urlArchivo(path) {
  return path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
}

export function SolicitudDetallePage() {
  const { id } = useParams();
  const { usuario } = useAuth();
  const avisos = useAvisos();
  const [solicitud, setSolicitud] = useState(null);
  // Fallo al cargar: 404 = no existe, 403 = sin acceso a ese registro, cualquier otro = error con Reintentar.
  const [errorCarga, setErrorCarga] = useState(null);
  const [descargando, setDescargando] = useState(null);
  // Pestaña activa de la sección "Cuadro Comparativo" (id de proveedor,
  // como string -- mismo `clientId` que usa calcularValorTotalItem/
  // calcularTotalesProveedor) -- null hasta que el usuario elige una,
  // entonces cae al primer proveedor.
  const [ccTab, setCcTab] = useState(null);
  const [seccion, setSeccion] = useState(() => leerVista(['resumen', 'cuadro', 'memoria', 'cronograma', 'documentos', 'historial'], 'resumen'));
  useReflejarVista(seccion, 'resumen');

  // "Generar Documento" produce cosas distintas según categoría -- pedido
  // explícito del usuario ("de momento solo aplícalo en directos"):
  // Directa genera el PDF "Orden de Compra/Servicios" (ordenServicio.js,
  // fiel a la plantilla real de la empresa); Indirecta sigue con el .docx
  // de siempre (documento.js), sin cambios.
  async function handleDescargarDocumento() {
    setDescargando('documento');
    try {
      if (solicitud.categoria === 'DIRECTA') await descargarOrdenServicio(id);
      else await descargarDocumento(id);
    } catch (err) {
      avisos.error(err.message);
    } finally {
      setDescargando(null);
    }
  }

  async function handleExportarCronograma() {
    if (!solicitud.cronograma) return;
    setDescargando('cronograma');
    try {
      await descargarCronogramaExport(solicitud.cronograma);
    } catch (err) {
      avisos.error(err.message);
    } finally {
      setDescargando(null);
    }
  }

  function cargar() {
    setErrorCarga(null);
    getSolicitud(id)
      .then((res) => setSolicitud(res.data))
      .catch((err) => setErrorCarga(err));
  }

  useEffect(cargar, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!solicitud && errorCarga) {
    if (errorCarga.status === 403) return <SinPermiso />;
    // No sabemos la categoría de una solicitud que no pudimos cargar: se vuelve al listado que la persona puede ver.
    const listado = usuarioTienePermiso(usuario, 'ver_solicitudes_directas') ? '/solicitudes-directas' : usuarioTienePermiso(usuario, 'ver_solicitudes_indirectas') ? '/solicitudes-indirectas' : '/';
    if (errorCarga.status === 404 || errorCarga.status === 400) {
      return (
        <div className={d.page}>
          {listado !== '/' && <BackLink to={listado}>Solicitudes</BackLink>}
          <RegistroNoEncontrado titulo="Esta solicitud no existe o fue eliminada" texto="Revisa el número o búscala en la lista." volverA={listado} textoVolver={listado === '/' ? 'Ir al inicio' : 'Volver a solicitudes'} />
        </div>
      );
    }
    return (
      <div className={d.page}>
        <ErrorCarga titulo="No se pudo cargar la solicitud." mensaje={errorCarga.message} onReintentar={cargar} />
      </div>
    );
  }
  if (!solicitud) return <CargaDetalle />;

  // Misma regla que EditarSolicitudPage.jsx para elegir el formulario: Directa no histórica = formulario V2 (cuadrícula).
  // Rediseno 2026-12-02: el cuadro de Directas (cuadricula) es la base para las dos categorias; las historicas conservan su vista.
  const usaCuadroGrid = !solicitud.importadoHistorico;
  // En Indirectas puede haber varias cotizaciones: la cuadricula muestra la elegida (va primero) y arriba se listan las demas.
  const cuadroOrdenado = (() => {
    const cc = solicitud.cuadroComparativo;
    if (!cc?.proveedores?.length) return cc;
    const elegido = cc.proveedores.find((pv) => pv.seleccionado) ?? cc.proveedores[0];
    return { ...cc, proveedores: [elegido, ...cc.proveedores.filter((pv) => pv !== elegido)] };
  })();

  const SECCIONES = [
    { key: 'resumen', label: 'Resumen', visible: true },
    { key: 'cuadro', label: 'Cuadro comparativo', visible: solicitud.cuadroComparativo?.items?.length > 0 },
    { key: 'memoria', label: 'Memoria', visible: solicitud.categoria === 'DIRECTA' && (!!solicitud.memoria?.contenidoHtml || solicitud.memoria?.imagenes?.length > 0 || solicitud.memoria?.filas?.length > 0) },
    { key: 'cronograma', label: 'Cronograma', visible: Boolean(solicitud.cronograma) },
    { key: 'documentos', label: 'Documentos', visible: (ARCHIVOS_LABELS.filter(([c]) => solicitud[c]).length + (solicitud.archivosAnexos?.length ?? 0)) > 0, cuenta: ARCHIVOS_LABELS.filter(([c]) => solicitud[c]).length + (solicitud.archivosAnexos?.length ?? 0) },
    { key: 'historial', label: 'Historial de seguimiento', visible: true, cuenta: solicitud.historial?.length ?? 0 },
  ].filter((x) => x.visible);
  const seccionActual = SECCIONES.some((x) => x.key === seccion) ? seccion : 'resumen';

  const archivos = ARCHIVOS_LABELS.filter(([campo]) => solicitud[campo]);
  const anexos = solicitud.archivosAnexos ?? [];

  // `notaContratacion` es un SOLO campo compartido entre DEVOLVER/REVISAR/
  // ANULAR ("el último valor gana", sin saber qué acción lo escribió) -- por
  // eso no se puede decidir si ocultarlo mirando solo el campo. El Jefe
  // Gabriel pidió ocultar el banner SOLO cuando la última de esas 3 fue
  // DEVOLVER y la solicitud ya no está en DEVUELTA (se reenvió). Ojo: NO
  // generalizar a REVISAR/ANULAR -- esas dos deben seguir mostrándose
  // siempre (caso ya documentado en CLAUDE.md, una nota real de Revisar no
  // debe esconderse en solicitudes Completadas). `solicitud.historial`
  // viene ordenado descendente (getById), por eso `.find()` devuelve directo
  // la más reciente de las 3.
  const ultimaAccionNota = solicitud.historial?.find((h) => ['DEVOLVER', 'REVISAR', 'ANULAR'].includes(h.accion))?.accion;
  const ocultarNotaPorReenvio = ultimaAccionNota === 'DEVOLVER' && solicitud.estado !== 'DEVUELTA';

  // ---- "Que sigue": una frase que dice donde esta la solicitud, quien debe moverla y hace cuanto ----
  const dias = solicitud.diasEnPaso;
  const gravedad = dias == null ? null : dias >= 8 ? 'critico' : dias >= 4 ? 'atencion' : 'ok';
  const estadoTexto = ESTADO_LABELS[solicitud.estado] ?? solicitud.estado;
  const enFlujo = solicitud.diasEnPaso != null;
  const porCorregir = ['BORRADOR', 'DEVUELTA', 'EN_REVISION'].includes(solicitud.estado);
  let sigue;
  if (solicitud.estado === 'COMPLETADA') sigue = { tono: 'ok', icono: 'check', titulo: 'Solicitud completada', texto: 'Terminó todo el flujo de aprobación.' };
  else if (solicitud.estado === 'ANULADA') sigue = { tono: 'neutro', icono: 'ban', titulo: 'Solicitud anulada', texto: 'Ya no sigue en el flujo.' };
  else if (porCorregir) sigue = { tono: 'atencion', icono: 'user', titulo: solicitud.estado === 'BORRADOR' ? 'Pendiente de enviar' : 'Pendiente de corrección', texto: `${solicitud.solicitante?.nombre ?? 'El solicitante'} ${solicitud.estado === 'BORRADOR' ? 'todavía no la ha enviado.' : 'debe corregirla y reenviarla.'}` };
  else if (enFlujo) {
    // Rediseno 2026-12-02 (mockup del detalle): "Lleva N días en este paso. Después pasa a …".
    const despues = siguientePasoFlujo(solicitud.categoria, solicitud.estado);
    sigue = {
      tono: gravedad,
      icono: 'clock',
      titulo: `Esperando: ${estadoTexto}`,
      texto: [
        solicitud.enPoderDe?.nombre ? `En poder de ${solicitud.enPoderDe.nombre}.` : solicitud.requiereMiAccion ? null : 'La resuelve quien esté asignado en el frente.',
        dias === 0 ? 'Llegó hoy a este paso.' : `Lleva ${dias} día${dias === 1 ? '' : 's'} en este paso.`,
        despues ? `Después pasa a ${despues}.` : null,
      ].filter(Boolean).join(' '),
    };
  }
  else sigue = null;

  const fechaCorta = (f) => (f ? new Date(`${String(f).slice(0, 10)}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }).replace(/ de /g, ' ') : null);
  const lineaMeta = [
    TIPO_SOLICITUD_LABELS[solicitud.tipo] ?? solicitud.tipo,
    solicitud.tipoContrato ? tipoContratoLabel(solicitud.tipoContrato) : null,
  ].filter(Boolean);
  const pedida = [solicitud.frentesNombres?.length ? solicitud.frentesNombres.join(', ') : null, solicitud.solicitante?.nombre ? `pedida por ${solicitud.solicitante.nombre} el ${fechaCorta(solicitud.fechaSolicitud)}` : null].filter(Boolean);
  const datosResumen = [
    ['Tipo de contrato', solicitud.tipoContrato ? tipoContratoLabel(solicitud.tipoContrato) : null],
    ['Plazo de ejecución', solicitud.plazoEjecucion],
    ['Forma de pago', solicitud.formaPago],
    ['Asunto', solicitud.asunto],
    ['Fecha de la solicitud', fechaCorta(solicitud.fechaSolicitud)],
    ['Contratante', solicitud.contratanteNombre ? `${solicitud.contratanteNombre}${solicitud.contratanteNit ? ` · NIT ${solicitud.contratanteNit}` : ''}` : null],
  ].filter(([, v]) => v);
  const textosLargos = [
    ['Objeto', solicitud.descripcionActividad],
    ['Alcance', solicitud.alcance],
    ['Términos de referencia', solicitud.terminosReferencia],
    ['Condiciones especiales', solicitud.condicionesEspeciales],
  ].filter(([, v]) => v);
  // Tarjeta de costo (mockup del detalle): lo requerido a precio de presupuesto y cuánto se aleja la oferta.
  const requeridoPpto = solicitud.cuadroComparativo?.items?.length ? calcularTotalValorSegunPpto(solicitud.cuadroComparativo.items) : 0;
  const difPpto = requeridoPpto > 0 ? Number(solicitud.valorFinal ?? 0) - requeridoPpto : 0;
  const fechasAprobacion = [
    ['Aprobación del director', solicitud.fechaAprobacionDirector],
    ['Aprobación de Controles (proyección)', solicitud.fechaAprobacionControlesProyeccion],
    ['Aprobación Residente Administrativo', solicitud.fechaAprobacionResidenteAdministrativo],
    ['Firma Gerente de Compras', solicitud.fechaAprobacionGerenteCompras],
  ].filter(([, v]) => v);

  return (
    <div className={d.page}>
      <BackLink to={`/solicitudes-${categoriaSlug(solicitud.categoria)}`}>Solicitudes {categoriaSlug(solicitud.categoria)}</BackLink>

      {solicitud.solicitudPadre && (
        <p className={styles.infoBanner} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <GitMerge size={15} style={{ flexShrink: 0 }} />
          Este otrosí pertenece al contrato base{' '}
          <Link to={`/solicitudes/${solicitud.solicitudPadre.id}`} style={{ fontFamily: 'monospace', fontWeight: 600 }}>
            {solicitud.solicitudPadre.consecutivo}
          </Link>
          .
        </p>
      )}

      <section className={d.hero}>
        <div className={d.heroTop}>
          <div className={d.heroInfo}>
            <div className={d.heroBadges}>
              <Badge variant={CATEGORIA_BADGE_VARIANT[solicitud.categoria]}>{CATEGORIA_LABELS[solicitud.categoria]}</Badge>
              <SolicitudBadge estado={solicitud.estado} />
              {solicitud.importadoHistorico && <HistoricoBadge numeroOtrosi={solicitud.numeroOtrosi} />}
            </div>
            <h1 className={d.consecutivo}>{solicitud.consecutivo ?? 'Borrador'}</h1>
            <p className={d.heroLinea}>
              {lineaMeta.join(' · ')}
              {solicitud.tercero && (
                <>
                  {' · '}
                  <Link to={`/terceros/${solicitud.tercero.id}`}>{solicitud.tercero.razonSocial}</Link>
                </>
              )}
              {pedida.length > 0 && ` · ${pedida.join(' · ')}`}
            </p>
          </div>
          <div className={d.heroDerecha}>
            {solicitud.valorFinal != null && (
              <div className={d.valor}>
                <span className={d.valorEtiqueta}>Valor</span>
                <span className={d.valorNumero}>{formatCurrency(solicitud.valorFinal)}</span>
              </div>
            )}
            <Button type="button" variant="secondary" onClick={handleDescargarDocumento} disabled={descargando != null}>
              <Download size={16} aria-hidden="true" />
              {descargando === 'documento' ? 'Generando…' : solicitud.categoria === 'DIRECTA' ? 'Orden de servicio (PDF)' : 'Documento (Word)'}
            </Button>
          </div>
        </div>

        {/* Franja de "que sigue" con las acciones disponibles a la derecha (rediseno 2026-12-02: antes era una tarjeta aparte). */}
        <div className={`${d.sigue} ${sigue ? d[`sigue_${sigue.tono}`] ?? '' : ''} ${solicitud.requiereMiAccion ? d.sigueMio : ''}`}>
          {sigue && (
            <>
              <span className={d.sigueIcono}>{sigue.icono === 'check' ? <CheckCircle2 size={20} aria-hidden="true" /> : sigue.icono === 'ban' ? <Ban size={20} aria-hidden="true" /> : sigue.icono === 'user' ? <UserRound size={20} aria-hidden="true" /> : <Clock size={20} aria-hidden="true" />}</span>
              <div className={d.sigueTexto}>
                <p className={d.sigueTitulo}>{solicitud.requiereMiAccion ? `Te toca: ${estadoTexto}` : sigue.titulo}</p>
                <p className={d.sigueDetalle}>
                  {sigue.texto}
                </p>
              </div>
            </>
          )}
          <SolicitudActions solicitud={solicitud} usuario={usuario} onChange={cargar} claseEnLinea={d.acciones} />
        </div>

        {solicitud.notaContratacion && !ocultarNotaPorReenvio && (
          <div className={d.nota}>
            <span className={d.notaEtiqueta}>Observación</span>
            <p>{solicitud.notaContratacion}</p>
          </div>
        )}

        {solicitud.conceptoCompras && (
          <div className={`${d.concepto} ${d.conceptoOk}`}>
            <CheckCircle2 size={20} aria-hidden="true" />
            <div className={d.conceptoCuerpo}>
              <p className={d.conceptoTitulo}>OK de Compras</p>
              {solicitud.notaConceptoCompras && <p className={d.conceptoNota}>{solicitud.notaConceptoCompras}</p>}
              <p className={d.conceptoMeta}>{[solicitud.conceptoComprasPor, solicitud.fechaConceptoCompras && new Date(solicitud.fechaConceptoCompras).toLocaleDateString('es-CO')].filter(Boolean).join(' · ')} · Es un visto bueno: la decisión de firmar o devolver es del Gerente de Compras.</p>
            </div>
          </div>
        )}
      </section>

      <EstadoTimeline estadoActual={solicitud.estado} historial={solicitud.historial} importadoHistorico={solicitud.importadoHistorico} numeroOtrosi={solicitud.numeroOtrosi} categoria={solicitud.categoria} concepto={{ valor: solicitud.conceptoCompras, por: solicitud.conceptoComprasPor, nota: solicitud.notaConceptoCompras }} diasEnPaso={solicitud.diasEnPaso} enPoderDe={solicitud.requiereMiAccion ? 'ti' : solicitud.enPoderDe?.nombre} />

      <div className={d.tabs} role="tablist" aria-label="Secciones de la solicitud">
        {SECCIONES.map((x) => (
          <button key={x.key} type="button" role="tab" aria-selected={seccionActual === x.key} className={`${d.tab} ${seccionActual === x.key ? d.tabActive : ''}`} onClick={() => setSeccion(x.key)}>
            {x.label}
            {x.cuenta != null && <span className={d.tabCuenta}>{x.cuenta}</span>}
          </button>
        ))}
      </div>

      {seccionActual === 'resumen' && (
        <div className={d.dosColumnas}>
          <div className={d.columna}>
            <section className={d.tarjeta}>
              <h2 className={d.tarjetaTitulo}>Datos de la solicitud</h2>
              {textosLargos.map(([etiqueta, valor]) => (
                <div key={etiqueta} className={d.datoLargo}>
                  <span>{etiqueta}</span>
                  <p>{valor}</p>
                </div>
              ))}
              {datosResumen.length > 0 && (
                <div className={d.datosGrid}>
                  {datosResumen.map(([etiqueta, valor]) => (
                    <div key={etiqueta} className={d.datoLargo}>
                      <span>{etiqueta}</span>
                      <p>{valor}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {solicitud.tercero && (
              <section className={d.tarjeta}>
                <h2 className={d.tarjetaTitulo}>Contratista</h2>
                <div className={d.contratista}>
                  <span className={d.iniciales} aria-hidden="true">
                    {solicitud.tercero.razonSocial
                      .split(/\s+/)
                      .filter((w) => w.length > 2)
                      .slice(0, 2)
                      .map((w) => w[0])
                      .join('')
                      .toUpperCase()}
                  </span>
                  <span className={d.contratistaTexto}>
                    <Link to={`/terceros/${solicitud.tercero.id}`}>{solicitud.tercero.razonSocial}</Link>
                    <span>NIT {solicitud.tercero.nit}</span>
                  </span>
                </div>
              </section>
            )}

            {/* Un contrato u orden de servicio completados se evalúa (unificación con Evaluaciones, 2026-12-02). */}
            {solicitud.estado === 'COMPLETADA' && ['CONTRATO', 'ORDEN_SERVICIO'].includes(solicitud.tipo) && solicitud.tercero && <DesempenoEvaluaciones solicitudId={solicitud.id} />}

            {solicitud.otrosis?.length > 0 && (
              <section className={d.tarjeta}>
                <h2 className={d.tarjetaTitulo}>Otrosís</h2>
                {solicitud.otrosis.map((o) => (
                  <Link key={o.id} to={`/solicitudes/${o.id}`} className={d.filaOtrosi}>
                    <span className={d.mono}>{o.consecutivo}</span>
                    <SolicitudBadge estado={o.estado} />
                    {o.importadoHistorico && <HistoricoBadge numeroOtrosi={o.numeroOtrosi} />}
                  </Link>
                ))}
              </section>
            )}
          </div>

          <aside className={d.lateral}>
            {solicitud.valorFinal != null && (
              <section className={d.tarjeta}>
                <span className={d.costoEtiqueta}>{requeridoPpto > 0 ? 'Costo total de la oferta' : 'Valor final'}</span>
                <span className={d.costoValor}>{formatCurrency(solicitud.valorFinal)}</span>
                <span className={d.costoLetras}>{solicitud.valorEnLetras ?? numeroALetras(Number(solicitud.valorFinal))}</span>
                {requeridoPpto > 0 && (
                  <dl className={d.costoFilas}>
                    <div>
                      <dt>Requerido a precio ppto.</dt>
                      <dd>{formatCurrency(requeridoPpto)}</dd>
                    </div>
                    <div>
                      <dt>Diferencia</dt>
                      <dd className={difPpto > 0 ? d.costoSube : difPpto < 0 ? d.costoBaja : undefined}>
                        {difPpto > 0 ? '+' : difPpto < 0 ? '−' : ''}{formatCurrency(Math.abs(difPpto))} ({difPpto > 0 ? '+' : difPpto < 0 ? '−' : ''}{Math.abs((difPpto / requeridoPpto) * 100).toLocaleString('es-CO', { maximumFractionDigits: 1 })} %)
                      </dd>
                    </div>
                  </dl>
                )}
                {SECCIONES.some((x) => x.key === 'cuadro') && (
                  <button type="button" className={d.enlace} onClick={() => setSeccion('cuadro')}>
                    Ver cuadro comparativo
                  </button>
                )}
              </section>
            )}

            <section className={d.tarjeta}>
              <h2 className={d.tarjetaTitulo}>Proyecto y solicitante</h2>
              <dl className={d.lista}>
                <div>
                  <dt>Proyecto</dt>
                  <dd>{solicitud.proyectoNombre ?? '—'}</dd>
                </div>
                <div>
                  <dt>Frentes</dt>
                  <dd>{solicitud.frentesNombres?.length > 0 ? solicitud.frentesNombres.join(', ') : '—'}</dd>
                </div>
                {solicitud.etapasUnicas?.length > 0 && (
                  <div>
                    <dt>Etapa</dt>
                    <dd>{solicitud.etapasUnicas.map((e) => `Etapa ${e}`).join(', ')}</dd>
                  </div>
                )}
                {solicitud.consecutivoOrden && (
                  <div>
                    <dt>Consecutivo de la orden</dt>
                    <dd className={d.mono}>{solicitud.consecutivoOrden}</dd>
                  </div>
                )}
                {solicitud.numeroContratoAdpro && (
                  <div>
                    <dt>Número Adpro</dt>
                    <dd className={d.mono}>{solicitud.numeroContratoAdpro}</dd>
                  </div>
                )}
                <div>
                  <dt>Solicitante</dt>
                  <dd>
                    {solicitud.solicitante?.nombre ?? '—'}
                    {solicitud.solicitante?.cargo && <span className={d.ddSub}>{solicitud.solicitante.cargo}</span>}
                    {solicitud.solicitante?.email && <span className={d.ddSub}>{solicitud.solicitante.email}</span>}
                  </dd>
                </div>
                {solicitud.aprobador && (
                  <div>
                    <dt>Director aprobador</dt>
                    <dd>{solicitud.aprobador.nombre}</dd>
                  </div>
                )}
                {fechasAprobacion.map(([etiqueta, f]) => (
                  <div key={etiqueta}>
                    <dt>{etiqueta}</dt>
                    <dd>{fechaCorta(f)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </aside>
        </div>
      )}

      {seccionActual === 'cuadro' && (
        <>
      {/* Directa (formulario V2): el MISMO cuadro del formulario (CuadroComparativoGrid) en solo lectura, para que se vea
          exactamente igual. Indirecta y las históricas se llenan con SolicitudForm/CuadroComparativoBuilder: abajo su vista. */}
      {usaCuadroGrid && solicitud.cuadroComparativo?.items?.length > 0 && (
        <div className={styles.section}>
          {cuadroOrdenado.proveedores?.length > 1 && (() => {
            const norm = normalizarCuadroComparativo(cuadroOrdenado);
            const totales = norm.proveedores.map((pv) => ({ pv, total: calcularTotalesProveedor(norm.items, pv).costoTotal }));
            const minimo = Math.min(...totales.map((t) => t.total));
            return (
              <div className={d.cotizaciones}>
                <span className={d.ayuda}>Cotizaciones recibidas · la tabla muestra la elegida</span>
                <div className={d.cotizacionesLista}>
                  {totales.map(({ pv, total }, i) => (
                    <div key={pv.clientId ?? i} className={`${d.cotizacion} ${i === 0 ? d.cotizacionElegida : ''}`}>
                      <strong>{pv.nombre}</strong>
                      <span className={d.cotizacionValor}>{formatCurrency(total)}</span>
                      <span className={d.ayuda}>{i === 0 ? 'Elegida' : ''}{total === minimo ? `${i === 0 ? ' · ' : ''}la más baja` : `${i === 0 ? ' · ' : ''}+${(((total - minimo) / minimo) * 100).toLocaleString('es-CO', { maximumFractionDigits: 1 })} % sobre la más baja`}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
          <CuadroComparativoGrid
            soloLectura
            value={normalizarCuadroComparativo(cuadroOrdenado)}
            onChange={() => {}}
            nombreProveedor={cuadroOrdenado.proveedores?.[0]?.nombre ?? solicitud.tercero?.razonSocial ?? ''}
            nitProveedor={solicitud.tercero?.nit ?? ''}
            contexto={{
              proyecto: solicitud.proyectoNombre ?? '',
              objeto: solicitud.descripcionActividad ?? '',
              tipoContrato: solicitud.tipoContrato ? tipoContratoLabel(solicitud.tipoContrato) : '',
            }}
            sinAiu={solicitud.tipoContrato === 'TRANSPORTE'}
            puedeAnotar={solicitud.puedeAnotarCuadro}
            onAnotar={async (itemId, texto) => {
              await anotarItemCuadro(solicitud.id, itemId, texto);
              cargar();
            }}
          />
        </div>
      )}
      {!usaCuadroGrid && solicitud.cuadroComparativo?.items?.length > 0 && (
        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>Cuadro Comparativo</h2>

          {/* Mismo diseño que el formulario (CuadroComparativoBuilder.jsx, 2026-11-26: "como el formulario"), en solo
              lectura: mismas tablas, columnas, anchos y orden; las celdas que allá se escriben acá son texto, y las
              calculadas conservan el sombreado de "calculado" (`celdaCalc`). Sin leyenda: aquí nada es editable. */}
          <div className={styles.cuadro}>
            {/* 1. Ítems -- "Pendiente por consumir" (`cantidad`) y "Cantidades reales" (`cantidadReal`) son 2 campos
                INDEPENDIENTES (ver CuadroComparativoBuilder.jsx#calcularValorTotalItem), en 2 tablas igual que el editor. */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)' }}>
              <p style={{ fontSize: 'var(--text-body-size)', fontWeight: 500, margin: 0 }}>Ítems a comparar</p>
              <div className={styles.card} style={{ overflowX: 'auto', overflowY: 'visible' }}>
                <table className={`${styles.table} ${styles.tableEditable}`} style={{ tableLayout: 'fixed' }}>
                  <thead>
                    <tr>
                      <th rowSpan={2} style={{ width: '9%' }}>Código ítem</th>
                      <th rowSpan={2} style={{ width: '8%' }}>Código insumo</th>
                      <th colSpan={2}>Descripción de ítem</th>
                      <th colSpan={4}>Pendiente por consumir</th>
                      <th rowSpan={2} style={{ width: '29%' }}>Observaciones</th>
                    </tr>
                    <tr>
                      <th style={{ width: '13%' }}>Actividad o insumo</th>
                      <th style={{ width: '11%' }}>Alcance</th>
                      <th style={{ width: '6%' }}>Unidad</th>
                      <th style={{ width: '6%' }}>Cantidad</th>
                      <th style={{ width: '9%' }}>VR. Unit</th>
                      <th style={{ width: '9%' }}>V. Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {solicitud.cuadroComparativo.items.map((it) => (
                      <tr key={it.id}>
                        <td>{it.codigoItem}</td>
                        <td>{it.codigoInsumo}</td>
                        <td>{it.actividad}</td>
                        <td>{it.alcance}</td>
                        <td>{it.unidad}</td>
                        <td className={styles.celdaNum}>{it.cantidad}</td>
                        <td className={styles.celdaNum}>{formatCurrency(it.valorUnitarioPendiente)}</td>
                        <td className={`${styles.celdaCalc} ${styles.celdaNum}`}>{formatCurrency(calcularValorTotalPendiente(it))}</td>
                        <td>{it.observaciones}</td>
                      </tr>
                    ))}
                    <tr style={{ fontWeight: 700, background: 'var(--color-surface-sunken)' }}>
                      <td colSpan={5}>TOTAL</td>
                      <td className={styles.celdaNum}>{calcularTotalCantidadPendiente(solicitud.cuadroComparativo.items)}</td>
                      <td></td>
                      <td className={styles.celdaNum}>{formatCurrency(calcularTotalValorPendiente(solicitud.cuadroComparativo.items))}</td>
                      <td></td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Misma tabla con "Cantidades reales" -- la que alimenta el Valor Total de cada proveedor. "V. Total según
                  PPTO" reutiliza el VR. Unit de Pendiente por consumir (calcularValorTotalSegunPpto). */}
              <div className={styles.card} style={{ overflowX: 'auto', overflowY: 'visible' }}>
                <table className={`${styles.table} ${styles.tableEditable}`} style={{ tableLayout: 'fixed' }}>
                  <thead>
                    <tr>
                      <th rowSpan={2} style={{ width: '10%' }}>Código ítem</th>
                      <th rowSpan={2} style={{ width: '9%' }}>Código insumo</th>
                      <th colSpan={2}>Descripción de ítem</th>
                      <th colSpan={3}>Cantidades reales</th>
                      <th rowSpan={2} style={{ width: '31%' }}>Observaciones</th>
                    </tr>
                    <tr>
                      <th style={{ width: '14%' }}>Actividad o insumo</th>
                      <th style={{ width: '12%' }}>Alcance</th>
                      <th style={{ width: '7%' }}>Unidad</th>
                      <th style={{ width: '7%' }}>Cantidad</th>
                      <th style={{ width: '10%' }}>V. Total según PPTO</th>
                    </tr>
                  </thead>
                  <tbody>
                    {solicitud.cuadroComparativo.items.map((it) => (
                      <tr key={it.id}>
                        <td>{it.codigoItem}</td>
                        <td>{it.codigoInsumo}</td>
                        <td>{it.actividad}</td>
                        <td>{it.alcance}</td>
                        <td>{it.unidad}</td>
                        <td className={styles.celdaNum}>{it.cantidadReal}</td>
                        <td className={`${styles.celdaCalc} ${styles.celdaNum}`}>{formatCurrency(calcularValorTotalSegunPpto(it))}</td>
                        <td>{it.observaciones}</td>
                      </tr>
                    ))}
                    <tr style={{ fontWeight: 700, background: 'var(--color-surface-sunken)' }}>
                      <td colSpan={5}>TOTAL</td>
                      <td className={styles.celdaNum}>{calcularTotalCantidadReal(solicitud.cuadroComparativo.items)}</td>
                      <td className={styles.celdaNum}>{formatCurrency(calcularTotalValorSegunPpto(solicitud.cuadroComparativo.items))}</td>
                      <td></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* 2. Comparación -- una tarjeta por proveedor con el Costo Total; clic abre su pestaña. En Directa es una
                sola tarjeta (único proveedor = el contratista), misma pieza visual. */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)' }}>
              <p style={{ fontSize: 'var(--text-body-size)', fontWeight: 500, margin: 0 }}>Comparación</p>
              <div style={{ display: 'flex', gap: 'var(--space-sm)', flexWrap: 'wrap' }}>
                {solicitud.cuadroComparativo.proveedores.map((p) => {
                  const totales = calcularTotalesProveedor(solicitud.cuadroComparativo.items, { ...p, clientId: String(p.id) });
                  const activa = String(p.id) === (ccTab ?? String(solicitud.cuadroComparativo.proveedores[0]?.id));
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setCcTab(String(p.id))}
                      style={{
                        flex: '1 1 200px',
                        textAlign: 'left',
                        cursor: 'pointer',
                        border: p.seleccionado ? '2px solid var(--color-success-ink)' : activa ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-md)',
                        padding: 'var(--space-sm) var(--space-md)',
                        background: p.seleccionado ? 'var(--color-success-surface)' : 'var(--color-surface)',
                        fontFamily: 'inherit',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                        <strong style={{ fontSize: 'var(--text-body-size)' }}>{p.nombre}</strong>
                        {p.seleccionado && <Badge variant="success">Seleccionado</Badge>}
                      </div>
                      <p style={{ margin: '4px 0 0', fontSize: 'var(--text-title-size)', fontWeight: 700, color: 'var(--color-ink)' }}>{formatCurrency(totales.costoTotal)}</p>
                      <p style={{ margin: 0, fontSize: 'var(--text-label-size)', color: 'var(--color-ink-muted)' }}>Subtotal {formatCurrency(totales.subtotal)}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Pestañas por proveedor -- precio por ítem + AIU/IVA del proveedor activo, en el mismo orden que el editor. */}
            {(() => {
              const proveedores = solicitud.cuadroComparativo.proveedores;
              const idActivo = ccTab ?? String(proveedores[0]?.id);
              const proveedorActivo = proveedores.find((p) => String(p.id) === idActivo);
              // TRANSPORTE no lleva IVA ni AIU (2026-11-10): se ocultan Administración/Imprevisto/Utilidad/IVA sobre utilidad.
              const camposAiu = solicitud.tipoContrato === 'TRANSPORTE' ? [] : CAMPOS_AIU;
              if (!proveedorActivo) return null;
              const clientIdActivo = String(proveedorActivo.id);
              // Mismo cálculo que el editor -- calcularTotalesProveedor lee proveedor.clientId (acá el id real, como
              // string) para buscar los precios en item.precios (keyed por id real también).
              const totales = calcularTotalesProveedor(solicitud.cuadroComparativo.items, { ...proveedorActivo, clientId: clientIdActivo });
              const tabStyle = (activo) => ({
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 4px',
                fontSize: 'var(--text-body-size)',
                fontWeight: activo ? 600 : 400,
                color: activo ? 'var(--color-primary)' : 'var(--color-ink-muted)',
                borderBottom: activo ? '2px solid var(--color-primary)' : '2px solid transparent',
                marginBottom: -1,
                whiteSpace: 'nowrap',
              });
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
                  <div style={{ display: 'flex', gap: 'var(--space-md)', borderBottom: '1px solid var(--color-border)', flexWrap: 'wrap' }}>
                    {proveedores.map((p) => (
                      <button key={p.id} type="button" onClick={() => setCcTab(String(p.id))} style={tabStyle(String(p.id) === idActivo)}>
                        {p.nombre}
                      </button>
                    ))}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
                    {/* Nombre y "seleccionado" -- en el editor son un campo y un radio; aquí, texto. */}
                    <div style={{ display: 'flex', gap: 'var(--space-lg)', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                      <div className={styles.infoItem}>
                        <span className={styles.infoLabel}>Nombre del proveedor</span>
                        <span className={styles.infoValue}>{proveedorActivo.nombre}</span>
                      </div>
                      {proveedorActivo.seleccionado && <Badge variant="success">Proveedor seleccionado</Badge>}
                    </div>

                    <div className={styles.card} style={{ overflowX: 'auto', overflowY: 'visible' }}>
                      <table className={`${styles.table} ${styles.tableEditable}`} style={{ tableLayout: 'fixed' }}>
                        <thead>
                          <tr>
                            <th style={{ width: '40%' }}>Ítem</th>
                            <th style={{ width: '18%' }}>Cantidad</th>
                            <th style={{ width: '21%' }}>Valor unitario</th>
                            <th style={{ width: '21%' }}>Valor total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {solicitud.cuadroComparativo.items.map((it) => (
                            <tr key={it.id}>
                              <td>
                                {it.actividad || <em style={{ color: 'var(--color-ink-muted)' }}>Sin actividad</em>}
                                {it.alcance && <><br /><span style={{ fontSize: 'var(--text-label-size)', color: 'var(--color-ink-muted)' }}>{it.alcance}</span></>}
                              </td>
                              {/* Cantidad Real (la que se compra/contrata), no Pendiente por consumir -- coherente con
                                  calcularValorTotalItem (cantidadReal). */}
                              <td className={styles.celdaNum}>{it.cantidadReal || 0} {it.unidad}</td>
                              <td className={styles.celdaNum}>{formatCurrency(it.precios?.[clientIdActivo])}</td>
                              <td className={`${styles.celdaCalc} ${styles.celdaNum}`}>{formatCurrency(calcularValorTotalItem(it, clientIdActivo))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* % de AIU/IVA de ESTE proveedor -- mismos campos (CAMPOS_AIU) y lugar que en el editor. */}
                    {camposAiu.length > 0 && (
                      <div style={{ display: 'flex', gap: 'var(--space-lg)', flexWrap: 'wrap' }}>
                        {camposAiu.map(([campoPct, , label]) => (
                          <div key={campoPct} className={styles.infoItem}>
                            <span className={styles.infoLabel}>{label} (%)</span>
                            <span className={styles.infoValue}>{proveedorActivo[campoPct] ?? 0}%</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-md) var(--space-xl)', padding: 'var(--space-md)', background: 'var(--color-surface-sunken)', borderRadius: 'var(--radius-sm)', fontSize: 'var(--text-data-size)' }}>
                      <span>Subtotal: <strong>{formatCurrency(totales.subtotal)}</strong></span>
                      {camposAiu.map(([campoPct, campoValor, label]) => (
                        <span key={campoPct}>{label}: <strong>{formatCurrency(totales[campoValor])}</strong></span>
                      ))}
                      <span>Costo total: <strong>{formatCurrency(totales.costoTotal)}</strong></span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

        </>
      )}

      {seccionActual === 'memoria' && (
        <>
      {/* Solo para Directas por ahora (mismo alcance que
          SolicitudForm.jsx#categoriaEfectiva) -- normalizarMemoria() le da
          a columnas/filas el mismo `clientId` que ya usan
          calcularValorCalculada/calcularTotalColumna/ImagenAutenticada
          (importados tal cual de MemoriaBuilder.jsx, misma fuente de
          verdad que la vista de edición). */}
      {/* Memoria nueva: tabla pegada desde Excel (HTML ya limpio por el
          backend). Abajo queda el render de las memorias viejas
          (columnas/filas), que ya no se pueden crear. */}
      {solicitud.categoria === 'DIRECTA' && (solicitud.memoria?.contenidoHtml || solicitud.memoria?.imagenes?.length > 0) && (
        <section className={d.tarjeta}>
          <div>
            <h2 className={d.tarjetaTitulo}>Memoria de cantidades</h2>
            <p className={d.ayuda}>La tabla que pegó el solicitante desde Excel, tal cual. Solo Directas.</p>
          </div>
          <MemoriaTablaVista html={solicitud.memoria.contenidoHtml} imagenes={solicitud.memoria.imagenes} />
        </section>
      )}
      {solicitud.categoria === 'DIRECTA' && !solicitud.memoria?.contenidoHtml && !(solicitud.memoria?.imagenes?.length > 0) && solicitud.memoria?.filas?.length > 0 && (() => {
        const { titulo, columnas, filas } = normalizarMemoria(solicitud.memoria);
        const columnasConTotal = columnas.filter((c) => ['ENTERO', 'FLOAT', 'CALCULADA'].includes(c.tipo) && c.mostrarTotal);
        return (
          <section className={d.tarjeta}>
            <h2 className={d.tarjetaTitulo}>Memoria</h2>
            {titulo && <p style={{ margin: 0, fontWeight: 600 }}>{titulo}</p>}
            <div className={styles.card} style={{ overflowX: 'auto' }}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    {columnas.map((c) => (
                      <th key={c.clientId}>{c.nombre}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filas.map((f) => (
                    <tr key={f.clientId}>
                      {columnas.map((c) => (
                        <td key={c.clientId}>
                          {c.tipo === 'IMAGEN' ? (
                            f.valores[c.clientId] ? <ImagenAutenticada url={f.valores[c.clientId]} alt={c.nombre} /> : '—'
                          ) : c.tipo === 'RANGO_FECHAS' ? (
                            `${f.valores[c.clientId]?.inicio || '—'} – ${f.valores[c.clientId]?.fin || '—'}`
                          ) : c.tipo === 'CALCULADA' ? (
                            calcularValorCalculada(f.valores, c)
                          ) : (
                            f.valores[c.clientId] ?? '—'
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                {columnasConTotal.length > 0 && (
                  <tfoot>
                    <tr style={{ fontWeight: 600, background: 'var(--color-surface-sunken)' }}>
                      {columnas.map((c, idx) => (
                        <td key={c.clientId}>{columnasConTotal.includes(c) ? calcularTotalColumna(filas, c) : idx === 0 ? 'TOTAL' : ''}</td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>
        );
      })()}

        </>
      )}

      {seccionActual === 'cronograma' && solicitud.cronograma && (() => {
        const crono = solicitud.cronograma;
        const fases = crono.tieneFases ? crono.fases.map((f) => ({ nombre: f.nombreFase, actividades: f.actividades })) : [{ nombre: null, actividades: crono.actividades ?? [] }];
        const todas = fases.flatMap((f) => f.actividades);
        const t0 = new Date(crono.fechaInicio).getTime();
        const t1 = Math.max(new Date(crono.fechaFin).getTime(), ...todas.map((a) => new Date(a.fechaFin).getTime()), t0 + 86400000);
        const pct = (f) => ((new Date(f).getTime() - t0) / (t1 - t0)) * 100;
        const dias = Math.round((t1 - t0) / 86400000) + 1;
        return (
          <>
            <div className={d.cifras}>
              <div className={d.cifra}><span>Inicio</span><strong>{fechaCorta(crono.fechaInicio)}</strong></div>
              <div className={d.cifra}><span>Fin</span><strong>{fechaCorta(crono.fechaFin)}</strong><em>{dias} días calendario</em></div>
              <div className={d.cifra}><span>Actividades</span><strong>{todas.length}</strong>{crono.tieneFases && <em>en {fases.length} fases</em>}</div>
            </div>
            <section className={d.tarjeta}>
              <div className={d.tarjetaCabeza}>
                <div>
                  <h2 className={d.tarjetaTitulo}>Cronograma</h2>
                  <p className={d.ayuda}>Cada barra es una actividad{crono.tieneFases ? '; las fases agrupan' : ''}.</p>
                </div>
                <Button type="button" variant="secondary" onClick={handleExportarCronograma} disabled={descargando != null}>
                  <Download size={16} aria-hidden="true" />
                  {descargando === 'cronograma' ? 'Generando…' : 'Exportar a Excel'}
                </Button>
              </div>
              <div className={d.gantt}>
                {fases.map((f, i) => (
                  <div key={f.nombre ?? i} className={d.ganttFase}>
                    {f.nombre && <strong className={d.ganttFaseNombre}>{f.nombre}</strong>}
                    {f.actividades.map((a) => (
                      <div key={a.id} className={d.ganttFila}>
                        <span className={d.ganttTexto}>
                          <span>{a.descripcion}</span>
                          <span>
                            {fechaCorta(a.fechaInicio)} – {fechaCorta(a.fechaFin)}
                          </span>
                        </span>
                        <span className={d.ganttPista}>
                          <span style={{ left: `${Math.max(0, pct(a.fechaInicio))}%`, width: `${Math.max(1.5, pct(a.fechaFin) - pct(a.fechaInicio))}%` }} />
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          </>
        );
      })()}

      {seccionActual === 'documentos' && (
        <div className={d.dosColumnas}>
          <section className={`${d.tarjeta} ${d.columna}`}>
            <div className={d.tarjetaCabeza}>
              <div>
                <h2 className={d.tarjetaTitulo}>Documentos de la solicitud</h2>
                <p className={d.ayuda}>Los archivos que pide el formulario.</p>
              </div>
              <span className={d.ayuda}>
                {archivos.length} {archivos.length === 1 ? 'archivo' : 'archivos'}
              </span>
            </div>
            {/* Solo los que se adjuntaron (pedido del usuario, 2026-12-02): los que faltan no se listan. */}
            {archivos.length === 0 && <p className={d.ayuda}>No se adjuntaron archivos.</p>}
            {archivos.map(([campo, label]) => {
              const ruta = solicitud[campo];
              const ext = (String(ruta).split('?')[0].split('.').pop() || '').toUpperCase().slice(0, 4);
              return (
                <div key={campo} className={d.archivo}>
                  <span className={`${d.archivoTipo} ${/XLS|CSV/.test(ext) ? d.archivoXls : ext === 'PDF' ? d.archivoPdf : d.archivoOtro}`}>{ext && ext.length <= 4 && /^[A-Z]+$/.test(ext) ? ext : <Paperclip size={14} aria-hidden="true" />}</span>
                  <span className={d.archivoNombre}>
                    <strong>{label}</strong>
                    {/* Nombre del archivo cuando la ruta lo trae (los de Drive solo traen el id). */}
                    {!String(ruta).includes('/files/drive/') && <span>{decodeURIComponent(String(ruta).split('?')[0].split('/').pop())}</span>}
                  </span>
                  <a href={urlArchivo(ruta)} target="_blank" rel="noreferrer" className={d.enlace}>
                    Descargar
                  </a>
                </div>
              );
            })}
          </section>

          <aside className={d.lateral}>
            <section className={d.tarjeta}>
              <div>
                <h2 className={d.tarjetaTitulo}>Anexos</h2>
                <p className={d.ayuda}>Enlaces que agregó el solicitante.</p>
              </div>
              {anexos.length === 0 && <p className={d.ayuda}>Sin anexos.</p>}
              {anexos.map((a, i) => (
                <a key={i} href={a.url} target="_blank" rel="noreferrer" className={d.archivo}>
                  <span className={`${d.archivoTipo} ${d.archivoOtro}`}>
                    <Link2 size={14} aria-hidden="true" />
                  </span>
                  <span className={d.archivoNombre}>
                    {a.nombre}
                    <span>{detectarPlataforma(a.url)}</span>
                  </span>
                  <ExternalLink size={14} aria-hidden="true" className={d.externo} />
                </a>
              ))}
            </section>
            <section className={d.tarjeta}>
              <h2 className={d.tarjetaTitulo}>Documento generado</h2>
              <p className={d.ayuda}>{solicitud.categoria === 'DIRECTA' ? 'La orden de servicio en PDF' : 'El documento en Word'} se arma con los datos actuales de la solicitud cada vez que lo descargas.</p>
              <Button type="button" variant="secondary" onClick={handleDescargarDocumento} disabled={descargando != null}>
                <Download size={16} aria-hidden="true" />
                {descargando === 'documento' ? 'Generando…' : solicitud.categoria === 'DIRECTA' ? 'Orden de servicio (PDF)' : 'Documento (Word)'}
              </Button>
            </section>
          </aside>
        </div>
      )}

      {seccionActual === 'historial' && <HistorialSeguimiento historial={solicitud.historial} />}
    </div>
  );
}
