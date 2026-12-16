// Detalle de un frente: datos propios, usuarios asignados (FrenteUsuario), y
// AprobadorFrente -- los "roles de responsabilidad" (personas y/o roles de
// sistema) que el motor de aprobación de Solicitudes usa para decidir quién
// puede actuar en cada paso (ver backend/src/modules/solicitud/solicitud.autorizacion.js).
//
// 2026-09-02 "eliminar permisos de rol para solicitudes": cada slot pasa de
// un array plano de usuario_id a `{ usuarios: [ids], roles: [nombresDeRol] }`
// -- alguien califica si está en `usuarios` O si tiene alguno de los `roles`.
// Se agregaron 2 slots nuevos (Director Técnico, Controles/ADPRO) que antes
// eran un chequeo de rol hardcodeado en el backend, sin ningún alcance por
// frente configurable.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext.jsx';
import { getFrente, updateFrente, setFrenteUsuarios, getAprobadorFrente, updateAprobadorFrente } from '../../api/frentes.js';
import { listUsuarios } from '../../api/usuarios.js';
import { listProyectos } from '../../api/proyectos.js';
import { listDesvios } from '../../api/workflows.js';
import { listRoles } from '../../api/roles.js';
import { ROL_LABELS } from '../../utils/permisos.js';
import { BackLink } from '../../components/ui/BackLink.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Field, TextInput, Select } from '../../components/ui/Field.jsx';
import { Tabs } from '../../components/ui/Tabs.jsx';
import { CheckboxListSelect } from '../../components/ui/CheckboxListSelect.jsx';
import { CheckboxGroup } from '../../components/ui/CheckboxGroup.jsx';
import { BarraAcciones, CabeceraFicha, Pildora, Tarjeta, campoFicha } from '../../components/ui/Ficha.jsx';
import { iniciales } from './usuarioUtils.js';
import { CargaDetalle, ErrorCarga, RegistroNoEncontrado } from '../../components/estados/index.js';
import p from '../../components/ui/Pagina.module.css';
import a from './AccesosLayout.module.css';

