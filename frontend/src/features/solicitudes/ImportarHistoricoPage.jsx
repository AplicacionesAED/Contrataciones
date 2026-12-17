// 2026-09-25, pedido explícito del usuario (corrección de la primera
// versión): esta pantalla es SOLO para importar un Contrato u Orden de
// Servicio histórico -- ya no pregunta Directa/Indirecta (llega como prop de
// la ruta, `/solicitudes-directas|indirectas/importar-historico`, mismo
// patrón que NuevaContratoPage/NuevaOrdenServicioPage con "Nueva solicitud")
// y ya no ofrece Otrosí ni los 5 tipos de Trámite viejo -- ver
// ImportarOtrosiHistoricoPage.jsx para esos dos casos (pantalla aparte,
// sigue viviendo en /solicitudes/importar-historico, enlazada desde
// OtrosiForm.jsx). Una vez elegido Contrato/Orden de Servicio, esta página
// se reemplaza por completo por el mismo SolicitudForm.jsx que usa la
// creación en vivo (historico=true) -- ya se adapta solo a Directa/Indirecta
// (secciones, tipos de contrato, Cronograma solo Indirecta, Memoria solo
// Directa, etc.), nada de eso se reimplementa acá.
//
// Rediseño 2026-12-17: mismas tarjetas que "Nueva solicitud" (Nueva.module.css) y el menú lateral fijo, como el resto de la app.
import { useState } from 'react';
import { ClipboardList, FileSignature } from 'lucide-react';
import { SolicitudForm } from './SolicitudForm.jsx';
import { BackLink } from '../../components/ui/BackLink.jsx';
import { categoriaSlug, CATEGORIA_LABELS } from '../../utils/solicitudes.js';
import p from '../../components/ui/Pagina.module.css';
import n from './Nueva.module.css';

// Mismo candado que NuevaSolicitudTipoPage.jsx -- en Directa ya no existe el
// tipo "Contrato" (solo Orden de Servicio, con el mismo formato).
const TIPOS = [
  { tipo: 'CONTRATO', titulo: 'Contrato', icono: FileSignature, desc: 'Contratación de obra, diseño o servicios con un tercero.', soloIndirecta: true },
  { tipo: 'ORDEN_SERVICIO', titulo: 'Orden de Servicio', icono: ClipboardList, desc: 'Servicios puntuales de menor alcance que un contrato.' },
];

export function ImportarHistoricoPage({ categoria }) {
  const [tipo, setTipo] = useState('');

  // Reemplaza TODA la página por el formulario completo, igual que crear una
  // solicitud nueva -- para cambiar de tipo, "Solicitudes" (BackLink del
  // propio SolicitudForm) vuelve al listado, mismo patrón que al crear.
  if (tipo) return <SolicitudForm tipoSolicitud={tipo} categoria={categoria} historico />;

  const opciones = TIPOS.filter((t) => !t.soloIndirecta || categoria !== 'DIRECTA');

  return (
    <div className={p.page}>
      <BackLink to={`/solicitudes-${categoriaSlug(categoria)}`}>Solicitudes {categoriaSlug(categoria)}</BackLink>
      <div className={p.headerText}>
        <h1 className={p.title}>Importar registro histórico · {CATEGORIA_LABELS[categoria]}</h1>
        <p className={p.subtitle}>
          Registra un contrato u orden de servicio anterior a este sistema, ya completado, con la misma información que una solicitud real.
        </p>
      </div>
      <div className={n.grid}>
        {opciones.map((t) => {
          const Icono = t.icono;
          return (
            <button key={t.tipo} type="button" className={n.card} onClick={() => setTipo(t.tipo)}>
              <span className={`${n.icono} ${n.icono_azul}`}>
                <Icono size={20} aria-hidden="true" />
              </span>
              <span className={n.cuerpo}>
                <strong className={n.titulo}>{t.titulo}</strong>
                <span className={n.desc}>{t.desc}</span>
              </span>
              <span className={n.necesitas}>Queda registrado como completado, sin pasar por las aprobaciones.</span>
              <span className={n.empezar}>Empezar ›</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
