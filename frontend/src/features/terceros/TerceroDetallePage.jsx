// Ficha del tercero (rediseno 2026-12-02, mockup "Ficha del tercero"): cabecera con la disponibilidad, franja de cifras, requisitos
// "Para contratar" y solicitudes con este tercero a la izquierda; representante legal, contacto comercial y especialidades a la
// derecha. Los bloques se siguen editando por separado (contacto es de cualquier autenticado; especialidades, hasta 3).
// La debida diligencia NO se gestiona aqui: llega del sync de SharePoint; la ficha solo muestra el estado.
import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { getTercero, updateTercero } from '../../api/terceros.js';
import { listEspecialidades } from '../../api/especialidades.js';
import { BackLink } from '../../components/ui/BackLink.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Field, TextInput } from '../../components/ui/Field.jsx';
import { SolicitudBadge } from '../solicitudes/SolicitudBadge.jsx';
import { TIPO_SOLICITUD_LABELS, CATEGORIA_LABELS, formatCurrency } from '../../utils/solicitudes.js';
import { iniciales } from '../configuracion/usuarioUtils.js';
import p from '../../components/ui/Pagina.module.css';
import r from '../../components/ui/Registro.module.css';
import extra from './Terceros.module.css';
import { DesempenoEvaluaciones } from '../evaluaciones/DesempenoEvaluaciones.jsx';
import { CargaDetalle, ErrorCarga, RegistroNoEncontrado } from '../../components/estados/index.js';

const TIPO_CONTRATO_LABEL = { OBRA: 'Otros Servicios', DISENO: 'Diseño', SERVICIOS: 'Servicios' };

// Datos que el documento de la solicitud necesita del tercero (los mismos 6 que cuenta el Directorio).
const DATOS_REQUERIDOS = [
  ['nit', 'NIT'],
  ['representanteLegal', 'representante legal'],
  ['cedulaRepresentante', 'cédula del representante'],
  ['correoFirma', 'correo de firma'],
  ['direccionRepresentante', 'dirección'],
  ['telefonoRepresentante', 'teléfono'],
];

const CONTACT_FIELDS = ['nit', 'representanteLegal', 'cedulaRepresentante', 'correoFirma', 'direccionRepresentante', 'telefonoRepresentante', 'nombreContacto', 'telefonoContacto', 'correoContacto'];

const CAMPOS_FORM = [
  ['nit', 'NIT', 'text', '900123456-7'],
  ['representanteLegal', 'Representante legal', 'text', 'Nombre completo'],
  ['cedulaRepresentante', 'Cédula del RL', 'text', 'Ej.: 1047123456'],
  ['correoFirma', 'Correo de firma', 'email', 'firma@empresa.com'],
  ['direccionRepresentante', 'Dirección del RL', 'text', 'Calle, número y ciudad'],
  ['telefonoRepresentante', 'Teléfono del RL', 'text', 'Ej.: 300 123 4567'],
  ['nombreContacto', 'Nombre de contacto', 'text', 'Persona de contacto comercial'],
  ['telefonoContacto', 'Teléfono de contacto', 'text', 'Ej.: 300 123 4567'],
  ['correoContacto', 'Correo de contacto', 'email', 'contacto@empresa.com'],
];

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fecha = (f) => new Date(`${String(f).slice(0, 10)}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }).replace(/ de /g, ' ');
const fechaLarga = (f) => new Date(`${String(f).slice(0, 10)}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function millones(valor) {
  if (!valor) return '$ 0';
  const m = valor / 1_000_000;
  return m < 1 ? formatCurrency(valor) : `$ ${m.toLocaleString('es-CO', { maximumFractionDigits: 1 })} M`;
}

function Dato({ label, valor, requerido }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd style={!valor && requerido ? { color: 'var(--color-warning-ink)', fontWeight: 600 } : undefined}>{valor || (requerido ? 'Falta' : '—')}</dd>
    </div>
  );
}

