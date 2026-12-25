-- CreateTable
CREATE TABLE `movimientos_stock` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `producto_id` VARCHAR(191) NOT NULL,
    `sucursal_id` VARCHAR(191) NOT NULL,
    `usuario_id` VARCHAR(191) NULL,
    `autor` VARCHAR(255) NOT NULL,
    `tipo` ENUM('CARGA_INICIAL') NOT NULL,
    `cantidad` DECIMAL(12, 3) NOT NULL,
    `stock_resultante` DECIMAL(12, 3) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `movimientos_stock_negocio_id_producto_id_creado_en_idx`(`negocio_id`, `producto_id`, `creado_en`),
    INDEX `movimientos_stock_producto_id_sucursal_id_idx`(`producto_id`, `sucursal_id`),
    INDEX `movimientos_stock_usuario_id_idx`(`usuario_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `movimientos_stock` ADD CONSTRAINT `movimientos_stock_negocio_id_fkey` FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `movimientos_stock` ADD CONSTRAINT `movimientos_stock_producto_id_negocio_id_fkey` FOREIGN KEY (`producto_id`, `negocio_id`) REFERENCES `productos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `movimientos_stock` ADD CONSTRAINT `movimientos_stock_sucursal_id_negocio_id_fkey` FOREIGN KEY (`sucursal_id`, `negocio_id`) REFERENCES `sucursales`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `movimientos_stock` ADD CONSTRAINT `movimientos_stock_usuario_id_fkey` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

