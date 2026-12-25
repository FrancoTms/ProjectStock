-- CreateTable
CREATE TABLE `historial_precios` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `producto_id` VARCHAR(191) NOT NULL,
    `usuario_id` VARCHAR(191) NULL,
    `autor` VARCHAR(255) NOT NULL,
    `origen` ENUM('MANUAL', 'MASIVO', 'COMPRA', 'IMPORTACION') NOT NULL,
    `costo_anterior` DECIMAL(12, 2) NULL,
    `costo_nuevo` DECIMAL(12, 2) NULL,
    `precio_anterior` DECIMAL(12, 2) NOT NULL,
    `precio_nuevo` DECIMAL(12, 2) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `historial_precios_negocio_id_producto_id_creado_en_idx`(`negocio_id`, `producto_id`, `creado_en`),
    INDEX `historial_precios_usuario_id_idx`(`usuario_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `historial_precios` ADD CONSTRAINT `historial_precios_negocio_id_fkey` FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `historial_precios` ADD CONSTRAINT `historial_precios_producto_id_negocio_id_fkey` FOREIGN KEY (`producto_id`, `negocio_id`) REFERENCES `productos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `historial_precios` ADD CONSTRAINT `historial_precios_usuario_id_fkey` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
