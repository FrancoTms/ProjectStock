-- AlterTable
ALTER TABLE `movimientos_stock` ADD COLUMN `transferencia_id` VARCHAR(191) NULL,
    MODIFY `tipo` ENUM('CARGA_INICIAL', 'AJUSTE', 'TRANSFERENCIA_SALIDA', 'TRANSFERENCIA_ENTRADA', 'TRANSFERENCIA_CANCELADA') NOT NULL;

-- CreateTable
CREATE TABLE `transferencias` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `origen_id` VARCHAR(191) NOT NULL,
    `destino_id` VARCHAR(191) NOT NULL,
    `estado` ENUM('EN_TRANSITO', 'RECIBIDA', 'CANCELADA') NOT NULL DEFAULT 'EN_TRANSITO',
    `observacion` VARCHAR(300) NULL,
    `enviada_por_id` VARCHAR(191) NULL,
    `enviada_por` VARCHAR(255) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `cerrada_por_id` VARCHAR(191) NULL,
    `cerrada_por` VARCHAR(255) NULL,
    `cerrada_en` DATETIME(3) NULL,

    INDEX `transferencias_negocio_id_creado_en_idx`(`negocio_id`, `creado_en`),
    INDEX `transferencias_origen_id_estado_idx`(`origen_id`, `estado`),
    INDEX `transferencias_destino_id_estado_idx`(`destino_id`, `estado`),
    UNIQUE INDEX `transferencias_id_negocio_id_key`(`id`, `negocio_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `transferencia_items` (
    `transferencia_id` VARCHAR(191) NOT NULL,
    `producto_id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `cantidad` DECIMAL(12, 3) NOT NULL,

    INDEX `transferencia_items_negocio_id_idx`(`negocio_id`),
    PRIMARY KEY (`transferencia_id`, `producto_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `movimientos_stock` ADD CONSTRAINT `movimientos_stock_transferencia_id_negocio_id_fkey` FOREIGN KEY (`transferencia_id`, `negocio_id`) REFERENCES `transferencias`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `transferencias` ADD CONSTRAINT `transferencias_negocio_id_fkey` FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `transferencias` ADD CONSTRAINT `transferencias_origen_id_negocio_id_fkey` FOREIGN KEY (`origen_id`, `negocio_id`) REFERENCES `sucursales`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `transferencias` ADD CONSTRAINT `transferencias_destino_id_negocio_id_fkey` FOREIGN KEY (`destino_id`, `negocio_id`) REFERENCES `sucursales`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `transferencias` ADD CONSTRAINT `transferencias_enviada_por_id_fkey` FOREIGN KEY (`enviada_por_id`) REFERENCES `usuarios`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `transferencias` ADD CONSTRAINT `transferencias_cerrada_por_id_fkey` FOREIGN KEY (`cerrada_por_id`) REFERENCES `usuarios`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `transferencia_items` ADD CONSTRAINT `transferencia_items_transferencia_id_negocio_id_fkey` FOREIGN KEY (`transferencia_id`, `negocio_id`) REFERENCES `transferencias`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `transferencia_items` ADD CONSTRAINT `transferencia_items_producto_id_negocio_id_fkey` FOREIGN KEY (`producto_id`, `negocio_id`) REFERENCES `productos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;
