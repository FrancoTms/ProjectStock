-- AlterTable
ALTER TABLE `negocios` ADD COLUMN `baja_en` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `eventos_empresa` MODIFY `tipo` ENUM('SUSPENSION', 'REACTIVACION', 'CAMBIO_PLAN', 'PAGO', 'ALTA', 'INVITACION', 'ACTIVACION', 'BAJA', 'BAJA_REVERTIDA') NOT NULL;

-- Las que ya estaban de baja: no se sabe desde cuándo, así que cuenta su último cambio.
UPDATE `negocios` SET `baja_en` = `actualizado_en` WHERE `estado` = 'BAJA';