// Mismo orden que el flujo real de aprobación (ver EstadoTimeline.jsx#WORKFLOW_STEPS
// y solicitud.autorizacion.js#ACCION_SLOT_FIJO/SLOT_POR_ESTADO_ORIGEN), no el
// orden en que se agregaron los slots al modelo -- así el admin ve los 6
// roles de responsabilidad en el mismo orden en que efectivamente actúan
// sobre la solicitud, no salteado.
//
// `codigo`: el CÓDIGO ESTABLE (no el nombre actual) del rol de sistema
// esperado para ESTE slot -- usado para acotar el selector de personas
// (2026-09-02, pedido explícito: "que filtre los usuarios de ese frente y
// luego filtre por el rol de ese usuario"). No es una validación del
// backend (el backend acepta cualquier usuario_id sin mirar su rol, a
// propósito -- ver aprobadorFrente.schema.js), es solo una ayuda del
// selector para no ofrecer, por ejemplo, un SOLICITANTE como candidato a
// "Director Técnico". Se usa `codigo` y no el nombre actual porque un
// admin puede renombrar el rol desde /configuracion/roles (2026-09-18) --
// el nombre real para comparar se resuelve en el render contra
// `usuario.rolesPorCodigo` (ver GET /usuarios/me, backend
// utils/permisos.js#getRolesPorCodigo), nunca hardcodeado acá.
// El número de orden NO va hardcodeado en el label -- se calcula en el
// render a partir de la posición dentro de la lista ya FILTRADA (ver más
// abajo, `tecnicoActivoPara`), porque "Director Técnico" puede no
// mostrarse para una categoría -- si el "1." quedara fijo en el string, la
// lista arrancaría en "2." sin que exista un "1." a la vista.
// 2026-09-18 "flujo propio de Directa (Orden de Servicio)": Directa dejó de
// compartir exactamente los mismos 6 slots que Indirecta -- 3 de los
// viejos (`director_proyecto`/`controles_adpro`/`director_controles`) ya no
// aplican a Directa (se reemplazan por 3 de los 4 nuevos: "Director de
// Obra" es un rol/slot DISTINTO de "Director de Proyecto", confirmado con
// el usuario -- NO una etiqueta alternativa del mismo), y hay un slot
// totalmente nuevo sin equivalente en Indirecta (`controles_proyeccion`).
// `soloDirecta`/`soloIndirecta` filtran cada slot por la pestaña activa
// (mismo criterio que ya usaba `tecnicoActivoPara` para Director Técnico,
// generalizado). `labelDirecta` (solo en `contratos_minuta`) es el nombre
// que ESE MISMO slot/rol (Contratos) recibe en el vocabulario de Directa.
//
// `codigo` de "Director de Obra"/"Residente Administrativo" (DIRECTOR_OBRA/
// RESIDENTE_ADMINISTRATIVO) también apunta a un código estable propio,
// sembrado igual que los del scaffold original -- ver la migración
// 20260918150000-add-codigo-a-roles.js (backend).
const SLOTS = [
  { campo: 'director_tecnico', label: 'Director Técnico (desvío opcional, antes de Director de Proyecto)', codigo: 'DIRECTOR_TECNICO', soloIndirecta: true },
  { campo: 'director_proyecto', label: 'Director de Proyecto (aprueba la solicitud)', codigo: 'DIRECTOR_PROYECTO', soloIndirecta: true },
  { campo: 'director_obra', label: 'Director de Obra (aprueba la solicitud)', codigo: 'DIRECTOR_OBRA', soloDirecta: true },
  { campo: 'controles_proyeccion', label: 'Controles — Proyección (aprueba con fecha)', codigo: 'CONTROLES', soloDirecta: true },
  { campo: 'contratos_tramite', label: 'Contratos — Trámite', codigo: 'CONTRATOS' },
  { campo: 'contratos_minuta', label: 'Contratos — Creación de Minuta', labelDirecta: 'Contratos — Elaboración de Orden', codigo: 'CONTRATOS' },
  { campo: 'residente_administrativo', label: 'Residente Administrativo — Minuta de Adpro', codigo: 'RESIDENTE_ADMINISTRATIVO', soloDirecta: true },
  { campo: 'controles_adpro', label: 'Controles / N° Adpro', codigo: 'CONTROLES', soloIndirecta: true },
  { campo: 'director_controles', label: 'Director de Controles (aprobación final)', codigo: 'DIRECTOR_CONTROLES', soloIndirecta: true },
  { campo: 'controles_aprobacion_final', label: 'Director/a de Controles (aprueba el total)', codigo: 'CONTROLES', soloDirecta: true },
  // Paso nuevo AL FINAL del flujo Directa, 2026-10-09 -- aprueba después de
  // Director/a de Controles, antes de Completada.
  { campo: 'gerente_compras', label: 'Gerente de Compras (firma Compras y Contrataciones, antes de Residente Administrativo — Adpro)', codigo: 'GERENTE_COMPRAS', soloDirecta: true },
  // Revisor de Compras (2026-11-20): da su OK en el mismo paso (visto bueno, no bloquea la firma) o devuelve la solicitud.
  { campo: 'revisor_compras', label: 'Revisor de Compras (da su OK o devuelve en Compras y Contrataciones)', codigo: 'REVISOR_COMPRAS', soloDirecta: true },
];

// Un slot de AprobadorFrente califica a alguien por persona especifica O por rol de sistema. `rolOpciones` viene
// de la tabla real (GET /roles), no de un mapa fijo. 2026-12-16: vuelve la forma de antes del rediseño (lista con
// buscador y casillas para las personas, casillas para los roles), dentro del diseño nuevo de tarjetas.
function SelectorUsuarios({ label, usuarios, seleccionados, onChange }) {
  return (
    <div>
      <p className={a.campoEtiqueta}>{label}</p>
      <CheckboxListSelect
        searchPlaceholder="Buscar usuario..."
        options={usuarios.map((u) => ({ id: u.id, label: u.nombre }))}
        selectedIds={seleccionados}
        onChange={onChange}
      />
    </div>
  );
}

function SelectorSlot({ numero, label, usuarios, slot, rolOpciones, onChangeUsuarios, onChangeRoles }) {
  return (
    <div className={a.slotBloque}>
      <p className={a.slotCabecera}>
        <span className={a.slotNumero}>{numero}</span>
        <span className={a.slotNombre}>{label}</span>
      </p>
      <SelectorUsuarios label="Personas" usuarios={usuarios} seleccionados={slot.usuarios} onChange={onChangeUsuarios} />
      <CheckboxGroup label="O cualquiera con estos roles" options={rolOpciones} value={slot.roles} onChange={onChangeRoles} />
    </div>
  );
}

