// Puerto de importarHistoricoForm.tsx -- registra un otrosí o un trámite
// viejo (Cuenta, Facturas, etc. -- sin formulario propio, nunca tuvieron un
// wizard como Contrato/Orden de Servicio) anterior a este sistema, ya
// completado. `valorEnLetras` se calcula acá mismo (frontend) y viaja en el
// payload -- el backend nunca recalcula ese valor, mismo criterio que
// SolicitudForm.jsx/OtrosiForm.jsx (ver el comentario en
// solicitud.importarHistorico.js).
//
// 2026-09-25, pedido explícito del usuario: importar un Contrato/Orden de
// Servicio histórico se movió a ImportarHistoricoPage.jsx (formulario
// completo, entrada categoria-aware desde Directas/Indirectas, mismo patrón
// que "Nueva solicitud") -- esta pantalla se queda con lo que NO tiene un
// formulario "normal" equivalente en la app (Otrosí histórico, Trámite
// viejo), sigue viviendo en /solicitudes/importar-historico, enlazada desde
// OtrosiForm.jsx, y sigue preguntando Directa/Indirecta acá (no tiene una
// entrada categoria-scoped propia).
//
// Rediseño 2026-12-17: tarjetas, buscador de contrato y panel "Lo que falta" como OtrosiForm (FormularioV2), y el menú lateral
// fijo como el resto de la app. Los valores en pesos usan los separadores de miles (soloDigitos/formatearMiles).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { listFrentes } from '../../api/frentes.js';
import { listTerceros } from '../../api/terceros.js';
import { listSolicitudes, importarHistorico } from '../../api/solicitudes.js';
import { numeroALetras, TIPO_SOLICITUD_LABELS, CATEGORIA_LABELS, categoriaSlug, formatCurrency, soloDigitos, formatearMiles } from '../../utils/solicitudes.js';
import { BackLink } from '../../components/ui/BackLink.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Field, TextInput, Select } from '../../components/ui/Field.jsx';
import styles from './Solicitudes.module.css';
import f from './Formulario.module.css';
import v from './FormularioV2.module.css';
import h from './ImportarHistorico.module.css';

const TIPOS_CONTRATO = ['TRAMITE_CUENTA', 'TRAMITE_FACTURAS', 'TRAMITE_CUENTAS_RECURRENTES', 'TRAMITE_CUENTAS_OCASIONALES', 'TRAMITE_BONIFICACIONES_COMISIONES'];
const TIPOS_OTROSI = ['OTROSI_TIEMPO', 'OTROSI_TIEMPO_CANTIDAD'];

