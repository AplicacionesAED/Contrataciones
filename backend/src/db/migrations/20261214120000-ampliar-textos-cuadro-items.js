'use strict';

// 2026-12-14: al enviar una orden de servicio, guardar el cuadro comparativo falló con un error 500 (7 intentos de la
// misma solicitud): lo más probable es un texto de "Actividad" o "Alcance" de más de 300 caracteres pegado desde Excel.
// Actividad y alcance pasan a TEXT (sin límite práctico) y el código y la unidad se amplían; el upsert del cuadro valida
// esos dos últimos con un mensaje claro (cuadroComparativo.js). Ampliar una columna no toca los datos existentes.
const TABLA = 'cuadro_comparativo_items';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn(TABLA, 'actividad', { type: Sequelize.TEXT, allowNull: false });
    await queryInterface.changeColumn(TABLA, 'alcance', { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.changeColumn(TABLA, 'codigo_item', { type: Sequelize.STRING(100), allowNull: true });
    await queryInterface.changeColumn(TABLA, 'codigo_insumo', { type: Sequelize.STRING(100), allowNull: true });
    await queryInterface.changeColumn(TABLA, 'unidad', { type: Sequelize.STRING(60), allowNull: true });
  },

  // Volver a los tamaños anteriores solo funciona si ningún dato los supera.
  async down(queryInterface, Sequelize) {
    await queryInterface.changeColumn(TABLA, 'unidad', { type: Sequelize.STRING(30), allowNull: true });
    await queryInterface.changeColumn(TABLA, 'codigo_insumo', { type: Sequelize.STRING(50), allowNull: true });
    await queryInterface.changeColumn(TABLA, 'codigo_item', { type: Sequelize.STRING(50), allowNull: true });
    await queryInterface.changeColumn(TABLA, 'alcance', { type: Sequelize.STRING(300), allowNull: true });
    await queryInterface.changeColumn(TABLA, 'actividad', { type: Sequelize.STRING(300), allowNull: false });
  },
};
