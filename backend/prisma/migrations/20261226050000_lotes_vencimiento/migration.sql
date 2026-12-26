-- AlterTable
ALTER TABLE `productos` ADD COLUMN `controla_vencimiento` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `lotes` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `producto_id` VARCHAR(191) NOT NULL,
    `sucursal_id` VARCHAR(191) NOT NULL,
    `codigo` VARCHAR(50) NOT NULL,
    `vencimiento` DATE NOT NULL,
    `cantidad` DECIMAL(12, 3) NOT NULL DEFAULT 0,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `lotes_negocio_id_vencimiento_idx`(`negocio_id`, `vencimiento`),
    UNIQUE INDEX `lotes_id_negocio_id_key`(`id`, `negocio_id`),
    UNIQUE INDEX `lotes_producto_id_sucursal_id_codigo_vencimiento_key`(`producto_id`, `sucursal_id`, `codigo`, `vencimiento`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `movimiento_lotes` (
    `movimiento_id` VARCHAR(191) NOT NULL,
    `lote_id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `cantidad` DECIMAL(12, 3) NOT NULL,

    INDEX `movimiento_lotes_negocio_id_idx`(`negocio_id`),
    PRIMARY KEY (`movimiento_id`, `lote_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `lotes` ADD CONSTRAINT `lotes_producto_id_negocio_id_fkey` FOREIGN KEY (`producto_id`, `negocio_id`) REFERENCES `productos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lotes` ADD CONSTRAINT `lotes_sucursal_id_negocio_id_fkey` FOREIGN KEY (`sucursal_id`, `negocio_id`) REFERENCES `sucursales`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `movimiento_lotes` ADD CONSTRAINT `movimiento_lotes_movimiento_id_negocio_id_fkey` FOREIGN KEY (`movimiento_id`, `negocio_id`) REFERENCES `movimientos_stock`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `movimiento_lotes` ADD CONSTRAINT `movimiento_lotes_lote_id_negocio_id_fkey` FOREIGN KEY (`lote_id`, `negocio_id`) REFERENCES `lotes`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;