export function FrenteDetallePage() {
  const { id } = useParams();
  const { usuario } = useAuth();
  const rolesPorCodigo = usuario?.rolesPorCodigo ?? {};
  const [frente, setFrente] = useState(null);
  const [proyectos, setProyectos] = useState([]);
  const [usuarios, setUsuarios] = useState([]);
  const [rolOpciones, setRolOpciones] = useState([]);
  // Un mismo frente puede tener aprobadores distintos para sus solicitudes
  // directas que para las indirectas -- se cargan las dos configs de una vez
  // y se edita/guarda una a la vez según la pestaña activa (categoriaTab).
  const [aprobadores, setAprobadores] = useState({ DIRECTA: null, INDIRECTA: null });
  const [categoriaTab, setCategoriaTab] = useState('INDIRECTA');
  const [datosForm, setDatosForm] = useState({ nombre: '', etapa: '', proyecto_id: '', codigo: '' });
  // Las personas de cada frente son independientes entre Directa e Indirecta (2026-11-20): se edita la de la pestaña activa.
  const [usuariosPorCategoria, setUsuariosPorCategoria] = useState({ DIRECTA: [], INDIRECTA: [] });
  const usuarioIds = usuariosPorCategoria[categoriaTab];
  const setUsuarioIds = (ids) => setUsuariosPorCategoria((prev) => ({ ...prev, [categoriaTab]: ids }));
  const [desvios, setDesvios] = useState([]);
  const [error, setError] = useState(null);
  // Fallo al cargar la ficha: 404 = el frente no existe; cualquier otro = error con Reintentar.
  const [errorCarga, setErrorCarga] = useState(null);
  const [guardando, setGuardando] = useState(null);

  function cargar() {
    setErrorCarga(null);
    Promise.all([getFrente(id), listUsuarios(), listProyectos(), getAprobadorFrente(id, 'DIRECTA'), getAprobadorFrente(id, 'INDIRECTA'), listDesvios(), listRoles()])
      .then(([frenteRes, usuariosRes, proyectosRes, aprobadorDirectaRes, aprobadorIndirectaRes, desviosRes, rolesRes]) => {
        setFrente(frenteRes.data);
        setDatosForm({ nombre: frenteRes.data.nombre, etapa: frenteRes.data.etapa ?? '', proyecto_id: frenteRes.data.proyecto_id, codigo: frenteRes.data.codigo ?? '' });
        const asignadas = (cat) => frenteRes.data.asignaciones.filter((a) => a.categoria === cat).map((a) => a.usuario_id);
        setUsuariosPorCategoria({ DIRECTA: asignadas('DIRECTA'), INDIRECTA: asignadas('INDIRECTA') });
        setUsuarios(usuariosRes.data);
        setProyectos(proyectosRes.data);
        setAprobadores({ DIRECTA: aprobadorDirectaRes.data, INDIRECTA: aprobadorIndirectaRes.data });
        setDesvios(desviosRes.data);
        setRolOpciones(rolesRes.data.map((rol) => ({ value: rol.nombre, label: ROL_LABELS[rol.nombre] ?? rol.nombre })));
      })
      .catch((err) => {
        // Sin ficha: pantalla de error o de no encontrado; con la ficha ya en pantalla (recarga tras guardar), aviso arriba.
        setErrorCarga(err);
        setError(err.message);
      });
  }

  useEffect(cargar, [id]);

  // "Director Técnico" solo participa en una categoría si hay un desvío
  // ACTIVO que la lleve a PENDIENTE_DIRECTOR_TECNICO (hoy, solo
  // INDIRECTA+TECNICA) -- calculado en vivo contra los desvíos reales, no
  // hardcodeado, mismo criterio que WorkflowDiagramaPage.jsx (que por el
  // mismo motivo deja de dibujar ese nodo del todo para la categoría donde
  // no aplica). Antes de este fix, el slot de "Director Técnico" se
  // mostraba en las dos pestañas por igual, dejando configurar un
  // aprobador que la solicitud real nunca iba a consultar.
  function tecnicoActivoPara(categoria) {
    return desvios.some(
      (d) => d.activo && d.accion === 'ENVIAR' && d.estado_destino === 'PENDIENTE_DIRECTOR_TECNICO' && (!d.condicion_categoria || d.condicion_categoria === categoria)
    );
  }

  async function guardarDatos(e) {
    e.preventDefault();
    // Misma regla que frente.schema.js (el 422 del backend solo diría "Datos inválidos").
    if (datosForm.codigo.trim() && !/^[A-Z]E\d-\d{3}$/.test(datosForm.codigo.trim())) {
      setError('El código de obra va como BE3-111: letra del proyecto, E y etapa, guion y 3 dígitos.');
      return;
    }
    setGuardando('datos');
    setError(null);
    try {
      await updateFrente(id, { nombre: datosForm.nombre, etapa: datosForm.etapa ? Number(datosForm.etapa) : null, proyecto_id: Number(datosForm.proyecto_id), codigo: datosForm.codigo.trim() || null });
      cargar();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(null);
    }
  }

  // Un solo botón guarda las personas del frente y los aprobadores de la pestaña activa (2026-12-16): con dos botones
  // se podía guardar un aprobador sin guardar a esa persona en el frente, y entonces no veía las solicitudes.
  async function guardarAprobador() {
    const actual = aprobadores[categoriaTab];
    setGuardando('aprobador');
    setError(null);
    try {
      await setFrenteUsuarios(id, usuarioIds, categoriaTab);
      // Manda TODOS los campos de SLOTS (ya 9, no 6) en vez de listarlos a
      // mano acá -- evita mantener la misma lista de nombres en dos
      // lugares (ver SLOTS más arriba).
      const payload = {};
      for (const { campo } of SLOTS) payload[campo] = actual[campo];
      await updateAprobadorFrente(id, categoriaTab, payload);
      cargar();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(null);
    }
  }

  function actualizarSlot(campo, cambios) {
    setAprobadores((prev) => ({
      ...prev,
      [categoriaTab]: { ...prev[categoriaTab], [campo]: { ...prev[categoriaTab][campo], ...cambios } },
    }));
  }

  if (!frente && errorCarga) {
    if (errorCarga.status === 404 || errorCarga.status === 400) {
      return <RegistroNoEncontrado titulo="Este frente no existe o fue eliminado" texto="Revisa el enlace o búscalo en la lista." volverA="/configuracion/frentes" textoVolver="Volver a frentes" />;
    }
    return (
      <div className={p.page}>
        <BackLink to="/configuracion/frentes">Frentes y aprobadores</BackLink>
        <ErrorCarga titulo="No se pudo cargar el frente." mensaje={errorCarga.message} onReintentar={cargar} />
      </div>
    );
  }
  if (!frente || !aprobadores.DIRECTA || !aprobadores.INDIRECTA) return <CargaDetalle />;
  const aprobador = aprobadores[categoriaTab];

  const proyectoNombre = proyectos.find((pr) => pr.id === frente.proyecto_id)?.nombre ?? frente.proyecto?.nombre;
  const slotsVisibles = SLOTS.filter(({ campo, soloDirecta, soloIndirecta }) => {
    if (campo === 'director_tecnico') return tecnicoActivoPara(categoriaTab);
    if (soloDirecta) return categoriaTab === 'DIRECTA';
    if (soloIndirecta) return categoriaTab === 'INDIRECTA';
    return true;
  });

  const etiquetaCategoria = categoriaTab === 'DIRECTA' ? 'Directas' : 'Indirectas';
  const personas = frente.usuarios.length;

  return (
    <div className={p.page}>
      <BackLink to="/configuracion/frentes">Frentes y aprobadores</BackLink>

      <CabeceraFicha
        nivel="h2"
        cuadrado
        iniciales={iniciales(frente.nombre)}
        titulo={frente.nombre}
        pildora={<Pildora>{personas === 1 ? '1 persona' : `${personas} personas`}</Pildora>}
        meta={[frente.codigo, proyectoNombre, frente.etapa != null ? `Etapa ${frente.etapa}` : null].filter(Boolean).join(' · ')}
      />

      {error && (
        <p className={p.error} role="alert">
          {error}
        </p>
      )}

      <Tarjeta as="form" titulo="Datos del frente" onSubmit={guardarDatos}>
        <div className={a.datosFrente}>
          <Field label="Nombre" required>
            {(fp) => <TextInput {...fp} className={campoFicha} placeholder="Ej.: KALIZA 1" value={datosForm.nombre} onChange={(e) => setDatosForm({ ...datosForm, nombre: e.target.value })} required />}
          </Field>
          <Field label="Proyecto" required>
            {(fp) => (
              <Select {...fp} className={campoFicha} value={datosForm.proyecto_id} onChange={(e) => setDatosForm({ ...datosForm, proyecto_id: e.target.value })} required>
                {proyectos.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.nombre}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Etapa">
            {(fp) => <TextInput {...fp} className={campoFicha} type="number" placeholder="Ej.: 1" value={datosForm.etapa} onChange={(e) => setDatosForm({ ...datosForm, etapa: e.target.value })} />}
          </Field>
          <Field label="Código de obra">
            {(fp) => <TextInput {...fp} className={campoFicha} placeholder="Ej.: BE3-111" title="Código de obra del SGC; lo usan las evaluaciones de contratistas" maxLength={7} value={datosForm.codigo} onChange={(e) => setDatosForm({ ...datosForm, codigo: e.target.value.toUpperCase() })} />}
          </Field>
          <Button type="submit" variant="secondary" disabled={guardando === 'datos'}>
            {guardando === 'datos' ? 'Guardando…' : 'Guardar'}
          </Button>
        </div>
      </Tarjeta>

      <div className={p.header}>
        <div className={p.headerText}>
          <h2 className={a.seccionTitulo}>Quién aprueba</h2>
          <span className={a.seccionAyuda}>Directas e Indirectas se configuran por separado.</span>
        </div>
        <Tabs
          ariaLabel="Categoría de solicitud"
          value={categoriaTab}
          onChange={setCategoriaTab}
          tabs={[
            { key: 'DIRECTA', label: 'Directas' },
            { key: 'INDIRECTA', label: 'Indirectas' },
          ]}
        />
      </div>

      <Tarjeta
        titulo={`Personas del frente · ${etiquetaCategoria}`}
        ayuda="Solo ellas se pueden elegir como aprobadoras abajo."
      >
        <SelectorUsuarios label="Personas" usuarios={usuarios} seleccionados={usuarioIds} onChange={setUsuarioIds} />
      </Tarjeta>

      <Tarjeta titulo={`Aprobadores · ${etiquetaCategoria}`} ayuda="Cada paso lo ejecuta una persona elegida, cualquiera con el rol marcado, o ambos.">
        <div className={a.slots}>
          {slotsVisibles.map(({ campo, label, labelDirecta, codigo }, index) => {
            const labelEfectivo = categoriaTab === 'DIRECTA' && labelDirecta ? labelDirecta : label;
            const slot = aprobador[campo];
            // Nombre ACTUAL del rol de sistema esperado para este slot (resuelto por codigo estable, un admin puede
            // haber renombrado el rol). Solo se ofrece a quien ya esta asignado al frente Y tiene ese rol, mas
            // quien YA estaba elegido en el slot, para no esconder en silencio una seleccion guardada.
            const rolActual = rolesPorCodigo[codigo] ?? codigo;
            const usuariosElegibles = usuarios.filter((u) => (usuarioIds.includes(u.id) && (u.roles ?? []).includes(rolActual)) || slot.usuarios.includes(u.id));
            return (
              <SelectorSlot
                key={campo}
                numero={index + 1}
                label={labelEfectivo}
                usuarios={usuariosElegibles}
                slot={slot}
                rolOpciones={rolOpciones}
                onChangeUsuarios={(ids) => actualizarSlot(campo, { usuarios: ids })}
                onChangeRoles={(roles) => actualizarSlot(campo, { roles })}
              />
            );
          })}
        </div>
      </Tarjeta>

      <BarraAcciones izquierda={<span className={a.seccionAyuda}>Los cambios de {etiquetaCategoria} no afectan a {categoriaTab === 'DIRECTA' ? 'Indirectas' : 'Directas'}.</span>}>
        <Button type="button" variant="primary" onClick={guardarAprobador} disabled={guardando === 'aprobador'}>
          {guardando === 'aprobador' ? 'Guardando…' : `Guardar personas y aprobadores de ${etiquetaCategoria}`}
        </Button>
      </BarraAcciones>
    </div>
  );
}
