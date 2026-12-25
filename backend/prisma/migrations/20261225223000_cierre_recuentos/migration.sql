-- AlterTable
ALTER TABLE `movimientos_stock` ADD COLUMN `recuento_id` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `recuento_items` ADD COLUMN `costo` DECIMAL(12, 2) NULL,
    ADD COLUMN `recontar` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `recuentos` ADD COLUMN `resuelto_en` DATETIME(3) NULL,
    ADD COLUMN `resuelto_por` VARCHAR(255) NULL,
    ADD COLUMN `resuelto_por_id` VARCHAR(191) NULL,
    MODIFY `estado` ENUM('EN_CURSO', 'FINALIZADO', 'CANCELADO', 'APROBADO', 'DESCARTADO') NOT NULL DEFAULT 'EN_CURSO';

-- AddForeignKey
ALTER TABLE `movimientos_stock` ADD CONSTRAINT `movimientos_stock_recuento_id_negocio_id_fkey` FOREIGN KEY (`recuento_id`, `negocio_id`) REFERENCES `recuentos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recuentos` ADD CONSTRAINT `recuentos_resuelto_por_id_fkey` FOREIGN KEY (`resuelto_por_id`) REFERENCES `usuarios`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

