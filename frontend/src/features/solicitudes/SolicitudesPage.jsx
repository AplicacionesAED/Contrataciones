// Bandeja de solicitudes de UNA categoria (Directas o Indirectas, cada una con su entrada en el menu). Rediseno 2026-12-02 (mockup
// "Solicitudes", mismo patron de lista que SIGER y Evaluaciones): franja de cifras y tarjeta "Registro" con vistas, buscador,
// selectores, "Mas filtros", tabla ordenable y pie con el total. Lo de siempre se conserva:
//  - Vistas con contador: "Requieren tu accion", "En tramite", "Por corregir", "Borradores", "Completadas", "Anuladas", "Todas".
//  - Cada fila dice en que ETAPA va, EN PODER DE QUIEN esta y HACE CUANTOS DIAS no se mueve (>=4 dias atencion, >=8 critico). Los
//    datos los calcula el backend (solicitud.service.js#list).
//  - Las que le tocan al usuario salen primero, las mas antiguas arriba. Exportar a CSV lo que se esta viendo.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, Search, SlidersHorizontal } from 'lucide-react';
import { listSolicitudes } from '../../api/solicitudes.js';
import { listProyectos } from '../../api/proyectos.js';
import { listFrentes } from '../../api/frentes.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { usuarioTienePermiso } from '../../utils/permisos.js';
import { TIPO_SOLICITUD_LABELS, ESTADO_LABELS, formatCurrency, formatearMiles, soloDigitos, categoriaSlug } from '../../utils/solicitudes.js';
import { descargarCsv } from '../configuracion/usuarioUtils.js';
import { SolicitudBadge } from './SolicitudBadge.jsx';
import { HistoricoBadge } from './HistoricoBadge.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Field, TextInput, Select } from '../../components/ui/Field.jsx';
import { Tabs } from '../../components/ui/Tabs.jsx';
import { FilasEsqueleto } from '../../components/ui/Estados.jsx';
import { ErrorCarga, FilaEstado, VacioSinDatos, VacioSinResultados } from '../../components/estados/index.js';
import { SortHeader } from '../../components/ui/SortHeader.jsx';
import { useSortableTable, ariaSort } from '../../hooks/useSortableTable.js';
import { usePersistentState } from '../../hooks/usePersistentState.js';
import p from '../../components/ui/Pagina.module.css';
import r from '../../components/ui/Registro.module.css';
import b from './Bandeja.module.css';

const PAGE_SIZE = 20;
const COLUMNAS = 6;

const ESTADOS_EN_TRAMITE = [
  'ENVIADA', 'PENDIENTE_DIRECTOR_TECNICO', 'APROBADA_DIRECTOR', 'PENDIENTE_RESIDENTE_ADMINISTRATIVO', 'EN_PROYECCION_CONTROLES',
  'EN_TRAMITE_CONTRATOS', 'CREACION_MINUTA', 'ENVIO_CONTRATO_POLIZAS', 'EN_CONTROLES', 'APROBACION_FINAL', 'PENDIENTE_GERENTE_COMPRAS',
];
const ESTADOS_POR_CORREGIR = ['BORRADOR', 'DEVUELTA', 'EN_REVISION'];

// Grupo de cada etapa para el resumen de "Detenidas" (mismo agrupado que la barra del Inicio).
const GRUPO_ETAPA = {
  ENVIADA: 'Aprobación', PENDIENTE_DIRECTOR_TECNICO: 'Aprobación', APROBADA_DIRECTOR: 'Aprobación', PENDIENTE_RESIDENTE_ADMINISTRATIVO: 'Aprobación',
  EN_TRAMITE_CONTRATOS: 'Contratos', CREACION_MINUTA: 'Contratos', ENVIO_CONTRATO_POLIZAS: 'Contratos',
  EN_PROYECCION_CONTROLES: 'Controles', EN_CONTROLES: 'Controles', APROBACION_FINAL: 'Controles',
  PENDIENTE_GERENTE_COMPRAS: 'Compras',
};

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const gravedad = (dias) => (dias == null ? null : dias >= 8 ? 'critico' : dias >= 4 ? 'atencion' : 'ok');
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function millones(valor) {
  if (!valor) return '$ 0';
  const m = valor / 1_000_000;
  return m < 1 ? formatCurrency(valor) : `$ ${m.toLocaleString('es-CO', { maximumFractionDigits: m < 100 ? 1 : 0 })} M`;
}

