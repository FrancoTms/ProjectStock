-- AlterTable
ALTER TABLE `productos` ADD COLUMN `marca_id` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `marcas` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `nombre` VARCHAR(60) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizado_en` DATETIME(3) NOT NULL,

    UNIQUE INDEX `marcas_negocio_id_nombre_key`(`negocio_id`, `nombre`),
    UNIQUE INDEX `marcas_id_negocio_id_key`(`id`, `negocio_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `marcas` ADD CONSTRAINT `marcas_negocio_id_fkey` FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `productos` ADD CONSTRAINT `productos_marca_id_negocio_id_fkey` FOREIGN KEY (`marca_id`, `negocio_id`) REFERENCES `marcas`(`id`, `negocio_id`) ON DELETE RESTRICT ON UPDATE CASCADE;
