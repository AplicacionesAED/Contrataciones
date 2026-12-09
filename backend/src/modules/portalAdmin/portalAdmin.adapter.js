// Adaptador de Contrataciones (Solicitudes) para la administracion desde el portal (contrato en
// Plataforma AED/docs/ADMIN-CENTRALIZADA.md). Varios roles por persona, permisos = FUNCIONALIDADES_DISPONIBLES
// (utils/permisos.js), funcionalidades adicionales por persona, cargo y telefono; cada rol tiene ademas su alcance de
// solicitudes (PROPIAS | FRENTE | TODAS). Reusa rol.service (renombrar actualiza usuarios, aprobadores por frente y desvios
// de workflow; borrar valida que no se use en ningun lado). Contrataciones no lleva auditoria propia de usuarios: el
// registro queda en la auditoria del portal.
const crypto = require('crypto');
const { Op } = require('sequelize');
const ApiError = require('../../utils/ApiError');
const { hashPassword } = require('../../utils/security');
const { FUNCIONALIDADES_DISPONIBLES } = require('../../utils/permisos');
const rolService = require('../rol/rol.service');
const Usuario = require('../usuario/usuario.model');
const Rol = require('../rol/rol.model');

const ALCANCES = [
  { valor: 'PROPIAS', etiqueta: 'Solo las que crea' },
  { valor: 'FRENTE', etiqueta: 'Las suyas, donde es responsable y las de sus frentes' },
  { valor: 'TODAS', etiqueta: 'Todas' },
];
const CLAVES = new Set(Object.keys(FUNCIONALIDADES_DISPONIBLES));

const rolPublico = (r, total) => ({ nombre: r.nombre, es_admin: Boolean(r.es_admin), permisos: r.permisos ?? [], campos: { alcance_solicitudes: r.alcance_solicitudes }, total_usuarios: total ?? 0 });

async function esquema() {
  const roles = await rolService.list();
  return {
    rolMultiple: true,
    funcionalidadesPorPersona: true,
    rolCampos: [{ clave: 'alcance_solicitudes', etiqueta: 'Qué solicitudes ve', tipo: 'opcion', opciones: ALCANCES, requerido: true, ayuda: 'Dentro de las secciones de solicitudes a las que el rol entra.' }],
    usuarioCampos: [
      { clave: 'cargo', etiqueta: 'Cargo', tipo: 'texto' },
      { clave: 'telefono', etiqueta: 'Teléfono', tipo: 'texto' },
    ],
    funcionalidades: Object.entries(FUNCIONALIDADES_DISPONIBLES).map(([clave, f]) => ({ clave, nombre: f.nombre, descripcion: f.descripcion })),
    roles: roles.map((r) => rolPublico(r, r.total_usuarios)),
  };
}

const publico = (u) => ({
  email: u.email, nombre: u.nombre, activo: u.activo, roles: u.roles ?? [],
  campos: { cargo: u.cargo ?? null, telefono: u.telefono ?? null }, funcionalidades_adicionales: u.funcionalidades_adicionales ?? [],
});

async function listarUsuarios() {
  return (await Usuario.findAll({ order: [['nombre', 'ASC']] })).map(publico);
}

function validarPermisos(permisos) {
  const malos = permisos.filter((c) => !CLAVES.has(c));
  if (malos.length) throw new ApiError(400, `Funcionalidades inexistentes en Contrataciones: ${malos.join(', ')}`);
}

const texto = (v, max) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));

async function guardarUsuario(email, datos) {
  if (!datos.roles.length) throw new ApiError(400, 'Contrataciones exige al menos un rol');
  const existentes = new Set((await Rol.findAll({ attributes: ['nombre'] })).map((r) => r.nombre));
  const faltan = datos.roles.filter((r) => !existentes.has(r));
  if (faltan.length) throw new ApiError(400, `Roles inexistentes en Contrataciones: ${faltan.join(', ')}`);
  if (datos.funcionalidades_adicionales) validarPermisos(datos.funcionalidades_adicionales);
  const valores = {
    nombre: datos.nombre,
    roles: datos.roles,
    ...(datos.funcionalidades_adicionales && { funcionalidades_adicionales: [...new Set(datos.funcionalidades_adicionales)] }),
    ...(datos.campos && { cargo: texto(datos.campos.cargo, 150), telefono: texto(datos.campos.telefono, 30) }),
    ...(datos.activo !== undefined && { activo: datos.activo }),
  };
  const usuario = await Usuario.findOne({ where: { email } });
  if (!usuario) {
    // La contraseña propia ya no se usa (el ingreso es por el portal): una aleatoria que nadie conoce.
    return publico(await Usuario.create({ email, activo: true, hashed_password: await hashPassword(crypto.randomBytes(32).toString('base64url')), ...valores }));
  }
  await usuario.update(valores);
  return publico(usuario);
}

async function cambiarActivo(email, activo) {
  const usuario = await Usuario.findOne({ where: { email } });
  if (!usuario || usuario.activo === activo) return { [activo ? 'reactivado' : 'desactivado']: false, existe: Boolean(usuario) };
  await usuario.update({ activo });
  return { [activo ? 'reactivado' : 'desactivado']: true, existe: true };
}

function datosRol({ nombre, permisos, campos }) {
  if (nombre !== undefined && nombre.length > 30) throw new ApiError(400, 'El nombre del rol admite máximo 30 caracteres en Contrataciones');
  if (permisos) validarPermisos(permisos);
  const alcance = campos?.alcance_solicitudes;
  if (alcance !== undefined && !ALCANCES.some((a) => a.valor === alcance)) throw new ApiError(400, 'Alcance de solicitudes inválido');
  return { ...(nombre !== undefined && { nombre }), ...(permisos && { permisos: [...new Set(permisos)] }), ...(alcance !== undefined && { alcance_solicitudes: alcance }) };
}

const contar = (nombre) => Usuario.count({ where: { roles: { [Op.contains]: [nombre] } } });

async function crearRol(datos) {
  const rol = await rolService.create(datosRol(datos));
  return rolPublico(rol, 0);
}

async function actualizarRol(nombre, datos) {
  const rol = await rolService.update(nombre, datosRol(datos));
  return rolPublico(rol, await contar(rol.nombre));
}

async function eliminarRol(nombre) {
  await rolService.remove(nombre);
  return { eliminado: true };
}

module.exports = {
  esquema, listarUsuarios, guardarUsuario, crearRol, actualizarRol, eliminarRol,
  desactivarUsuario: (email) => cambiarActivo(email, false),
  reactivarUsuario: (email) => cambiarActivo(email, true),
};