const fechaCorta = (f) => new Date(`${String(f).slice(0, 10)}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }).replace(/ de /g, ' ');

export function SolicitudesPage({ categoria }) {
  const navigate = useNavigate();
  const { usuario } = useAuth();
  const slug = categoriaSlug(categoria);
  const canCrear = usuarioTienePermiso(usuario, `crear_solicitudes_${slug}`);

  const [solicitudes, setSolicitudes] = useState([]);
  const [proyectos, setProyectos] = useState([]);
  const [frentes, setFrentes] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  const [vista, setVista] = useState(null); // null = aun sin elegir (se decide al cargar)
  const [busqueda, setBusqueda] = usePersistentState(`solicitudes-list:busqueda:${slug}`, '');
  const [filtroTipo, setFiltroTipo] = useState('');
  const [filtroProyecto, setFiltroProyecto] = useState('');
  const [filtroFrente, setFiltroFrente] = useState('');
  const [filtroFechaDesde, setFiltroFechaDesde] = useState('');
  const [filtroFechaHasta, setFiltroFechaHasta] = useState('');
  const [filtroValorMin, setFiltroValorMin] = useState('');
  const [filtroValorMax, setFiltroValorMax] = useState('');
  const [masAbierto, setMasAbierto] = useState(false);
  const [page, setPage] = useState(1);
  // Sube con "Reintentar" para volver a pedir la lista.
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    listProyectos().then((res) => setProyectos(res.data)).catch(() => setProyectos([]));
    listFrentes().then((res) => setFrentes(res.data)).catch(() => setFrentes([]));
  }, []);

  useEffect(() => {
    setCargando(true);
    setVista(null);
    setError(null);
    listSolicitudes({ categoria, tipo: filtroTipo, proyectoId: filtroProyecto, frenteId: filtroFrente, fechaDesde: filtroFechaDesde, fechaHasta: filtroFechaHasta })
      .then((res) => setSolicitudes(res.data))
      .catch((err) => {
        // La lista no se pudo cargar: se muestra el error con Reintentar en lugar de filas viejas.
        setSolicitudes([]);
        setError(err.message);
      })
      .finally(() => setCargando(false));
  }, [categoria, filtroTipo, filtroProyecto, filtroFrente, filtroFechaDesde, filtroFechaHasta, intento]);

  const miId = Number(usuario?.id);
  const esMiaPorCorregir = (s) => ESTADOS_POR_CORREGIR.includes(s.estado) && s.solicitanteId === miId;
  const VISTAS = useMemo(
    () => [
      { key: 'mias', label: 'Requieren tu acción', test: (s) => s.requiereMiAccion || esMiaPorCorregir(s) },
      { key: 'tramite', label: 'En trámite', test: (s) => ESTADOS_EN_TRAMITE.includes(s.estado) },
      { key: 'corregir', label: 'Por corregir', test: (s) => ['DEVUELTA', 'EN_REVISION'].includes(s.estado) },
      { key: 'borrador', label: 'Borradores', test: (s) => s.estado === 'BORRADOR' },
      { key: 'completadas', label: 'Completadas', test: (s) => s.estado === 'COMPLETADA' },
      { key: 'anuladas', label: 'Anuladas', test: (s) => s.estado === 'ANULADA' },
      { key: 'todas', label: 'Todas', test: () => true },
    ],
    [miId] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Al cargar, abre en "Requieren tu accion" si hay algo; si no, en "Todas".
  useEffect(() => {
    if (vista === null && !cargando) setVista(solicitudes.some((s) => s.requiereMiAccion || esMiaPorCorregir(s)) ? 'mias' : 'todas');
  }, [cargando, solicitudes, vista]); // eslint-disable-line react-hooks/exhaustive-deps

  const conteos = useMemo(() => Object.fromEntries(VISTAS.map((v) => [v.key, solicitudes.filter(v.test).length])), [VISTAS, solicitudes]);
  const vistaActual = VISTAS.find((v) => v.key === vista) ?? VISTAS[VISTAS.length - 1];

  const nombreFrente = useMemo(() => new Map(frentes.map((f) => [f.id, f.nombre])), [frentes]);
  const frentesFiltrados = filtroProyecto ? frentes.filter((f) => String(f.proyecto_id) === String(filtroProyecto)) : frentes;

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return solicitudes.filter((s) => {
      if (!vistaActual.test(s)) return false;
      if (q) {
        const match = (s.consecutivo ?? 'borrador').toLowerCase().includes(q) || (s.tercero?.razonSocial ?? '').toLowerCase().includes(q) || (s.tercero?.nit ?? '').toLowerCase().includes(q) || (s.solicitante?.nombre ?? '').toLowerCase().includes(q);
        if (!match) return false;
      }
      if (filtroValorMin && s.valorFinal != null && Number(s.valorFinal) < Number(filtroValorMin)) return false;
      if (filtroValorMax && s.valorFinal != null && Number(s.valorFinal) > Number(filtroValorMax)) return false;
      return true;
    });
  }, [solicitudes, vistaActual, busqueda, filtroValorMin, filtroValorMax]);

  const valueGetters = useMemo(
    () => ({
      consecutivo: (s) => s.consecutivo ?? '',
      tercero: (s) => s.tercero?.razonSocial ?? '',
      valorFinal: (s) => Number(s.valorFinal ?? 0),
      etapa: (s) => ESTADO_LABELS[s.estado] ?? s.estado,
      dias: (s) => s.diasEnPaso,
      solicitante: (s) => s.solicitante?.nombre ?? '',
    }),
    []
  );
  const { sortedRows, sort, toggleSort } = useSortableTable(filtradas, valueGetters);

  // Sin orden elegido: las que te tocan primero y, dentro de cada grupo, las mas antiguas en su paso arriba.
  const ordenadas = useMemo(() => {
    if (sort.key) return sortedRows;
    return [...sortedRows].sort((a, c) => {
      const ta = a.requiereMiAccion ? 0 : 1;
      const tc = c.requiereMiAccion ? 0 : 1;
      if (ta !== tc) return ta - tc;
      return (c.diasEnPaso ?? -1) - (a.diasEnPaso ?? -1);
    });
  }, [sortedRows, sort.key]);

  const pagina = ordenadas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const paginas = Math.max(1, Math.ceil(ordenadas.length / PAGE_SIZE));
  const activosMas = [filtroFrente, filtroFechaDesde, filtroFechaHasta, filtroValorMin, filtroValorMax].filter(Boolean).length;
  const hayFiltros = Boolean(busqueda || filtroTipo || filtroProyecto || activosMas);

  // Franja de cifras (sobre toda la categoria, no sobre la vista).
  const cifras = useMemo(() => {
    const mias = solicitudes.filter((s) => s.requiereMiAccion || esMiaPorCorregir(s));
    const teTocan = mias.filter((s) => s.requiereMiAccion);
    const enTramite = solicitudes.filter((s) => ESTADOS_EN_TRAMITE.includes(s.estado));
    const detenidas = enTramite.filter((s) => (s.diasEnPaso ?? 0) >= 8);
    const porGrupo = {};
    detenidas.forEach((s) => {
      const g = GRUPO_ETAPA[s.estado] ?? 'Otras';
      porGrupo[g] = (porGrupo[g] ?? 0) + 1;
    });
    const hoy = new Date();
    const inicioMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    const inicioAnterior = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
    const completadas = solicitudes.filter((s) => s.estado === 'COMPLETADA' && s.actualizadoEn);
    const mes = completadas.filter((s) => new Date(s.actualizadoEn) >= inicioMes).length;
    const anterior = completadas.filter((s) => new Date(s.actualizadoEn) >= inicioAnterior && new Date(s.actualizadoEn) < inicioMes).length;
    return {
      mias: mias.length,
      teTocan: teTocan.length,
      masAntigua: teTocan.reduce((max, s) => Math.max(max, s.diasEnPaso ?? 0), 0),
      enTramite: enTramite.length,
      valorTramite: enTramite.reduce((suma, s) => suma + Number(s.valorFinal ?? 0), 0),
      detenidas: detenidas.length,
      detenidasDetalle: Object.entries(porGrupo).map(([g, n]) => `${n} en ${g}`).join(' · '),
      mes,
      delta: mes - anterior,
      mesActual: MESES[hoy.getMonth()],
      mesAnterior: MESES[(hoy.getMonth() + 11) % 12],
    };
  }, [solicitudes]); // eslint-disable-line react-hooks/exhaustive-deps

  function limpiar() {
    setBusqueda('');
    setFiltroTipo('');
    setFiltroProyecto('');
    setFiltroFrente('');
    setFiltroFechaDesde('');
    setFiltroFechaHasta('');
    setFiltroValorMin('');
    setFiltroValorMax('');
    setPage(1);
  }

  function exportar() {
    const filas = ordenadas.map((s) => [
      s.consecutivo ?? 'Borrador',
      TIPO_SOLICITUD_LABELS[s.tipo] ?? s.tipo,
      s.tercero?.razonSocial ?? '',
      s.tercero?.nit ?? '',
      s.valorFinal ?? '',
      ESTADO_LABELS[s.estado] ?? s.estado,
      s.enPoderDe?.nombre ?? '',
      s.diasEnPaso ?? '',
      s.solicitante?.nombre ?? '',
      new Date(s.fechaSolicitud).toLocaleDateString('es-CO'),
    ]);
    descargarCsv(`solicitudes-${slug}.csv`, [['Consecutivo', 'Tipo', 'Contratista', 'NIT', 'Valor', 'Etapa', 'En poder de', 'Días en el paso', 'Solicitante', 'Fecha'], ...filas]);
  }

  const cambiar = (setter) => (e) => {
    setter(e.target.value);
    setPage(1);
  };

  return (
    <div className={p.page}>
      <div className={p.header}>
        <div className={p.headerText}>
          <h1 className={p.title}>Solicitudes {slug}</h1>
          <p className={p.subtitle}>
            {categoria === 'DIRECTA' ? 'Órdenes de servicio, contratos y otrosís de obra' : 'Contratos, órdenes de servicio y otrosís de servicios y diseño'}, desde que se piden hasta que se aprueban.
          </p>
        </div>
        <div className={p.actions}>
          {canCrear && (
            <Button type="button" variant="secondary" onClick={() => navigate(`/solicitudes-${slug}/importar-historico`)}>
              Importar histórico
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={exportar} disabled={ordenadas.length === 0}>
            <Download size={16} aria-hidden="true" /> Exportar CSV
          </Button>
        </div>
      </div>

      <section className={p.kpis} aria-label="Resumen">
        <div className={p.kpi}>
          <span className={p.kpiLabel}>Requieren tu acción</span>
          <span className={r.cifra} style={cifras.mias > 0 ? { color: 'var(--color-danger-ink)' } : undefined}>
            {cargando ? '—' : cifras.mias}
          </span>
          <span className={r.kpiNota}>{cifras.teTocan > 0 ? `la más antigua lleva ${plural(cifras.masAntigua, 'día', 'días')}` : cifras.mias > 0 ? `${plural(cifras.mias, 'tuya', 'tuyas')} por corregir o enviar` : 'nada te espera'}</span>
        </div>
        <div className={p.kpi}>
          <span className={p.kpiLabel}>En trámite</span>
          <span className={`${r.cifra} ${r.cifraChica}`}>{cargando ? '—' : cifras.enTramite}</span>
          <span className={r.kpiNota}>{millones(cifras.valorTramite)} en el flujo</span>
        </div>
        <div className={p.kpi}>
          <span className={p.kpiLabel}>Detenidas</span>
          <span className={r.cifraPildora}>
            <span className={`${b.pildora} ${cifras.detenidas > 0 ? b.pildoraAtencion : ''}`}>{cifras.detenidas > 0 ? `${cifras.detenidas} con 8 días o más` : 'Ninguna'}</span>
          </span>
          <span className={r.kpiNota}>{cifras.detenidasDetalle || 'todas se mueven a tiempo'}</span>
        </div>
        <div className={p.kpi}>
          <span className={p.kpiLabel}>Completadas en {cifras.mesActual}</span>
          <span className={`${r.cifra} ${r.cifraChica}`}>{cargando ? '—' : cifras.mes}</span>
          <span className={r.kpiNota} style={cifras.delta > 0 ? { color: 'var(--color-success-ink)', fontWeight: 600 } : undefined}>
            {cifras.delta === 0 ? `igual que ${cifras.mesAnterior}` : `${cifras.delta > 0 ? '+' : '−'}${Math.abs(cifras.delta)} frente a ${cifras.mesAnterior}`}
          </span>
        </div>
      </section>

      <section className={p.lista}>
        <div className={p.listaCabeza}>
          <h2 className={p.listaTitulo}>Registro</h2>
          <Tabs
            ariaLabel="Vistas de solicitudes"
            value={vistaActual.key}
            onChange={(k) => {
              setVista(k);
              setPage(1);
            }}
            tabs={VISTAS.map((v) => ({ key: v.key, label: v.label, badge: cargando ? null : conteos[v.key] }))}
          />
        </div>

        <div className={r.herramientas}>
          <label className={r.buscador}>
            <Search size={16} aria-hidden="true" />
            <input type="search" aria-label="Buscar solicitudes" placeholder="Consecutivo, contratista, NIT o solicitante" value={busqueda} onChange={cambiar(setBusqueda)} />
          </label>
          <select className={r.selector} aria-label="Tipo" value={filtroTipo} onChange={cambiar(setFiltroTipo)}>
            <option value="">Tipo: Todos</option>
            {Object.entries(TIPO_SOLICITUD_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                Tipo: {l}
              </option>
            ))}
          </select>
          <select
            className={r.selector}
            aria-label="Proyecto"
            value={filtroProyecto}
            onChange={(e) => {
              setFiltroProyecto(e.target.value);
              setFiltroFrente('');
              setPage(1);
            }}
          >
            <option value="">Proyecto: Todos</option>
            {proyectos.map((pr) => (
              <option key={pr.id} value={pr.id}>
                Proyecto: {pr.nombre}
              </option>
            ))}
          </select>
          <button type="button" className={r.boton} aria-expanded={masAbierto} onClick={() => setMasAbierto((v) => !v)}>
            <SlidersHorizontal size={15} aria-hidden="true" /> Más filtros{activosMas > 0 && <span className={r.contador}>{activosMas}</span>}
          </button>
          {hayFiltros && (
            <button type="button" className={r.limpiar} onClick={limpiar}>
              Limpiar filtros
            </button>
          )}
        </div>
        {masAbierto && (
          <div className={r.masFiltros}>
            <Field label="Frente">
              {(a) => (
                <Select {...a} value={filtroFrente} onChange={cambiar(setFiltroFrente)} disabled={frentesFiltrados.length === 0}>
                  <option value="">Todos</option>
                  {frentesFiltrados.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nombre}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Fecha desde">{(a) => <TextInput {...a} type="date" value={filtroFechaDesde} onChange={cambiar(setFiltroFechaDesde)} />}</Field>
            <Field label="Fecha hasta">{(a) => <TextInput {...a} type="date" value={filtroFechaHasta} min={filtroFechaDesde || undefined} onChange={cambiar(setFiltroFechaHasta)} />}</Field>
            {/* Dinero: nunca type="number" (ver CuadroComparativoBuilder.jsx#"Valor unitario") -- texto + soloDigitos/formatearMiles. */}
            <Field label="Valor mínimo">
              {(a) => (
                <TextInput
                  {...a}
                  inputMode="numeric"
                  placeholder="0"
                  value={formatearMiles(filtroValorMin)}
                  onChange={(e) => {
                    setFiltroValorMin(soloDigitos(e.target.value));
                    setPage(1);
                  }}
                />
              )}
            </Field>
            <Field label="Valor máximo">
              {(a) => (
                <TextInput
                  {...a}
                  inputMode="numeric"
                  placeholder="Sin límite"
                  value={formatearMiles(filtroValorMax)}
                  onChange={(e) => {
                    setFiltroValorMax(soloDigitos(e.target.value));
                    setPage(1);
                  }}
                />
              )}
            </Field>
          </div>
        )}

        <div className={p.tableWrap} data-lenis-prevent aria-busy={cargando}>
          <table className={p.table}>
            <thead>
              <tr>
                <th aria-sort={ariaSort(sort, 'consecutivo')}><SortHeader label="Solicitud" sortKey="consecutivo" sort={sort} onSort={toggleSort} /></th>
                <th aria-sort={ariaSort(sort, 'tercero')}><SortHeader label="Contratista" sortKey="tercero" sort={sort} onSort={toggleSort} /></th>
                <th className={p.num} aria-sort={ariaSort(sort, 'valorFinal')}><SortHeader label="Valor" sortKey="valorFinal" sort={sort} onSort={toggleSort} align="right" /></th>
                <th aria-sort={ariaSort(sort, 'etapa')}><SortHeader label="Etapa" sortKey="etapa" sort={sort} onSort={toggleSort} /></th>
                <th aria-sort={ariaSort(sort, 'dias')}><SortHeader label="En el paso" sortKey="dias" sort={sort} onSort={toggleSort} /></th>
                <th aria-sort={ariaSort(sort, 'solicitante')}><SortHeader label="Solicitante" sortKey="solicitante" sort={sort} onSort={toggleSort} /></th>
              </tr>
            </thead>
            <tbody>
              {cargando && <FilasEsqueleto columnas={COLUMNAS} />}
              {!cargando && error && (
                <FilaEstado columnas={COLUMNAS}>
                  <ErrorCarga titulo="No se pudo cargar la lista de solicitudes." mensaje={error} onReintentar={() => setIntento((n) => n + 1)} />
                </FilaEstado>
              )}
              {!cargando && !error && pagina.length === 0 && (
                <FilaEstado columnas={COLUMNAS}>
                  {solicitudes.length === 0 && !hayFiltros ? (
                    <VacioSinDatos titulo="Todavía no hay solicitudes" texto="Cuando crees una, aparecerá aquí." accion={canCrear ? { texto: 'Nueva solicitud', to: `/solicitudes-${slug}/nueva` } : null} />
                  ) : hayFiltros ? (
                    <VacioSinResultados titulo="Ninguna solicitud coincide con estos filtros" onLimpiar={limpiar} />
                  ) : vistaActual.key === 'mias' ? (
                    <VacioSinDatos titulo="Nada espera tu acción" texto="Cuando una solicitud necesite tu acción, aparecerá aquí." />
                  ) : (
                    <VacioSinResultados titulo="Ninguna solicitud en esta vista" texto="Mira las demás pestañas o la de todas." />
                  )}
                </FilaEstado>
              )}
              {!cargando &&
                pagina.map((s) => {
                  const g = gravedad(s.diasEnPaso);
                  const enFlujo = ESTADOS_EN_TRAMITE.includes(s.estado);
                  const poder = enFlujo
                    ? s.enPoderDe?.nombre
                      ? `En poder de ${s.enPoderDe.id === miId ? 'ti' : s.enPoderDe.nombre}`
                      : 'Según el frente'
                    : ESTADOS_POR_CORREGIR.includes(s.estado)
                      ? `En poder de ${s.solicitanteId === miId ? 'ti' : (s.solicitante?.nombre ?? 'el solicitante')}`
                      : s.numeroContratoAdpro
                        ? `Adpro ${s.numeroContratoAdpro}`
                        : null;
                  return (
                    <tr key={s.id} className={p.rowLink} onClick={() => navigate(`/solicitudes/${s.id}`)}>
                      <td>
                        <span className={p.dosLineas}>
                          <span className={b.consecutivoFila}>
                            <Link to={`/solicitudes/${s.id}`} className={r.nombre} onClick={(e) => e.stopPropagation()}>
                              {s.consecutivo ?? 'Borrador'}
                            </Link>
                            {s.requiereMiAccion && <span className={b.tocaTi}>Te toca</span>}
                          </span>
                          <span>
                            {TIPO_SOLICITUD_LABELS[s.tipo] ?? s.tipo}
                            {nombreFrente.get(s.frentesIds?.[0]) ? ` · ${nombreFrente.get(s.frentesIds[0])}` : ''}
                          </span>
                        </span>
                      </td>
                      <td>
                        {s.tercero?.razonSocial ? (
                          <span className={p.dosLineas}>
                            <span>{s.tercero.razonSocial}</span>
                            {s.tercero.nit && <span>NIT {s.tercero.nit}</span>}
                          </span>
                        ) : (
                          <span className={r.secundario}>—</span>
                        )}
                      </td>
                      <td className={`${p.num} ${p.nowrap} ${p.strong}`}>{s.valorFinal ? formatCurrency(s.valorFinal) : <span className={r.secundario}>—</span>}</td>
                      <td>
                        <span className={b.etapa}>
                          <SolicitudBadge estado={s.estado} />
                          {s.importadoHistorico && <HistoricoBadge numeroOtrosi={s.numeroOtrosi} />}
                        </span>
                        {poder && <span className={r.secundario}>{poder}</span>}
                      </td>
                      <td className={p.nowrap}>
                        {enFlujo && s.diasEnPaso != null ? (
                          <span className={`${b.dias} ${g === 'critico' ? b.diasCritico : g === 'atencion' ? b.diasAtencion : b.diasOk}`}>
                            {s.diasEnPaso === 0 ? 'Hoy' : plural(s.diasEnPaso, 'día', 'días')}
                          </span>
                        ) : (
                          <span className={r.secundario}>—</span>
                        )}
                      </td>
                      <td>
                        <span className={p.dosLineas}>
                          <span>{s.solicitante?.nombre ?? '—'}</span>
                          <span>{fechaCorta(s.fechaSolicitud)}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        {!cargando && (
          <div className={p.listaPie}>
            <span>
              Mostrando {pagina.length} de {plural(ordenadas.length, 'solicitud', 'solicitudes')}
              {ordenadas.some((s) => s.valorFinal) && (
                <>
                  {' '}
                  · valor total de la vista <strong className={b.valorTotal}>{formatCurrency(ordenadas.reduce((sum, s) => sum + Number(s.valorFinal ?? 0), 0))}</strong>
                </>
              )}
            </span>
            {paginas > 1 && (
              <span className={r.paginas}>
                <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  ‹ Anterior
                </button>
                Página {page} de {paginas}
                <button type="button" disabled={page >= paginas} onClick={() => setPage(page + 1)}>
                  Siguiente ›
                </button>
              </span>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
