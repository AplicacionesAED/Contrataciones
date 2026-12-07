'use strict';

// 2026-12-07 (pedido del usuario): el consecutivo de las solicitudes ya no lleva "SOL-" adelante, tampoco las que ya
// existen, en Directa e Indirecta: "SOL-D-ODS-BK-ISLALAGUNA-006" -> "D-ODS-BK-ISLALAGUNA-006", "SOL-ODS-BK-KALA1-003" ->
// "ODS-BK-KALA1-003". Las claves de `contador_consecutivos` nunca llevaron el prefijo, así que la numeración sigue igual.
// Idempotente: solo toca filas que todavía empiezan por "SOL-". Si al quitar el prefijo el valor chocara con otro
// consecutivo que ya existe (no debería haber ninguno), esa fila se deja como está para no tumbar el arranque.
// También se corrige el texto de las notificaciones ya enviadas, para que nombren el consecutivo vigente.
// Las carpetas de Google Drive se renombran aparte: scripts/renombrarCarpetasSinSol.js.
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      UPDATE solicitudes s
         SET consecutivo = substring(s.consecutivo from 5)
       WHERE s.consecutivo LIKE 'SOL-%'
         AND NOT EXISTS (SELECT 1 FROM solicitudes o WHERE o.consecutivo = substring(s.consecutivo from 5))
    `);
    await queryInterface.sequelize.query(`
      UPDATE notificaciones
         SET titulo = regexp_replace(titulo, '\\mSOL-', '', 'g'),
             mensaje = regexp_replace(mensaje, '\\mSOL-', '', 'g')
       WHERE titulo ~ '\\mSOL-' OR mensaje ~ '\\mSOL-'
    `);
  },

  // Vuelve a poner el prefijo a los consecutivos (el texto de las notificaciones no se restaura).
  async down(queryInterface) {
    await queryInterface.sequelize.query(`UPDATE solicitudes SET consecutivo = 'SOL-' || consecutivo WHERE consecutivo NOT LIKE 'SOL-%'`);
  },
};
