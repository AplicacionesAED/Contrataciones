// Nueva solicitud (rediseno 2026-10-09). Era un picker pelado de 3-4 tarjetas. Problemas reales que se corrigen:
//  - En Solicitudes DIRECTAS todo es Orden de Servicio y las ordenes no admiten otrosi: las tarjetas de otrosi llevaban
//    a un buscador que SIEMPRE salia vacio (OtrosiForm descarta las ordenes de servicio). Ahora aparecen deshabilitadas
//    con la razon, en vez de un callejon sin salida.
//  - No se sabia que hacia falta para cada tipo: cada tarjeta lista lo que vas a necesitar.
//  - Los borradores propios quedaban perdidos: ahora se ofrecen para continuarlos.
//  - "Importar registro historico" solo se alcanzaba desde la lista: ahora tambien desde aqui.
// Rediseno 2026-12-02 (mockup "Nueva solicitud"): borradores en una tarjeta con "Continuar", tarjetas de tipo con icono de color,
// lo que vas a necesitar y "Empezar". Directas e Indirectas siguen en paginas separadas (sin selector de categoria).
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ClipboardList, FileSignature, CalendarClock, FilePen, History, Ban } from 'lucide-react';
import { listSolicitudes } from '../../api/solicitudes.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { BackLink } from '../../components/ui/BackLink.jsx';
import { categoriaSlug, CATEGORIA_LABELS, TIPO_SOLICITUD_LABELS, formatCurrency } from '../../utils/solicitudes.js';
import p from '../../components/ui/Pagina.module.css';
import n from './Nueva.module.css';

const TIPOS = [
  {
    slug: 'contrato',
    titulo: 'Contrato',
    icono: FileSignature,
    tono: 'azul',
    desc: 'Contratación de obra, diseño o servicios con un tercero.',
    necesitas: ['Frente(s) de trabajo', 'Contratista aprobado', 'Cuadro comparativo y cotización', 'Cronograma'],
    soloIndirecta: true,
  },
  {
    slug: 'orden-servicio',
    titulo: 'Orden de Servicio',
    icono: ClipboardList,
    tono: 'azul',
    desc: 'Servicios puntuales de menor alcance que un contrato.',
    necesitas: ['Frente(s) de trabajo', 'Contratista aprobado', 'Cuadro comparativo y cotización'],
  },
  {
    slug: 'otrosi-tiempo',
    titulo: 'Otrosí por Tiempo',
    icono: CalendarClock,
    tono: 'ambar',
    desc: 'Extiende el plazo de un contrato ya completado.',
    necesitas: ['Un contrato completado', 'Nueva fecha de fin en el cronograma'],
    otrosi: true,
  },
  {
    slug: 'otrosi-tiempo-cantidad',
    titulo: 'Otrosí Tiempo, Cantidad y/o Modificación',
    icono: FilePen,
    tono: 'verde',
    desc: 'Extiende el plazo y/o modifica el valor de un contrato completado.',
    necesitas: ['Un contrato completado', 'Nuevo valor (si cambia)', 'Nueva fecha de fin en el cronograma'],
    otrosi: true,
  },
];

function haceCuanto(fecha) {
  if (!fecha) return null;
  const dias = Math.floor((Date.now() - new Date(fecha).getTime()) / 86400000);
  if (dias <= 0) return 'guardado hoy';
  if (dias === 1) return 'guardado ayer';
  return `guardado hace ${dias} días`;
}

export function NuevaSolicitudTipoPage({ categoria }) {
  const navigate = useNavigate();
  const { usuario } = useAuth();
  const slug = categoriaSlug(categoria);
  const base = `/solicitudes-${slug}/nueva`;
  const tipos = TIPOS.filter((t) => !t.soloIndirecta || categoria !== 'DIRECTA');
  const [borradores, setBorradores] = useState([]);

  useEffect(() => {
    listSolicitudes({ categoria })
      .then((res) => setBorradores(res.data.filter((s) => s.estado === 'BORRADOR' && s.solicitanteId === Number(usuario?.id))))
      .catch(() => setBorradores([]));
  }, [categoria, usuario?.id]);

  return (
    <div className={p.page}>
      <BackLink to={`/solicitudes-${slug}`}>Solicitudes {slug}</BackLink>
      <div className={p.headerText}>
        <h1 className={p.title}>Nueva solicitud {CATEGORIA_LABELS[categoria]?.toLowerCase()}</h1>
        <p className={p.subtitle}>Elige qué vas a pedir. Te decimos qué necesitas tener a mano antes de empezar; puedes guardar un borrador y seguir después.</p>
      </div>

      {borradores.length > 0 && (
        <section className={p.lista} aria-label="Borradores">
          <div className={p.listaCabeza}>
            <h2 className={p.listaTitulo}>Continúa un borrador</h2>
            <span className={n.contador}>{borradores.length === 1 ? '1 sin enviar' : `${borradores.length} sin enviar`}</span>
          </div>
          {borradores.slice(0, 5).map((b) => (
            <Link key={b.id} to={`/solicitudes/${b.id}/editar`} className={n.borrador}>
              <span className={n.borradorTexto}>
                <strong>
                  {TIPO_SOLICITUD_LABELS[b.tipo] ?? b.tipo} · <span className={n.consecutivo}>{b.consecutivo ?? 'Sin número aún'}</span>
                </strong>
                <span>{[b.tercero?.razonSocial ?? 'sin contratista', haceCuanto(b.actualizadoEn)].filter(Boolean).join(' · ')}</span>
              </span>
              <span className={n.borradorValor}>{b.valorFinal ? formatCurrency(b.valorFinal) : '—'}</span>
              <span className={n.continuar}>Continuar ›</span>
            </Link>
          ))}
        </section>
      )}

      <div className={n.grid}>
        {tipos.map((t) => {
          const Icono = t.icono;
          const bloqueado = categoria === 'DIRECTA' && t.otrosi;
          if (bloqueado) {
            return (
              <div key={t.slug} className={`${n.card} ${n.cardBloqueada}`} aria-disabled="true">
                <span className={`${n.icono} ${n.icono_gris}`}>
                  <Ban size={20} aria-hidden="true" />
                </span>
                <span className={n.cuerpo}>
                  <strong className={n.titulo}>{t.titulo}</strong>
                  <span className={n.desc}>No disponible en Solicitudes Directas: las órdenes de servicio no admiten otrosí.</span>
                </span>
              </div>
            );
          }
          return (
            <button key={t.slug} type="button" className={n.card} onClick={() => navigate(`${base}/${t.slug}`)}>
              <span className={`${n.icono} ${n[`icono_${t.tono}`]}`}>
                <Icono size={20} aria-hidden="true" />
              </span>
              <span className={n.cuerpo}>
                <strong className={n.titulo}>{t.titulo}</strong>
                <span className={n.desc}>{t.desc}</span>
              </span>
              <span className={n.necesitas}>Vas a necesitar: {t.necesitas.join(', ').toLowerCase()}.</span>
              <span className={n.empezar}>Empezar ›</span>
            </button>
          );
        })}
      </div>

      <p className={n.historico}>
        <History size={16} aria-hidden="true" /> ¿Es un contrato u orden que ya se firmó por fuera?{' '}
        <Link to={`/solicitudes-${slug}/importar-historico`}>Impórtalo como registro histórico</Link>
      </p>
    </div>
  );
}
