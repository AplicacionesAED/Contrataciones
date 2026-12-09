// Los usuarios y roles de esta aplicacion se administran en el portal AED (Administracion > Aplicaciones), ver
// Plataforma AED/docs/ADMIN-CENTRALIZADA.md. Reemplaza a las antiguas pantallas de Usuarios y Roles.
export default function AdministradoEnPortal() {
  return (
    <section style={{ maxWidth: 560, margin: '48px auto', padding: 32, border: '1px solid #e4e7ec', borderRadius: 12, background: '#fff', textAlign: 'center' }}>
      <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>Usuarios y roles se administran en el portal</h1>
      <p style={{ margin: '0 0 20px', color: '#475467', lineHeight: 1.5 }}>
        Quién entra a esta aplicación, con qué rol y qué puede hacer cada rol se gestiona ahora desde la administración del portal AED.
      </p>
      <a href="/admin/aplicaciones" style={{ display: 'inline-block', padding: '10px 18px', borderRadius: 8, background: '#2f3bd9', color: '#fff', textDecoration: 'none', fontWeight: 600 }}>
        Ir a la administración del portal
      </a>
    </section>
  );
}
