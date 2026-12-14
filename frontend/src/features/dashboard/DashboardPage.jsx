// Inicio (ruta "/", a donde redirige el login). Rediseno 2026-12-02 (mockup "Inicio", mismo esquema que el Inicio de SIGER): saludo con
// lo que espera a la persona, tarjeta del valor en tramite con la distribucion por etapa, columna de resumen (esperan tu accion, por
// corregir, borradores) y dos listas (Esperan tu accion y Solicitudes recientes). Todo viene de `GET /dashboard/resumen`, filtrable
// por categoria (Todas / Directas / Indirectas): Directas e Indirectas siguen siendo mundos separados.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, RotateCcw } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext.jsx';
import { usuarioTienePermiso } from '../../utils/permisos.js';
import { getDashboardResumen } from '../../api/dashboard.js';
import { ACCION_NOMBRES_CORTOS, TIPO_SOLICITUD_LABELS } from '../../utils/solicitudes.js';
import { SolicitudBadge } from '../solicitudes/SolicitudBadge.jsx';
import p from '../../components/ui/Pagina.module.css';
import s from './Inicio.module.css';
import { ResumenEvaluacionesInicio } from '../evaluaciones/ResumenEvaluacionesInicio.jsx';

const FILTROS = [
  { clave: null, label: 'Todas' },
  { clave: 'DIRECTA', label: 'Directas' },
  { clave: 'INDIRECTA', label: 'Indirectas' },
];

