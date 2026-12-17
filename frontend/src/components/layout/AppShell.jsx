// Marco de la app (rediseño 2026-12-02, mockups aprobados; mismo marco que SIGER y Evaluaciones): menu lateral plano con el logo,
// encabezado con buscador (Ctrl K), campana de notificaciones y el boton "Nueva solicitud", y la cuenta al pie del menu. Las
// entradas salen de MENU (utils/navModulos.jsx), filtradas por permiso. En pantallas angostas el menu se abre encima del
// contenido con el boton ☰; en las demas queda fijo en todas las pantallas (2026-12-17).
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ReactLenis } from 'lenis/react';
import { Menu, Plus } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext.jsx';
import { usuarioTienePermiso } from '../../utils/permisos.js';
import { MENU } from '../../utils/navModulos.jsx';
import { getDashboardResumen } from '../../api/dashboard.js';
import { getModo } from '../../api/auth.js';
import { ErrorBoundary, SinConexionUso } from '../estados/index.js';
import { UserMenu } from './UserMenu.jsx';
import { NotificacionesBell } from './NotificacionesBell.jsx';
import { Buscador } from './Buscador.jsx';
import styles from './AppShell.module.css';

const CADA_DOS_MINUTOS = 120000;
const enRuta = (pathname, base) => (base === '/' ? pathname === '/' : pathname === base || pathname.startsWith(`${base}/`));

export function AppShell() {
  const location = useLocation();
  const { usuario } = useAuth();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [porAtender, setPorAtender] = useState({});

  const permitido = (d) => (d.soloAdmin ? usuario?.esAdmin : !d.permiso || usuario?.esAdmin || usuarioTienePermiso(usuario, d.permiso));
  const bloques = MENU.map((bloque) =>
    bloque
      .map((item) => {
        const destino = item.destinos.find(permitido);
        return destino ? { ...item, to: destino.to, activo: item.bases.some((b) => enRuta(location.pathname, b)) } : null;
      })
      .filter(Boolean),
  ).filter((bloque) => bloque.length > 0);

  // Numero rojo de cada categoria de solicitudes: las que esperan una accion de esta persona (mismo dato que "Requiere tu atención" de Inicio).
  useEffect(() => {
    let vigente = true;
    const cargar = () =>
      getDashboardResumen()
        .then((r) => vigente && setPorAtender(r.data?.atencion?.porCategoria ?? {}))
        .catch(() => {});
    cargar();
    const id = setInterval(cargar, CADA_DOS_MINUTOS);
    return () => {
      vigente = false;
      clearInterval(id);
    };
  }, []);

  // El menu flotante se cierra al cambiar de pantalla y con Escape.
  useEffect(() => setMenuAbierto(false), [location.pathname]);
  useEffect(() => {
    if (!menuAbierto) return undefined;
    const alTeclear = (e) => e.key === 'Escape' && setMenuAbierto(false);
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [menuAbierto]);

  // Defensa contra un bug real (2026-09-18): esta app nunca debe scrollear la
  // pagina nativa -- el unico scroll real vive en `.scrollArea` (Lenis, ver
  // index.css#html,body { overflow: hidden }). `overflow: hidden` bloquea el
  // scroll del usuario pero NO que el propio navegador mueva `scrollTop` de
  // <html>/<body> (por ejemplo al devolver el foco a un elemento fuera de la
  // vista); eso desincroniza el contenido que Lenis ya movio y la barra lateral
  // y el topbar "desaparecen". Si `window` llega a moverse, se revierte al toque.
  useEffect(() => {
    function resetStrayScroll() {
      if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
    }
    window.addEventListener('scroll', resetStrayScroll, { passive: true });
    return () => window.removeEventListener('scroll', resetStrayScroll);
  }, []);

  // "Nueva solicitud" crea en la categoria que se esta viendo (Indirectas si se esta en su listado); si no, en la primera permitida.
  const categorias = location.pathname.startsWith('/solicitudes-indirectas') ? ['indirectas', 'directas'] : ['directas', 'indirectas'];
  const categoriaNueva = categorias.find((c) => usuarioTienePermiso(usuario, `crear_solicitudes_${c}`));
  const nueva = categoriaNueva ? `/solicitudes-${categoriaNueva}/nueva` : null;

  return (
    <div className={styles.shell}>
      <button type="button" className={`${styles.backdrop} ${menuAbierto ? styles.backdropAbierto : ''}`} aria-label="Cerrar menú" tabIndex={menuAbierto ? 0 : -1} onClick={() => setMenuAbierto(false)} />
      <aside className={`${styles.sidebar} ${menuAbierto ? styles.sidebarAbierto : ''}`}>
        <div className={styles.brand}>
          <img className={styles.brandLogo} src={`${import.meta.env.BASE_URL}aed-logo.png`} alt="aed" />
          <span className={styles.brandName}>Contrataciones</span>
        </div>
        <nav className={styles.nav} aria-label="Menú principal">
          {bloques.map((bloque, i) => (
            <div key={bloque[0].label} className={`${styles.bloque} ${i > 0 ? styles.bloqueSeparado : ''}`}>
              {bloque.map((item) => {
                const Icono = item.icon;
                const contador = item.contador ? (porAtender[item.contador] ?? 0) : 0;
                return (
                  <NavLink key={item.label} to={item.to} end className={`${styles.item} ${item.activo ? styles.itemActivo : ''}`} aria-current={item.activo ? 'page' : undefined}>
                    <Icono size={18} strokeWidth={1.8} aria-hidden="true" />
                    {item.label}
                    {contador > 0 && (
                      <span className={styles.contador} aria-label={`${contador} esperan tu acción`}>
                        {contador}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
        <UserMenu />
      </aside>
      <main className={styles.main}>
        <div className={styles.topbar}>
          <button type="button" className={styles.menuToggle} onClick={() => setMenuAbierto((v) => !v)} aria-label="Abrir menú" aria-expanded={menuAbierto}>
            <Menu size={20} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <Buscador />
          <span className={styles.espacio} />
          <NotificacionesBell />
          {nueva && (
            <Link to={nueva} className={styles.cta}>
              <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
              <span>Nueva solicitud</span>
            </Link>
          )}
        </div>
        <ReactLenis root={false} className={styles.scrollArea} options={{ smoothWheel: true }}>
          {/* Franja "Sin conexión" (no bloquea) y error de una pantalla sin tumbar el marco. Sin rutas diferidas: no hace falta Suspense. */}
          <SinConexionUso probar={getModo} />
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </ReactLenis>
      </main>
    </div>
  );
}
