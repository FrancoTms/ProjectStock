-- AlterTable
ALTER TABLE `movimientos_stock` ADD COLUMN `anula_id` VARCHAR(191) NULL,
    MODIFY `tipo` ENUM('CARGA_INICIAL', 'AJUSTE', 'TRANSFERENCIA_SALIDA', 'TRANSFERENCIA_ENTRADA', 'TRANSFERENCIA_CANCELADA', 'MERMA', 'ANULACION') NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX `movimientos_stock_id_negocio_id_key` ON `movimientos_stock`(`id`, `negocio_id`);

-- CreateIndex
CREATE UNIQUE INDEX `movimientos_stock_anula_id_negocio_id_key` ON `movimientos_stock`(`anula_id`, `negocio_id`);

-- AddForeignKey
ALTER TABLE `movimientos_stock` ADD CONSTRAINT `movimientos_stock_anula_id_negocio_id_fkey` FOREIGN KEY (`anula_id`, `negocio_id`) REFERENCES `movimientos_stock`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;