// Etapas del flujo agrupadas como en el mockup (barra de distribucion del valor en tramite).
const GRUPOS_ETAPA = [
  { clave: 'aprobacion', label: 'En aprobación', color: 'var(--color-primary)', estados: ['ENVIADA', 'PENDIENTE_DIRECTOR_TECNICO', 'APROBADA_DIRECTOR', 'PENDIENTE_RESIDENTE_ADMINISTRATIVO'] },
  { clave: 'contratos', label: 'Contratos', color: '#6172F3', estados: ['EN_TRAMITE_CONTRATOS', 'CREACION_MINUTA', 'ENVIO_CONTRATO_POLIZAS'] },
  { clave: 'controles', label: 'Controles', color: '#A4BCFD', estados: ['EN_PROYECCION_CONTROLES', 'EN_CONTROLES', 'APROBACION_FINAL'] },
  { clave: 'compras', label: 'Compras', color: '#F79009', estados: ['PENDIENTE_GERENTE_COMPRAS'] },
  { clave: 'corregir', label: 'Por corregir', color: '#F97066', estados: ['DEVUELTA', 'EN_REVISION'] },
];

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// "$ 1.284 M" -- millones de pesos, la escala en la que se piensa un contrato.
function formatoMillones(valor) {
  if (!valor) return '$ 0';
  if (valor < 1_000_000) return `$ ${Math.round(valor).toLocaleString('es-CO')}`;
  const millones = valor / 1_000_000;
  return `$ ${millones.toLocaleString('es-CO', { maximumFractionDigits: millones < 100 ? 1 : 0 })} M`;
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function haceCuanto(dias) {
  if (dias <= 0) return 'hoy';
  if (dias === 1) return 'hace 1 día';
  return `hace ${dias} días`;
}

// Cuanto lleva esperando decide el tono: >=5 dias es urgente, >=2 conviene mirarla.
const tono = (dias) => (dias >= 5 ? 'danger' : dias >= 2 ? 'warning' : 'info');

function fechaCorta(fecha) {
  return new Date(`${String(fecha).slice(0, 10)}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }).replace(/ de /g, ' ');
}

export function DashboardPage() {
  const { usuario } = useAuth();
  const [categoria, setCategoria] = useState(null);
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let vigente = true;
    getDashboardResumen(categoria)
      .then((res) => {
        if (!vigente) return;
        setDatos(res.data);
        setError(null);
      })
      .catch((err) => vigente && setError(err.message));
    return () => {
      vigente = false;
    };
  }, [categoria]);

  // Los enlaces respetan el permiso real: con el filtro activo van a ESA categoria; sin filtro, a la primera permitida.
  const puede = (slug) => usuarioTienePermiso(usuario, slug);
  const verDirectas = puede('ver_solicitudes_directas');
  const verIndirectas = puede('ver_solicitudes_indirectas');
  const linkVer =
    categoria === 'DIRECTA' ? (verDirectas ? '/solicitudes-directas' : null)
      : categoria === 'INDIRECTA' ? (verIndirectas ? '/solicitudes-indirectas' : null)
        : verDirectas ? '/solicitudes-directas' : verIndirectas ? '/solicitudes-indirectas' : null;
  const mostrarFiltro = verDirectas && verIndirectas;

  const hoy = new Date();
  const fecha = hoy.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
  const primerNombre = (usuario?.nombre ?? '').split(' ')[0];

  const kpis = datos?.kpis;
  const nAccion = datos?.atencion.total ?? 0;
  const nCorregir = datos?.porCorregir.total ?? 0;
  const frase = !datos
    ? 'Cargando tu bandeja…'
    : nAccion > 0
      ? `${plural(nAccion, 'solicitud espera', 'solicitudes esperan')} tu acción${nCorregir > 0 ? ` y ${plural(nCorregir, 'tuya está', 'tuyas están')} por corregir` : ''}`
      : nCorregir > 0
        ? `${plural(nCorregir, 'solicitud tuya está', 'solicitudes tuyas están')} por corregir`
        : 'Estás al día: nada espera tu acción';

  const etapas = Object.fromEntries((datos?.porEtapa ?? []).map((e) => [e.estado, e.total]));
  const grupos = GRUPOS_ETAPA.map((g) => ({ ...g, total: g.estados.reduce((suma, e) => suma + (etapas[e] ?? 0), 0) })).filter((g) => g.total > 0);
  const deltaMes = kpis ? kpis.completadasMes - kpis.completadasMesAnterior : 0;
  const mesAnterior = MESES[(hoy.getMonth() + 11) % 12];
  const masAntigua = datos?.atencion.items[0]?.diasEsperando;
  const Envoltura = ({ to, className, children }) => (to ? <Link to={to} className={className}>{children}</Link> : <div className={className}>{children}</div>);

  return (
    <div className={p.page}>
      <div className={p.header}>
        <div className={s.saludo}>
          <h1>Hola, {primerNombre || 'bienvenido'}</h1>
          <p>
            <span className={s.fecha}>{fecha}</span> · {frase}
          </p>
        </div>
        {mostrarFiltro && (
          <div className={s.segmento} role="tablist" aria-label="Categoría de solicitudes">
            {FILTROS.map((f) => (
              <button key={f.label} type="button" role="tab" aria-selected={categoria === f.clave} className={s.segmentoBoton} onClick={() => setCategoria(f.clave)}>
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <p className={p.error} role="alert">
          {error}
        </p>
      )}

      {datos && (
        <>
          <div className={s.fila}>
            <section className={`${s.tarjeta} ${s.puntaje}`}>
              <div className={s.puntajeCabeza}>
                <span>Valor en trámite · {plural(kpis.activas, 'solicitud', 'solicitudes')} en el flujo</span>
                {!categoria && (
                  <span className={s.pildora}>
                    {kpis.activasPorCategoria.DIRECTA} directas · {kpis.activasPorCategoria.INDIRECTA} indirectas
                  </span>
                )}
              </div>
              <div className={s.puntajeValor}>
                <strong>{formatoMillones(kpis.valorEnTramite)}</strong>
                <span>pesos, valor final de las solicitudes en el flujo</span>
              </div>
              {grupos.length > 0 && (
                <>
                  <div className={s.distribucion} role="img" aria-label={`Por etapa: ${grupos.map((g) => `${g.label} ${g.total}`).join(', ')}`}>
                    {grupos.map((g) => (
                      <span key={g.clave} style={{ flex: g.total, background: g.color }} />
                    ))}
                  </div>
                  <div className={s.leyenda}>
                    {grupos.map((g) => (
                      <span key={g.clave}>
                        <span className={s.cuadro} style={{ background: g.color }} />
                        {g.label} <strong>{g.total}</strong>
                      </span>
                    ))}
                  </div>
                </>
              )}
              <div className={s.pie}>
                <div>
                  <small>Completadas este mes</small>
                  <b>
                    {kpis.completadasMes}{' '}
                    <span className={deltaMes > 0 ? s.deltaSube : s.deltaNeutro}>{deltaMes === 0 ? `igual que ${mesAnterior}` : `${deltaMes > 0 ? '+' : '−'}${Math.abs(deltaMes)} vs. ${mesAnterior}`}</span>
                  </b>
                </div>
                {linkVer && <Link to={linkVer}>Ver solicitudes</Link>}
              </div>
            </section>

            <section aria-label="Resumen" className={`${s.tarjeta} ${s.resumen}`}>
              <Envoltura to={nAccion > 0 ? linkVer : null} className={s.resumenItem}>
                <span>
                  <small>Esperan tu acción</small>
                  <b>{nAccion}</b>
                </span>
                {nAccion > 0 && masAntigua != null && (
                  <span className={`${s.resumenNota} ${masAntigua >= 5 ? s.resumenNotaRoja : ''}`}>
                    la más antigua
                    <br />
                    lleva {plural(masAntigua, 'día', 'días')}
                  </span>
                )}
              </Envoltura>
              <Envoltura to={nCorregir > 0 ? `/solicitudes/${datos.porCorregir.items[0].id}` : null} className={s.resumenItem}>
                <span>
                  <small>Tuyas por corregir</small>
                  <b>{nCorregir}</b>
                </span>
                {nCorregir > 0 && <span className={s.resumenNota}>devueltas o<br />en revisión</span>}
              </Envoltura>
              <Envoltura to={kpis.borradores > 0 ? linkVer : null} className={s.resumenItem}>
                <span>
                  <small>Tus borradores</small>
                  <b>{kpis.borradores}</b>
                </span>
                {kpis.borradores > 0 && <span className={s.resumenNota}>sin enviar</span>}
              </Envoltura>
            </section>
          </div>

          <div className={s.filaListas}>
            <section className={`${s.tarjeta} ${s.lista}`}>
              <div className={s.listaCabeza}>
                <h2>Esperan tu acción</h2>
                {linkVer && nAccion + nCorregir > 0 && <Link to={linkVer}>Ver todas</Link>}
              </div>
              {nAccion + nCorregir === 0 && <p className={s.vacio}>Estás al día: no tienes solicitudes esperando tu acción ni tuyas por corregir.</p>}
              {datos.atencion.items.map((item) => (
                <Link key={item.id} to={`/solicitudes/${item.id}`} className={s.fila_}>
                  <span className={`${s.icono} ${s[`tono_${tono(item.diasEsperando)}`]}`}>
                    <Clock size={16} strokeWidth={1.8} aria-hidden="true" />
                  </span>
                  <span className={s.texto}>
                    <span>{item.contratista ?? item.consecutivo ?? 'Borrador'}</span>
                    <span>
                      {item.consecutivo ?? 'Borrador'} · {TIPO_SOLICITUD_LABELS[item.tipo] ?? item.tipo} · {item.accion === 'CONCEPTO_COMPRAS_OK' ? 'concepto de Compras' : (ACCION_NOMBRES_CORTOS[item.accion] ?? item.accion).toLowerCase()}
                    </span>
                  </span>
                  <span className={s.derecha}>
                    <span className={s.valor}>{item.valorFinal != null ? formatoMillones(item.valorFinal) : '—'}</span>
                    <span className={s[`dias_${tono(item.diasEsperando)}`]}>{haceCuanto(item.diasEsperando)}</span>
                  </span>
                </Link>
              ))}
              {datos.porCorregir.items.map((item) => (
                <Link key={item.id} to={`/solicitudes/${item.id}`} className={s.fila_}>
                  <span className={`${s.icono} ${s.tono_danger}`}>
                    <RotateCcw size={16} strokeWidth={1.8} aria-hidden="true" />
                  </span>
                  <span className={s.texto}>
                    <span>{item.contratista ?? item.consecutivo ?? 'Borrador'}</span>
                    <span>{item.nota ? `“${item.nota}”` : `${item.consecutivo ?? 'Borrador'} · por corregir`}</span>
                  </span>
                  <span className={s.derecha}>
                    <SolicitudBadge estado={item.estado} />
                  </span>
                </Link>
              ))}
            </section>

            <section className={`${s.tarjeta} ${s.lista}`}>
              <div className={s.listaCabeza}>
                <h2>Solicitudes recientes</h2>
                {linkVer && datos.recientes.length > 0 && <Link to={linkVer}>Ver todas</Link>}
              </div>
              {datos.recientes.length === 0 && <p className={s.vacio}>Todavía no hay solicitudes.</p>}
              {datos.recientes.map((r) => (
                <Link key={r.id} to={`/solicitudes/${r.id}`} className={`${s.fila_} ${s.reciente}`}>
                  <span className={s.texto}>
                    <span>{r.terceroRazonSocial ?? 'Sin contratista'}</span>
                    <span>
                      {r.consecutivo ?? 'Borrador'} · {TIPO_SOLICITUD_LABELS[r.tipo] ?? r.tipo}
                      {r.frentesNombres[0] ? ` · ${r.frentesNombres[0]}` : ''} · {fechaCorta(r.fechaSolicitud)}
                    </span>
                  </span>
                  <span className={s.derecha}>
                    <SolicitudBadge estado={r.estado} />
                  </span>
                </Link>
              ))}
            </section>
          </div>

          {/* Evaluaciones de contratistas (unificación 2026-12-02): solo para quien las ve o registra. */}
          <ResumenEvaluacionesInicio />
        </>
      )}
    </div>
  );
}
