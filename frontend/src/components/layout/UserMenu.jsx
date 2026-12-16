import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronsUpDown, LayoutGrid, LogOut, User } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext.jsx';
import styles from './UserMenu.module.css';

function initials(nombre) {
  return (nombre ?? '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

const nombrePerfil = (rol) => (rol ? rol.charAt(0) + rol.slice(1).toLowerCase().replaceAll('_', ' ') : null);

// Cuenta al pie del menu lateral (rediseno 2026-12-02, igual que Evaluaciones): avatar, nombre y perfil; el panel (hacia arriba)
// muestra el correo, el acceso al portal, "Mi perfil" y el cierre de sesion.
export function UserMenu() {
  const { usuario, logout, modo } = useAuth();
  // Con el portal activo y detras del gateway (/solicitudes/): hay un acceso al portal y el cierre de sesion termina en su login.
  const conPortal = modo !== 'off' && import.meta.env.BASE_URL !== '/';
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  if (!usuario) return null;

  function closeIfFocusLeft(event) {
    if (!containerRef.current?.contains(event.relatedTarget)) setOpen(false);
  }

  async function handleLogout() {
    setOpen(false);
    await logout();
    // El login ES el del portal (ruta absoluta del gateway), sin `next`: tras entrar de nuevo se llega a la landing, no a esta app.
    if (conPortal) window.location.assign('/login');
    else navigate('/login', { replace: true });
  }

  const perfil = usuario.esAdmin ? 'Administrador' : nombrePerfil(usuario.roles?.[0]);

  return (
    <div className={styles.pie}>
      {/* Acceso visible al portal, encima de la cuenta (solo detras del gateway, como el item "Portal AED" del menu). */}
      {conPortal && (
        <a href="/" className={styles.portal}>
          <span className={styles.portalIcono} aria-hidden="true">
            <LayoutGrid size={18} strokeWidth={1.75} />
          </span>
          <span className={styles.portalTexto}>
            <span className={styles.portalTitulo}>Portal AED</span>
            <span className={styles.portalSub}>Todas tus aplicaciones</span>
          </span>
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" className={styles.portalFlecha} />
        </a>
      )}
      <div ref={containerRef} className={styles.container} onBlurCapture={closeIfFocusLeft}>
        {open && (
          <div className={styles.panel} role="menu">
            <div className={styles.panelHeader}>
              <span className={styles.panelName}>{usuario.nombre}</span>
              <span className={styles.panelEmail}>{usuario.email}</span>
            </div>
            {conPortal && (
              <a href="/" role="menuitem" className={styles.item}>
                <LayoutGrid size={16} strokeWidth={1.75} aria-hidden="true" />
                Portal AED
              </a>
            )}
            <Link to="/perfil" role="menuitem" className={styles.item} onClick={() => setOpen(false)}>
              <User size={16} strokeWidth={1.75} aria-hidden="true" />
              Mi perfil
            </Link>
            <button type="button" role="menuitem" className={styles.item} onClick={handleLogout}>
              <LogOut size={16} strokeWidth={1.75} aria-hidden="true" />
              Cerrar sesión
            </button>
          </div>
        )}
        <button type="button" className={styles.trigger} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((prev) => !prev)}>
          <span className={styles.avatar} aria-hidden="true">
            {initials(usuario.nombre)}
          </span>
          <span className={styles.texto}>
            <span className={styles.name}>{usuario.nombre}</span>
            {perfil && <span className={styles.rol}>{perfil}</span>}
          </span>
          <ChevronsUpDown size={16} strokeWidth={1.75} aria-hidden="true" className={styles.caret} />
        </button>
      </div>
    </div>
  );
}