export function ImportarOtrosiHistoricoPage() {
  const navigate = useNavigate();

  const [categoria, setCategoria] = useState('');
  const [modo, setModo] = useState('OTROSI');
  const [enviando, setEnviando] = useState(false);
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);

  const [fechaInicio, setFechaInicio] = useState('');
  const [fechaFin, setFechaFin] = useState('');
  const [valorFinal, setValorFinal] = useState('');

  // Modo TRAMITE
  const [tipoContrato, setTipoContrato] = useState('');
  const [frentes, setFrentes] = useState([]);
  const [frenteId, setFrenteId] = useState('');
  const [terceros, setTerceros] = useState([]);
  const [terceroId, setTerceroId] = useState('');

  // Modo OTROSI
  const [tipoOtrosi, setTipoOtrosi] = useState('OTROSI_TIEMPO');
  const [padres, setPadres] = useState([]);
  const [cargandoPadres, setCargandoPadres] = useState(true);
  const [padreBusqueda, setPadreBusqueda] = useState('');
  const [padreSeleccionado, setPadreSeleccionado] = useState(null);
  const [numeroOtrosi, setNumeroOtrosi] = useState('');

  useEffect(() => {
    listFrentes().then((res) => setFrentes(res.data)).catch(() => setFrentes([]));
    listTerceros(true).then((res) => setTerceros(res.data)).catch(() => setTerceros([]));
  }, []);

  // El buscador de "contrato base" solo tiene sentido una vez elegida la
  // categoría -- filtra en el servidor por esa categoría, igual que
  // OtrosiForm.jsx, para no mezclar contratos directos e indirectos.
  useEffect(() => {
    if (!categoria) {
      setPadres([]);
      return;
    }
    setCargandoPadres(true);
    setPadreSeleccionado(null);
    listSolicitudes({ estado: 'COMPLETADA', categoria })
      .then((res) => setPadres(res.data.filter((s) => s.tipo !== 'ORDEN_SERVICIO')))
      .catch(() => setPadres([]))
      .finally(() => setCargandoPadres(false));
  }, [categoria]);

  const padresFiltrados = useMemo(() => {
    const q = padreBusqueda.trim().toLowerCase();
    if (!q) return padres;
    return padres.filter((p) => p.consecutivo.toLowerCase().includes(q) || (p.tercero?.razonSocial ?? '').toLowerCase().includes(q));
  }, [padres, padreBusqueda]);

  function validar() {
    const nuevos = {};
    if (!categoria) nuevos.categoria = 'Selecciona la categoría.';
    if (!fechaInicio) nuevos.fechaInicio = 'La fecha de inicio es obligatoria.';
    if (!fechaFin) nuevos.fechaFin = 'La fecha de fin es obligatoria.';
    if (fechaInicio && fechaFin && new Date(fechaFin) <= new Date(fechaInicio)) nuevos.fechaFin = 'La fecha de fin debe ser posterior a la de inicio.';

    if (modo === 'CONTRATO') {
      if (!tipoContrato) nuevos.tipoContrato = 'Selecciona el tipo.';
      if (!frenteId) nuevos.frenteId = 'Selecciona el frente.';
      if (!terceroId) nuevos.terceroId = 'Selecciona el tercero.';
    } else {
      if (!padreSeleccionado) nuevos.padreSeleccionado = 'Selecciona el contrato al que pertenece.';
      const n = Number(numeroOtrosi);
      if (!numeroOtrosi || !Number.isInteger(n) || n <= 0) nuevos.numeroOtrosi = 'Ingresa un número entero de otrosí válido.';
      if (tipoOtrosi === 'OTROSI_TIEMPO_CANTIDAD' && !valorFinal) nuevos.valorFinal = 'Ingresa el nuevo valor del contrato.';
    }

    setErrores(nuevos);
    return Object.keys(nuevos).length === 0;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!validar()) return;
    setEnviando(true);
    setError(null);
    try {
      const body =
        modo === 'CONTRATO'
          ? {
              modo,
              categoria,
              tipo: tipoContrato,
              terceroId: Number(terceroId),
              proyectoId: frentes.find((f) => f.id === Number(frenteId))?.proyecto_id,
              frentesIds: [Number(frenteId)],
              valorFinal: valorFinal ? Number(valorFinal) : null,
              valorEnLetras: valorFinal ? numeroALetras(Number(valorFinal)) : null,
              fechaInicio,
              fechaFin,
            }
          : {
              modo,
              categoria,
              tipo: tipoOtrosi,
              solicitudPadreId: padreSeleccionado.id,
              numeroOtrosi: Number(numeroOtrosi),
              valorFinal: valorFinal ? Number(valorFinal) : null,
              valorEnLetras: valorFinal ? numeroALetras(Number(valorFinal)) : null,
              fechaInicio,
              fechaFin,
            };

      const res = await importarHistorico(body);
      navigate(`/solicitudes/${res.data.id}`);
    } catch (err) {
      setError(err.message ?? 'Error al importar el registro histórico');
    } finally {
      setEnviando(false);
    }
  }

  const opcion = (activa) => `${v.otrosiContrato} ${h.opcion} ${activa ? v.otrosiContratoActivo : ''}`;
  const volver = () => navigate(categoria ? `/solicitudes-${categoriaSlug(categoria)}` : '/');
  const fechas = (
    <div className={h.fechas}>
      <Field label="Fecha de inicio" required error={errores.fechaInicio}>
        {(p) => <TextInput {...p} type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} />}
      </Field>
      <Field label="Fecha de fin" required error={errores.fechaFin}>
        {(p) => <TextInput {...p} type="date" value={fechaFin} onChange={(e) => setFechaFin(e.target.value)} />}
      </Field>
    </div>
  );
  const pendientes =
    modo === 'CONTRATO'
      ? [['Directa o indirecta', Boolean(categoria)], ['Tipo de trámite', Boolean(tipoContrato)], ['Frente', Boolean(frenteId)], ['Tercero', Boolean(terceroId)], ['Fechas de inicio y fin', Boolean(fechaInicio && fechaFin)]]
      : [
          ['Directa o indirecta', Boolean(categoria)],
          ['Contrato base', Boolean(padreSeleccionado)],
          ['Número de otrosí', Boolean(numeroOtrosi)],
          ...(tipoOtrosi === 'OTROSI_TIEMPO_CANTIDAD' ? [['Nuevo valor del contrato', Boolean(valorFinal)]] : []),
          ['Fechas de inicio y fin', Boolean(fechaInicio && fechaFin)],
        ];

  return (
    <form className={v.pagina} onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
      <BackLink to={categoria ? `/solicitudes-${categoriaSlug(categoria)}` : '/'}>Solicitudes</BackLink>
      <h1 className={styles.title}>Importar otrosí o trámite histórico</h1>
      <p className={v.subtitulo}>
        Registra un otrosí de un contrato que ya existe en el sistema, o un trámite anterior a este sistema (Cuenta, Facturas, etc.), ya completado.
      </p>

      {error && <p className={styles.errorBanner}>{error}</p>}

      <div className={v.cuerpo}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
          <section className={v.otrosiCard}>
            <h2 className={v.otrosiTitulo}>¿Directa o indirecta?</h2>
            <div className={h.opciones} role="radiogroup" aria-label="Categoría">
              {['DIRECTA', 'INDIRECTA'].map((c) => (
                <label key={c} className={opcion(categoria === c)}>
                  <input type="radio" name="categoria" className={v.otrosiRadio} checked={categoria === c} onChange={() => setCategoria(c)} />
                  <span className={h.opcionTexto}>
                    <span className={h.opcionTitulo}>{CATEGORIA_LABELS[c]}</span>
                  </span>
                </label>
              ))}
            </div>
            {errores.categoria && <p className={h.error}>{errores.categoria}</p>}
          </section>

          <section className={v.otrosiCard}>
            <h2 className={v.otrosiTitulo}>¿Qué vas a importar?</h2>
            <div className={h.opciones} role="radiogroup" aria-label="Qué vas a importar">
              {[
                ['OTROSI', 'Un otrosí de un contrato existente', 'El contrato ya está en el sistema (nativo o importado).'],
                ['CONTRATO', 'Un trámite original', 'Trámite de cuenta, facturas u otro trámite sin formulario propio.'],
              ].map(([m, titulo, desc]) => (
                <label key={m} className={opcion(modo === m)}>
                  <input type="radio" name="modo" className={v.otrosiRadio} checked={modo === m} onChange={() => setModo(m)} />
                  <span className={h.opcionTexto}>
                    <span className={h.opcionTitulo}>{titulo}</span>
                    <span className={h.opcionDesc}>{desc}</span>
                  </span>
                </label>
              ))}
            </div>
          </section>

          {modo === 'CONTRATO' ? (
            <section className={v.otrosiCard}>
              <h2 className={v.otrosiTitulo}>Datos del trámite</h2>
              <Field label="Tipo" required error={errores.tipoContrato}>
                {(p) => (
                  <Select {...p} value={tipoContrato} onChange={(e) => setTipoContrato(e.target.value)}>
                    <option value="">Selecciona un tipo</option>
                    {TIPOS_CONTRATO.map((t) => (
                      <option key={t} value={t}>{TIPO_SOLICITUD_LABELS[t] ?? t}</option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Frente" required error={errores.frenteId}>
                {(p) => (
                  <Select {...p} value={frenteId} onChange={(e) => setFrenteId(e.target.value)}>
                    <option value="">Selecciona un frente</option>
                    {frentes.map((fr) => (
                      <option key={fr.id} value={fr.id}>{fr.nombre} — {fr.proyecto?.nombre}</option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Tercero" required error={errores.terceroId}>
                {(p) => (
                  <Select {...p} value={terceroId} onChange={(e) => setTerceroId(e.target.value)}>
                    <option value="">Selecciona un tercero</option>
                    {terceros.map((t) => (
                      <option key={t.id} value={t.id}>{t.razonSocial} — {t.nit}</option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Valor final (COP)">
                {(p) => <TextInput {...p} inputMode="numeric" value={formatearMiles(valorFinal)} onChange={(e) => setValorFinal(soloDigitos(e.target.value))} placeholder="Ej: 15.000.000" />}
              </Field>
              {fechas}
            </section>
          ) : (
            <section className={v.otrosiCard}>
              <div>
                <h2 className={v.otrosiTitulo}>Contrato base</h2>
                <p className={v.otrosiAyuda}>{categoria ? 'Solo aparecen contratos completados de esta categoría. Las órdenes de servicio no admiten otrosí.' : 'Elige primero si es directa o indirecta.'}</p>
              </div>
              {padreSeleccionado ? (
                <div className={`${v.otrosiContrato} ${v.otrosiContratoActivo}`}>
                  <span />
                  <span className={v.otrosiTexto}>
                    <strong>{padreSeleccionado.consecutivo}</strong>
                    <span>{padreSeleccionado.tercero?.razonSocial ?? '—'}</span>
                  </span>
                  <Button type="button" variant="secondary" onClick={() => setPadreSeleccionado(null)}>Cambiar</Button>
                </div>
              ) : (
                categoria && (
                  <>
                    <label className={v.otrosiBuscador}>
                      <Search size={16} aria-hidden="true" />
                      <input type="search" placeholder="Consecutivo o tercero" value={padreBusqueda} onChange={(e) => setPadreBusqueda(e.target.value)} aria-label="Buscar contrato" />
                    </label>
                    <div className={`${v.otrosiLista} ${h.listaContratos}`} role="radiogroup" aria-label="Contratos completados">
                      {cargandoPadres ? (
                        <p className={v.otrosiAyuda}>Cargando…</p>
                      ) : padresFiltrados.length === 0 ? (
                        <p className={v.otrosiAyuda}>No hay contratos completados que coincidan.</p>
                      ) : (
                        padresFiltrados.map((s) => (
                          <label key={s.id} className={v.otrosiContrato} style={{ cursor: 'pointer' }}>
                            <input type="radio" name="contrato" className={v.otrosiRadio} checked={false} onChange={() => setPadreSeleccionado(s)} />
                            <span className={v.otrosiTexto}>
                              <strong>{s.consecutivo}</strong>
                              <span>{s.tercero?.razonSocial ?? '—'}</span>
                            </span>
                            <strong className={v.otrosiValor}>{s.valorFinal ? formatCurrency(s.valorFinal) : '—'}</strong>
                          </label>
                        ))
                      )}
                    </div>
                  </>
                )
              )}
              {errores.padreSeleccionado && <p className={h.error}>{errores.padreSeleccionado}</p>}

              <Field label="Tipo de otrosí" required>
                {(p) => (
                  <Select {...p} value={tipoOtrosi} onChange={(e) => setTipoOtrosi(e.target.value)}>
                    {TIPOS_OTROSI.map((t) => (
                      <option key={t} value={t}>{TIPO_SOLICITUD_LABELS[t] ?? t}</option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Número de otrosí" required error={errores.numeroOtrosi} helper="Ej. 4">
                {(p) => <TextInput {...p} inputMode="numeric" value={numeroOtrosi} onChange={(e) => setNumeroOtrosi(e.target.value.replace(/\D/g, ''))} />}
              </Field>
              {tipoOtrosi === 'OTROSI_TIEMPO_CANTIDAD' && (
                <Field label="Nuevo valor del contrato (COP)" required error={errores.valorFinal}>
                  {(p) => <TextInput {...p} inputMode="numeric" value={formatearMiles(valorFinal)} onChange={(e) => setValorFinal(soloDigitos(e.target.value))} placeholder="Ej: 15.000.000" />}
                </Field>
              )}
              {fechas}
            </section>
          )}
        </div>

        <aside className={v.estePaso} aria-label="Lo que falta">
          <h2>Lo que falta</h2>
          <ul>
            {pendientes.map(([label, ok]) => (
              <li key={label} className={ok ? v.estePasoOk : undefined}>
                <span className={v.estePasoMarca}>{ok ? '✓' : '•'}</span>
                <span>{label}</span>
              </li>
            ))}
          </ul>
          <p className={v.estePasoNota}>El registro queda como completado, sin pasar por las aprobaciones.</p>
        </aside>
      </div>

      <div className={`${f.pie} ${v.otrosiPie}`}>
        <Button type="button" variant="secondary" disabled={enviando} onClick={volver}>Cancelar</Button>
        <span style={{ flex: 1 }} />
        <Button type="submit" disabled={enviando}>{enviando ? 'Importando…' : 'Importar'}</Button>
      </div>
    </form>
  );
}
