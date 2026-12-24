-- AlterTable
ALTER TABLE `productos` ADD COLUMN `con_variantes` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `orden_variante` INTEGER NULL,
    ADD COLUMN `precio_propio` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `producto_padre_id` VARCHAR(191) NULL,
    ADD COLUMN `variante` VARCHAR(160) NULL;

-- CreateTable
CREATE TABLE `atributos_producto` (
    `producto_id` VARCHAR(191) NOT NULL,
    `posicion` INTEGER NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `nombre` VARCHAR(30) NOT NULL,

    INDEX `atributos_producto_negocio_id_idx`(`negocio_id`),
    PRIMARY KEY (`producto_id`, `posicion`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `valores_variante` (
    `variante_id` VARCHAR(191) NOT NULL,
    `posicion` INTEGER NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `valor` VARCHAR(50) NOT NULL,

    INDEX `valores_variante_negocio_id_idx`(`negocio_id`),
    PRIMARY KEY (`variante_id`, `posicion`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `productos_producto_padre_id_variante_key` ON `productos`(`producto_padre_id`, `variante`);

-- AddForeignKey
ALTER TABLE `productos` ADD CONSTRAINT `productos_producto_padre_id_negocio_id_fkey` FOREIGN KEY (`producto_padre_id`, `negocio_id`) REFERENCES `productos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `atributos_producto` ADD CONSTRAINT `atributos_producto_producto_id_negocio_id_fkey` FOREIGN KEY (`producto_id`, `negocio_id`) REFERENCES `productos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `valores_variante` ADD CONSTRAINT `valores_variante_variante_id_negocio_id_fkey` FOREIGN KEY (`variante_id`, `negocio_id`) REFERENCES `productos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