export function TerceroDetallePage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [tercero, setTercero] = useState(null);
  const [catalogo, setCatalogo] = useState([]);
  const [error, setError] = useState(null);
  // Fallo al cargar la ficha: 404 = no existe; cualquier otro = error con Reintentar.
  const [errorCarga, setErrorCarga] = useState(null);

  const [editandoContacto, setEditandoContacto] = useState(false);
  const [contactoForm, setContactoForm] = useState({});
  const [editandoEsp, setEditandoEsp] = useState(false);
  const [espIds, setEspIds] = useState([]);
  const [guardando, setGuardando] = useState(null);

  function cargar() {
    setErrorCarga(null);
    getTercero(id)
      .then((res) => {
        setTercero(res.data);
        setContactoForm(res.data);
        setEspIds(res.data.especialidades.map((e) => e.id));
      })
      .catch((err) => {
        // Sin ficha: pantalla de error o de no encontrado; con la ficha ya en pantalla (recarga tras guardar), aviso arriba.
        setErrorCarga(err);
        setError(err.message);
      });
  }

  useEffect(cargar, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    listEspecialidades().then((res) => setCatalogo(res.data));
  }, []);

  async function guardarContacto(e) {
    e.preventDefault();
    setGuardando('contacto');
    setError(null);
    try {
      const payload = Object.fromEntries(CONTACT_FIELDS.map((f) => [f, contactoForm[f] || null]));
      await updateTercero(id, payload);
      setEditandoContacto(false);
      cargar();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(null);
    }
  }

  async function guardarEspecialidades() {
    setGuardando('esp');
    setError(null);
    try {
      await updateTercero(id, { especialidadIds: espIds });
      setEditandoEsp(false);
      cargar();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(null);
    }
  }

  if (!tercero && errorCarga) {
    if (errorCarga.status === 404 || errorCarga.status === 400) {
      return (
        <div className={p.page}>
          <BackLink to="/terceros">Terceros</BackLink>
          <RegistroNoEncontrado titulo="Este tercero no existe o fue eliminado" texto="Revisa el número o búscalo en la lista." volverA="/terceros" textoVolver="Volver a terceros" />
        </div>
      );
    }
    return (
      <div className={p.page}>
        <ErrorCarga titulo="No se pudo cargar el tercero." mensaje={errorCarga.message} onReintentar={cargar} />
      </div>
    );
  }
  if (!tercero) return <CargaDetalle />;

  // ---- Requisitos para poder contratarlo (misma regla que el selector de contratista de SolicitudForm.jsx) ----
  const datosFaltantes = DATOS_REQUERIDOS.filter(([campo]) => !tercero[campo] || !String(tercero[campo]).trim());
  const diasVenc = tercero.fechaVencimientoSagrilaft ? Math.ceil((new Date(tercero.fechaVencimientoSagrilaft).getTime() - Date.now()) / 86400000) : null;
  const sagrilaftOk = diasVenc === null || diasVenc > 0;
  const requisitos = [
    {
      tono: tercero.aprobadoDebidaDiligencia ? 'ok' : 'falta',
      titulo: 'Debida diligencia',
      detalle: tercero.aprobadoDebidaDiligencia ? 'aprobada en los datos de SharePoint' : 'pendiente: se actualiza con la sincronización de SharePoint',
    },
    { tono: tercero.confidencialidad ? 'ok' : 'falta', titulo: 'Confidencialidad', detalle: tercero.confidencialidad ? 'acuerdo firmado' : 'sin acuerdo de confidencialidad' },
    {
      tono: !sagrilaftOk ? 'falta' : diasVenc !== null && diasVenc <= 30 ? 'aviso' : 'ok',
      titulo: sagrilaftOk ? 'SAGRILAFT vigente' : 'SAGRILAFT vencido',
      detalle: diasVenc === null ? 'sin fecha de vencimiento registrada' : diasVenc <= 0 ? `venció el ${fechaLarga(tercero.fechaVencimientoSagrilaft)}` : `hasta el ${fechaLarga(tercero.fechaVencimientoSagrilaft)}`,
    },
    {
      tono: datosFaltantes.length === 0 ? 'ok' : 'aviso',
      titulo: 'Datos para el documento',
      detalle: datosFaltantes.length === 0 ? 'completos' : `faltan ${datosFaltantes.map(([, l]) => l).join(', ')}`,
    },
  ];
  const disponible = tercero.aprobadoDebidaDiligencia && tercero.confidencialidad && sagrilaftOk;

  const solicitudes = tercero.solicitudes ?? [];
  const contratadas = solicitudes.filter((s) => !['ANULADA', 'BORRADOR'].includes(s.estado));
  const valorTotal = contratadas.reduce((sum, s) => sum + Number(s.valorFinal ?? 0), 0);
  const enCurso = solicitudes.filter((s) => !['COMPLETADA', 'ANULADA', 'BORRADOR'].includes(s.estado));
  const completadas = solicitudes.filter((s) => s.estado === 'COMPLETADA').length;
  const primera = contratadas.map((s) => s.fechaSolicitud).sort()[0];

  function editarContacto() {
    setContactoForm(tercero);
    setEditandoContacto(true);
  }

  const marca = (tono) => (tono === 'ok' ? '✓' : '!');

  return (
    <div className={p.page}>
      <BackLink to="/terceros">Terceros</BackLink>

      <section className={p.cabecera}>
        <span className={`${p.avatar} ${extra.avatarGrande}`} aria-hidden="true">
          {iniciales(tercero.razonSocial)}
        </span>
        <div className={p.cabeceraTexto}>
          <div className={extra.tituloFila}>
            <h1>{tercero.razonSocial}</h1>
            <span className={`${extra.pildora} ${disponible ? extra.pildoraOk : extra.pildoraFalta}`}>{disponible ? 'Disponible para contratar' : 'No disponible para contratar'}</span>
          </div>
          <p>
            NIT {tercero.nit || '—'} · {TIPO_CONTRATO_LABEL[tercero.tipoContrato] ?? tercero.tipoContrato}
            {tercero.especialidades.length > 0 && ` · ${tercero.especialidades.map((e) => e.nombre).join(', ')}`}
          </p>
        </div>
      </section>

      {error && (
        <p className={p.error} role="alert">
          {error}
        </p>
      )}

      <section className={p.kpis} aria-label="Resumen">
        <div className={p.kpi}>
          <span className={p.kpiLabel}>Valor contratado</span>
          <span className={r.cifra}>{millones(valorTotal)}</span>
          <span className={r.kpiNota}>{primera ? `desde ${MESES[new Date(`${String(primera).slice(0, 10)}T12:00:00`).getMonth()]} de ${String(primera).slice(0, 4)}` : 'sin solicitudes todavía'}</span>
        </div>
        <div className={p.kpi}>
          <span className={p.kpiLabel}>Solicitudes</span>
          <span className={`${r.cifra} ${r.cifraChica}`}>{solicitudes.length}</span>
          <span className={r.kpiNota}>{plural(completadas, 'completada', 'completadas')}</span>
        </div>
        <div className={p.kpi}>
          <span className={p.kpiLabel}>En curso</span>
          <span className={`${r.cifra} ${r.cifraChica}`}>{enCurso.length}</span>
          <span className={r.kpiNota}>{millones(enCurso.reduce((sum, s) => sum + Number(s.valorFinal ?? 0), 0))} en el flujo</span>
        </div>
        <div className={p.kpi}>
          <span className={p.kpiLabel}>SAGRILAFT</span>
          <span className={`${r.cifra} ${r.cifraChica}`}>{tercero.fechaVencimientoSagrilaft ? fecha(tercero.fechaVencimientoSagrilaft) : '—'}</span>
          <span className={r.kpiNota} style={diasVenc !== null && diasVenc <= 30 ? { color: `var(--color-${diasVenc <= 0 ? 'danger' : 'warning'}-ink)`, fontWeight: 600 } : undefined}>
            {diasVenc === null ? 'sin fecha registrada' : diasVenc <= 0 ? `vencido hace ${plural(-diasVenc, 'día', 'días')}` : `${diasVenc} días restantes`}
          </span>
        </div>
      </section>

      <div className={p.dosColumnas}>
        <div className={extra.columna}>
          <section className={p.card}>
            <h2 className={p.cardTitle}>Para contratar</h2>
            <div className={extra.requisitosGrid}>
              {requisitos.map((q) => (
                <div key={q.titulo} className={`${extra.reqTile} ${extra[`reqTile_${q.tono}`]}`}>
                  <strong>
                    {marca(q.tono)} {q.titulo}
                  </strong>
                  <span>{q.detalle}</span>
                </div>
              ))}
            </div>
            {datosFaltantes.length > 0 && !editandoContacto && (
              <div>
                <Button type="button" variant="secondary" onClick={editarContacto}>
                  Completar datos
                </Button>
              </div>
            )}
          </section>

          {editandoContacto && (
            <form className={p.card} onSubmit={guardarContacto}>
              <h2 className={p.cardTitle}>Representante legal y contacto</h2>
              <div className={extra.formGrid}>
                {CAMPOS_FORM.map(([campo, label, tipo, ejemplo]) => (
                  <Field key={campo} label={label}>
                    {(a) => <TextInput {...a} type={tipo} placeholder={ejemplo} value={contactoForm[campo] ?? ''} onChange={(e) => setContactoForm({ ...contactoForm, [campo]: e.target.value })} />}
                  </Field>
                ))}
              </div>
              <div className={p.actions}>
                <Button type="button" variant="secondary" onClick={() => setEditandoContacto(false)}>
                  Cancelar
                </Button>
                <Button type="submit" variant="primary" disabled={guardando === 'contacto'}>
                  {guardando === 'contacto' ? 'Guardando…' : 'Guardar'}
                </Button>
              </div>
            </form>
          )}

          <section className={p.lista}>
            <div className={p.listaCabeza}>
              <h2 className={p.listaTitulo}>Solicitudes con este tercero</h2>
              <span className={r.secundario}>Solo las que tu rol puede ver</span>
            </div>
            {solicitudes.length === 0 ? (
              <p className={extra.vacioLista}>Todavía no hay solicitudes con este tercero.</p>
            ) : (
              <div className={p.tableWrap} data-lenis-prevent>
                <table className={p.table}>
                  <thead>
                    <tr>
                      <th>Solicitud</th>
                      <th>Estado</th>
                      <th className={p.num}>Valor</th>
                      <th>Fecha</th>
                    </tr>
                  </thead>
                  <tbody>
                    {solicitudes.map((s) => (
                      <tr key={s.id} className={p.rowLink} onClick={() => navigate(`/solicitudes/${s.id}`)}>
                        <td>
                          <span className={p.dosLineas}>
                            <Link to={`/solicitudes/${s.id}`} className={r.nombre} onClick={(e) => e.stopPropagation()}>
                              {s.consecutivo ?? 'Borrador'}
                            </Link>
                            <span>
                              {TIPO_SOLICITUD_LABELS[s.tipo] ?? s.tipo} · {CATEGORIA_LABELS[s.categoria] ?? s.categoria}
                            </span>
                          </span>
                        </td>
                        <td>
                          <SolicitudBadge estado={s.estado} />
                        </td>
                        <td className={`${p.num} ${p.nowrap} ${p.strong}`}>{s.valorFinal ? formatCurrency(s.valorFinal) : <span className={r.secundario}>—</span>}</td>
                        <td className={p.nowrap}>{fecha(s.fechaSolicitud)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Evaluaciones de contratistas (unificación 2026-12-02): solo para quien ve o registra evaluaciones. */}
          <DesempenoEvaluaciones terceroId={tercero.id} />
        </div>

        <aside className={p.lateral}>
          <section className={p.card}>
            <div className={p.cardHeader}>
              <h2 className={p.cardTitle}>Representante legal</h2>
              {!editandoContacto && (
                <button type="button" className={extra.enlaceBoton} onClick={editarContacto}>
                  Editar
                </button>
              )}
            </div>
            <dl className={p.datosLista}>
              <Dato label="Nombre" valor={tercero.representanteLegal} requerido />
              <Dato label="Cédula" valor={tercero.cedulaRepresentante} requerido />
              <Dato label="Correo para firma" valor={tercero.correoFirma} requerido />
              <Dato label="Dirección" valor={tercero.direccionRepresentante} requerido />
              <Dato label="Teléfono" valor={tercero.telefonoRepresentante} requerido />
            </dl>
          </section>

          <section className={p.card}>
            <h2 className={p.cardTitle}>Contacto comercial</h2>
            <dl className={p.datosLista}>
              <Dato label="Nombre" valor={tercero.nombreContacto} />
              <Dato label="Teléfono" valor={tercero.telefonoContacto} />
              <Dato label="Correo" valor={tercero.correoContacto} />
            </dl>
          </section>

          <section className={p.card}>
            <div className={p.cardHeader}>
              <h2 className={p.cardTitle}>Especialidades</h2>
              <span className={r.secundario}>{editandoEsp ? espIds.length : tercero.especialidades.length} de 3</span>
            </div>
            {editandoEsp ? (
              <>
                {catalogo.length === 0 ? (
                  <p className={r.secundario}>No hay especialidades en el catálogo. Créalas primero desde Terceros → Especialidades.</p>
                ) : (
                  <div className={extra.chips}>
                    {catalogo.map((e) => {
                      const seleccionada = espIds.includes(e.id);
                      const deshabilitada = !seleccionada && espIds.length >= 3;
                      return (
                        <label key={e.id} className={`${extra.chip} ${extra.chipSelectable} ${seleccionada ? extra.chipSelected : ''} ${deshabilitada ? extra.chipDisabled : ''}`}>
                          <input type="checkbox" checked={seleccionada} disabled={deshabilitada} onChange={() => setEspIds((prev) => (seleccionada ? prev.filter((x) => x !== e.id) : [...prev, e.id]))} />
                          {e.nombre}
                        </label>
                      );
                    })}
                  </div>
                )}
                <div className={p.actions}>
                  <Button type="button" variant="secondary" onClick={() => setEditandoEsp(false)}>
                    Cancelar
                  </Button>
                  <Button type="button" variant="primary" onClick={guardarEspecialidades} disabled={guardando === 'esp'}>
                    {guardando === 'esp' ? 'Guardando…' : 'Guardar'}
                  </Button>
                </div>
              </>
            ) : (
              <div className={extra.chips}>
                {tercero.especialidades.map((e) => (
                  <span key={e.id} className={extra.chip}>
                    {e.nombre}
                  </span>
                ))}
                <button
                  type="button"
                  className={extra.agregarChip}
                  onClick={() => {
                    setEspIds(tercero.especialidades.map((e) => e.id));
                    setEditandoEsp(true);
                  }}
                >
                  {tercero.especialidades.length === 0 ? '+ Agregar' : 'Editar'}
                </button>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
