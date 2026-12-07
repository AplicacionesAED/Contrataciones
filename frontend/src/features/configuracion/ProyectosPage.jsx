// Proyectos con el diseno del HRMS y Cartera (migracion de diseno 2026-10-09): tabla con edicion inline por fila y un formulario
// para crear. Sin delete fisico: se activa / desactiva.
// Rediseno 2026-12-02 (mockup "Configuración"): una sola tarjeta con titulo, ayuda y "Nuevo proyecto" (abre la fila para crear),
// buscador y la tabla con el codigo, cuantos frentes tiene cada proyecto y las acciones de texto.
import { useEffect, useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { createProyecto, listProyectos, updateProyecto } from '../../api/proyectos.js';
import { listFrentes } from '../../api/frentes.js';
import { Button } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { SortHeader } from '../../components/ui/SortHeader.jsx';
import { FilasEsqueleto } from '../../components/ui/Estados.jsx';
import { ErrorCarga, FilaEstado, VacioSinDatos, VacioSinResultados } from '../../components/estados/index.js';
import { useSortableTable, ariaSort } from '../../hooks/useSortableTable.js';
import { iniciales } from './usuarioUtils.js';
import p from '../../components/ui/Pagina.module.css';
import r from '../../components/ui/Registro.module.css';
import a from './AccesosLayout.module.css';

const COLUMNAS = 5;

export function ProyectosPage() {
  const [proyectos, setProyectos] = useState([]);
  const [frentesPorProyecto, setFrentesPorProyecto] = useState({});
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const [editandoId, setEditandoId] = useState(null);
  const [form, setForm] = useState({ nombre: '', codigo_consecutivo: '' });
  const [creando, setCreando] = useState(false);
  const [nuevo, setNuevo] = useState({ nombre: '', codigo_consecutivo: '' });

  function cargar() {
    setCargando(true);
    setErrorCarga(null);
    listProyectos()
      .then((res) => setProyectos(res.data))
      .catch((err) => {
        setProyectos([]);
        setErrorCarga(err.message);
      })
      .finally(() => setCargando(false));
  }

  useEffect(cargar, []);
  useEffect(() => {
    listFrentes()
      .then((res) => {
        const conteo = {};
        res.data.forEach((f) => {
          conteo[f.proyecto_id] = (conteo[f.proyecto_id] ?? 0) + 1;
        });
        setFrentesPorProyecto(conteo);
      })
      .catch(() => {});
  }, []);

  const valueGetters = useMemo(
    () => ({
      nombre: (pr) => pr.nombre,
      codigo_consecutivo: (pr) => pr.codigo_consecutivo ?? '',
      frentes: (pr) => frentesPorProyecto[pr.id] ?? 0,
    }),
    [frentesPorProyecto]
  );
  const q = busqueda.trim().toLowerCase();
  const filtrados = useMemo(() => proyectos.filter((pr) => !q || `${pr.nombre} ${pr.codigo_consecutivo ?? ''}`.toLowerCase().includes(q)), [proyectos, q]);
  const { sortedRows, sort, toggleSort } = useSortableTable(filtrados, valueGetters);

  async function handleCrear(e) {
    e.preventDefault();
    setError(null);
    try {
      await createProyecto({ nombre: nuevo.nombre, codigo_consecutivo: nuevo.codigo_consecutivo || null });
      setNuevo({ nombre: '', codigo_consecutivo: '' });
      setCreando(false);
      cargar();
    } catch (err) {
      setError(err.message);
    }
  }

  function empezarEdicion(pr) {
    setEditandoId(pr.id);
    setForm({ nombre: pr.nombre, codigo_consecutivo: pr.codigo_consecutivo ?? '' });
  }

  async function guardarEdicion(id) {
    setError(null);
    try {
      await updateProyecto(id, { nombre: form.nombre, codigo_consecutivo: form.codigo_consecutivo || null });
      setEditandoId(null);
      cargar();
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleActivo(pr) {
    setError(null);
    try {
      await updateProyecto(pr.id, { activo: !pr.activo });
      cargar();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className={p.lista} aria-label="Proyectos">
      <div className={p.listaCabeza}>
        <div className={`${p.headerText} ${a.cabeceraTexto}`}>
          <h2 className={a.seccionTitulo}>Proyectos</h2>
          <span className={a.seccionAyuda}>El código va en el consecutivo de cada solicitud (ODS-BK-…). Un proyecto no se borra: se desactiva.</span>
        </div>
        {!creando && (
          <Button variant="primary" onClick={() => setCreando(true)}>
            <Plus size={16} aria-hidden="true" /> Nuevo proyecto
          </Button>
        )}
      </div>

      {creando && (
        <form className={a.filaCrear} onSubmit={handleCrear}>
          <input type="text" className={a.campo} aria-label="Nombre del proyecto" placeholder="Nombre, ej.: Baia Kristal" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} required />
          <input type="text" className={`${a.campo} ${a.campoCorto}`} aria-label="Código consecutivo" placeholder="Código, ej.: BK" value={nuevo.codigo_consecutivo} onChange={(e) => setNuevo({ ...nuevo, codigo_consecutivo: e.target.value })} />
          <Button type="submit" variant="primary" disabled={!nuevo.nombre.trim()}>
            Crear proyecto
          </Button>
          <Button type="button" variant="secondary" onClick={() => setCreando(false)}>
            Cancelar
          </Button>
        </form>
      )}

      <div className={r.herramientas}>
        <label className={r.buscador}>
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="Buscar proyecto…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} aria-label="Buscar proyecto" />
        </label>
      </div>

      {error && (
        <p className={`${p.error} ${a.avisoEnTarjeta}`} role="alert">
          {error}
        </p>
      )}

      <div className={p.tableWrap} data-lenis-prevent aria-busy={cargando}>
        <table className={p.table}>
          <thead>
            <tr>
              <th aria-sort={ariaSort(sort, 'nombre')}>
                <SortHeader label="Proyecto" sortKey="nombre" sort={sort} onSort={toggleSort} />
              </th>
              <th aria-sort={ariaSort(sort, 'codigo_consecutivo')}>
                <SortHeader label="Código" sortKey="codigo_consecutivo" sort={sort} onSort={toggleSort} />
              </th>
              <th aria-sort={ariaSort(sort, 'frentes')}>
                <SortHeader label="Frentes" sortKey="frentes" sort={sort} onSort={toggleSort} />
              </th>
              <th>Estado</th>
              <th>
                <span className={a.soloLector}>Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {cargando && <FilasEsqueleto columnas={COLUMNAS} filas={3} />}
            {!cargando && errorCarga && (
              <FilaEstado columnas={COLUMNAS}>
                <ErrorCarga titulo="No se pudo cargar la lista de proyectos." mensaje={errorCarga} onReintentar={cargar} />
              </FilaEstado>
            )}
            {!cargando && !errorCarga && sortedRows.length === 0 && (
              <FilaEstado columnas={COLUMNAS}>
                {q ? (
                  <VacioSinResultados titulo="Ningún proyecto coincide con estos filtros" onLimpiar={() => setBusqueda('')} />
                ) : (
                  <VacioSinDatos titulo="Todavía no hay proyectos" texto="Cuando crees uno, aparecerá aquí." accion={creando ? null : { texto: 'Nuevo proyecto', onClick: () => setCreando(true) }} />
                )}
              </FilaEstado>
            )}
            {!cargando &&
              sortedRows.map((pr) =>
                editandoId === pr.id ? (
                  <tr key={pr.id}>
                    <td>
                      <input type="text" className={a.campo} aria-label="Nombre del proyecto" placeholder="Nombre del proyecto" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
                    </td>
                    <td>
                      <input type="text" className={`${a.campo} ${a.campoCorto}`} aria-label="Código consecutivo" placeholder="Ej.: BK" value={form.codigo_consecutivo} onChange={(e) => setForm({ ...form, codigo_consecutivo: e.target.value })} />
                    </td>
                    <td />
                    <td />
                    <td className={p.num}>
                      <span className={a.accionesFila}>
                        <Button type="button" variant="primary" onClick={() => guardarEdicion(pr.id)}>
                          Guardar
                        </Button>
                        <Button type="button" variant="secondary" onClick={() => setEditandoId(null)}>
                          Cancelar
                        </Button>
                      </span>
                    </td>
                  </tr>
                ) : (
                  <tr key={pr.id}>
                    <td>
                      <div className={p.celda}>
                        <span className={a.cuadro} aria-hidden="true">
                          {iniciales(pr.nombre)}
                        </span>
                        <span className={p.strong}>{pr.nombre}</span>
                      </div>
                    </td>
                    <td>{pr.codigo_consecutivo ?? <span className={r.secundario}>Sin código</span>}</td>
                    <td className={p.nowrap}>{frentesPorProyecto[pr.id] ? `${frentesPorProyecto[pr.id]} ${frentesPorProyecto[pr.id] === 1 ? 'frente' : 'frentes'}` : <span className={r.secundario}>Sin frentes</span>}</td>
                    <td>
                      <Badge variant={pr.activo ? 'success' : 'neutral'}>
                        {pr.activo ? 'Activo' : 'Inactivo'}
                      </Badge>
                    </td>
                    <td className={p.num}>
                      <span className={a.accionesFila}>
                        <button type="button" className={a.accionTexto} onClick={() => empezarEdicion(pr)}>
                          Editar
                        </button>
                        <button type="button" className={`${a.accionTexto} ${pr.activo ? a.accionPeligro : ''}`} onClick={() => toggleActivo(pr)}>
                          {pr.activo ? 'Desactivar' : 'Activar'}
                        </button>
                      </span>
                    </td>
                  </tr>
                )
              )}
          </tbody>
        </table>
      </div>
      {!cargando && (
        <div className={p.listaPie}>
          <span>
            {sortedRows.length === 1 ? '1 proyecto' : `${sortedRows.length} proyectos`} · {proyectos.filter((pr) => pr.activo).length} activos
          </span>
        </div>
      )}
    </section>
  );
}
