'use strict';

// 2026-12-07 (pedido del usuario): en "Compras y Contrataciones" el Gerente o el revisor de Compras diligencian a mano el
// consecutivo de la orden. Es obligatorio para firmar y es el que sale en la casilla "OC #" del PDF de la orden de
// servicio; en la app la solicitud se sigue identificando con su `consecutivo` de siempre. Idempotente.
module.exports = {
  async up(queryInterface, Sequelize) {
    const columnas = await queryInterface.describeTable('solicitudes');
    if (!columnas.consecutivo_orden) await queryInterface.addColumn('solicitudes', 'consecutivo_orden', { type: Sequelize.STRING(60), allowNull: true });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('solicitudes', 'consecutivo_orden');
  },
};
