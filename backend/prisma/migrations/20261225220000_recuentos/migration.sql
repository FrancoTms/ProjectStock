-- CreateTable
CREATE TABLE `recuentos` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `sucursal_id` VARCHAR(191) NOT NULL,
    `alcance` ENUM('TOTAL', 'CATEGORIA', 'SELECCION') NOT NULL,
    `categoria` VARCHAR(130) NULL,
    `estado` ENUM('EN_CURSO', 'FINALIZADO', 'CANCELADO') NOT NULL DEFAULT 'EN_CURSO',
    `ocultar_stock` BOOLEAN NOT NULL DEFAULT false,
    `observacion` VARCHAR(300) NULL,
    `iniciado_por_id` VARCHAR(191) NULL,
    `iniciado_por` VARCHAR(255) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `cerrado_por_id` VARCHAR(191) NULL,
    `cerrado_por` VARCHAR(255) NULL,
    `cerrado_en` DATETIME(3) NULL,

    INDEX `recuentos_negocio_id_creado_en_idx`(`negocio_id`, `creado_en`),
    INDEX `recuentos_sucursal_id_estado_idx`(`sucursal_id`, `estado`),
    UNIQUE INDEX `recuentos_id_negocio_id_key`(`id`, `negocio_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recuento_items` (
    `recuento_id` VARCHAR(191) NOT NULL,
    `producto_id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `contado` DECIMAL(12, 3) NULL,
    `stock_al_contar` DECIMAL(12, 3) NULL,
    `contado_en` DATETIME(3) NULL,
    `agregado` BOOLEAN NOT NULL DEFAULT false,

    INDEX `recuento_items_negocio_id_idx`(`negocio_id`),
    PRIMARY KEY (`recuento_id`, `producto_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recuento_contadores` (
    `recuento_id` VARCHAR(191) NOT NULL,
    `producto_id` VARCHAR(191) NOT NULL,
    `usuario_id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `autor` VARCHAR(255) NOT NULL,

    INDEX `recuento_contadores_negocio_id_idx`(`negocio_id`),
    PRIMARY KEY (`recuento_id`, `producto_id`, `usuario_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `recuentos` ADD CONSTRAINT `recuentos_negocio_id_fkey` FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recuentos` ADD CONSTRAINT `recuentos_sucursal_id_negocio_id_fkey` FOREIGN KEY (`sucursal_id`, `negocio_id`) REFERENCES `sucursales`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recuentos` ADD CONSTRAINT `recuentos_iniciado_por_id_fkey` FOREIGN KEY (`iniciado_por_id`) REFERENCES `usuarios`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recuentos` ADD CONSTRAINT `recuentos_cerrado_por_id_fkey` FOREIGN KEY (`cerrado_por_id`) REFERENCES `usuarios`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recuento_items` ADD CONSTRAINT `recuento_items_recuento_id_negocio_id_fkey` FOREIGN KEY (`recuento_id`, `negocio_id`) REFERENCES `recuentos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recuento_items` ADD CONSTRAINT `recuento_items_producto_id_negocio_id_fkey` FOREIGN KEY (`producto_id`, `negocio_id`) REFERENCES `productos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recuento_contadores` ADD CONSTRAINT `recuento_contadores_recuento_id_producto_id_fkey` FOREIGN KEY (`recuento_id`, `producto_id`) REFERENCES `recuento_items`(`recuento_id`, `producto_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recuento_contadores` ADD CONSTRAINT `recuento_contadores_usuario_id_negocio_id_fkey` FOREIGN KEY (`usuario_id`, `negocio_id`) REFERENCES `usuarios`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

