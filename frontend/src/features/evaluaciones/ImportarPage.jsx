// Importación de evaluaciones en dos pasos (de la app Evaluaciones; en Contratación ya no se importan contratos ni proveedores): el archivo se lee y se previsualiza (no se guarda nada) y luego se aplica lo revisado.
import { importacionesApi } from '../../api/evaluaciones.js';
import { useCarga } from './comunes/hooks.js';
import { fechaHora } from './comunes/formato.js';
import { ImportarHistorico, ImportarMensual, ImportarPdf, TituloPaso } from './Importadores.jsx';
import { BackLink } from '../../components/ui/BackLink.jsx';
import p from '../../components/ui/Pagina.module.css';
import s from './Importar.module.css';
import { useVistaEnUrl } from '../../hooks/useVistaEnUrl';

const SECCIONES = [
  { clave: 'mensual', detalle: 'Seguimientos por pestaña', titulo: 'Informe mensual', ayuda: 'Libro con una hoja por obra: OBRA/ETAPA, FECHA y la tabla de contratistas con sus 6 calificaciones de 1 a 5. Cada fila se registra como una evaluación de seguimiento y se valida contra el total del archivo (columna K).', Componente: ImportarMensual },
  { clave: 'pdf', detalle: 'Uno o varios PDF', titulo: 'PDF de evaluaciones', ayuda: 'PDF de evaluaciones del sistema anterior: se leen razón social, NIT, frente, etapa, puntaje total y fecha. Revisa cada uno antes de agregarlo.', Componente: ImportarPdf },
  { clave: 'historico', detalle: 'Excel exportado del cuadro', titulo: 'Base histórica', ayuda: 'La base maestra de SharePoint (las mismas columnas que exporta el cuadro maestro; la columna CONTRATO o SOLICITUD se cruza con el consecutivo de la solicitud). Cada fila crea hasta tres evaluaciones (E.I, E.S y E.F).', Componente: ImportarHistorico },
];

const TIPOS_HISTORIAL = { INFORME_MENSUAL: 'Informe mensual', PDF: 'PDF', HISTORICO: 'Base histórica' };

export default function ImportarPage() {
  const [seccion, setSeccion] = useVistaEnUrl(['mensual', 'pdf', 'historico'], 'mensual');
  const historial = useCarga(() => importacionesApi.historial(), []);
  const actual = SECCIONES.find((x) => x.clave === seccion);
  const Componente = actual.Componente;

  return (
    <div className={p.page}>
      <BackLink to="/evaluaciones">Evaluaciones</BackLink>
      <div className={p.header}>
        <div className={p.headerText}>
          <h1 className={p.title}>Importar evaluaciones</h1>
          <p className={p.subtitle}>Sube un archivo, revisa lo que encontró y luego aplica. Nada se guarda hasta que tú lo confirmes; los archivos no se guardan en el servidor.</p>
        </div>
      </div>
      <section className={`${p.card} ${s.paso}`}>
        <TituloPaso n={1}>Qué quieres importar</TituloPaso>
        <div role="group" aria-label="Tipo de archivo" className={s.tipos}>
          {SECCIONES.map((x) => (
            <button key={x.clave} type="button" aria-pressed={seccion === x.clave} className={`${s.tipo} ${seccion === x.clave ? s.tipoActivo : ''}`} onClick={() => setSeccion(x.clave)}>
              <strong>{x.titulo}</strong>
              <span>{x.detalle}</span>
            </button>
          ))}
        </div>
      </section>
      <Componente key={seccion} ayuda={actual.ayuda} onAplicado={historial.recargar} />
      <section className={p.card}>
        <h2 className={p.cardTitle}>Importaciones recientes</h2>
        {!historial.data?.length ? (
          <p className={s.vacio}>Aún no hay importaciones.</p>
        ) : (
          <div className={p.tableWrap} data-lenis-prevent>
            <table className={p.table}>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Tipo</th>
                  <th>Archivo</th>
                  <th>Resultado</th>
                  <th>Usuario</th>
                </tr>
              </thead>
              <tbody>
                {historial.data.map((i) => (
                  <tr key={i.id}>
                    <td className={p.nowrap}>{fechaHora(i.fecha)}</td>
                    <td>{TIPOS_HISTORIAL[i.tipo] ?? i.tipo}</td>
                    <td className={p.ellipsis}>{i.archivo ?? '—'}</td>
                    <td>
                      {Object.entries(i.resumen ?? {})
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(' · ')}
                    </td>
                    <td>{i.usuario ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
