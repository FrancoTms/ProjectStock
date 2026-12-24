-- AlterTable
ALTER TABLE `eventos_empresa` ADD COLUMN `vence_en` DATETIME(3) NULL,
    MODIFY `tipo` ENUM('SUSPENSION', 'REACTIVACION', 'CAMBIO_PLAN', 'PAGO') NOT NULL;

-- AlterTable
ALTER TABLE `suscripciones` ADD COLUMN `aviso_vencimiento` VARCHAR(20) NULL;

-- CreateIndex
CREATE INDEX `suscripciones_vence_en_idx` ON `suscripciones`(`vence_en`);
