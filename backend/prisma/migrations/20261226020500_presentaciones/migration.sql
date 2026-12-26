-- AlterTable
ALTER TABLE `codigos_barras` ADD COLUMN `presentacion_id` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `movimientos_stock` ADD COLUMN `bultos` INTEGER NULL,
    ADD COLUMN `presentacion` VARCHAR(80) NULL;

-- CreateTable
CREATE TABLE `presentaciones` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `producto_id` VARCHAR(191) NOT NULL,
    `nombre` VARCHAR(50) NOT NULL,
    `unidades` DECIMAL(12, 3) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `presentaciones_producto_id_negocio_id_idx`(`producto_id`, `negocio_id`),
    UNIQUE INDEX `presentaciones_id_producto_id_key`(`id`, `producto_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `codigos_barras_presentacion_id_producto_id_key` ON `codigos_barras`(`presentacion_id`, `producto_id`);

-- AddForeignKey
ALTER TABLE `codigos_barras` ADD CONSTRAINT `codigos_barras_presentacion_id_producto_id_fkey` FOREIGN KEY (`presentacion_id`, `producto_id`) REFERENCES `presentaciones`(`id`, `producto_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `presentaciones` ADD CONSTRAINT `presentaciones_producto_id_negocio_id_fkey` FOREIGN KEY (`producto_id`, `negocio_id`) REFERENCES `productos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

