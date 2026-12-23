-- CreateIndex
CREATE UNIQUE INDEX `invitaciones_id_negocio_id_key` ON `invitaciones`(`id`, `negocio_id`);

-- CreateTable
CREATE TABLE `invitaciones_sucursales` (
    `invitacion_id` VARCHAR(191) NOT NULL,
    `sucursal_id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,

    INDEX `invitaciones_sucursales_negocio_id_idx`(`negocio_id`),
    PRIMARY KEY (`invitacion_id`, `sucursal_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `invitaciones_sucursales` ADD CONSTRAINT `invitaciones_sucursales_invitacion_id_negocio_id_fkey` FOREIGN KEY (`invitacion_id`, `negocio_id`) REFERENCES `invitaciones`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invitaciones_sucursales` ADD CONSTRAINT `invitaciones_sucursales_sucursal_id_negocio_id_fkey` FOREIGN KEY (`sucursal_id`, `negocio_id`) REFERENCES `sucursales`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Conserva la sucursal de las invitaciones que ya existan.
INSERT INTO `invitaciones_sucursales` (`invitacion_id`, `sucursal_id`, `negocio_id`)
SELECT i.`id`, i.`sucursal_id`, i.`negocio_id`
FROM `invitaciones` i
JOIN `sucursales` s ON s.`id` = i.`sucursal_id` AND s.`negocio_id` = i.`negocio_id`;

-- DropForeignKey
ALTER TABLE `invitaciones` DROP FOREIGN KEY `invitaciones_sucursal_id_fkey`;

-- DropIndex
DROP INDEX `invitaciones_sucursal_id_fkey` ON `invitaciones`;

-- AlterTable
ALTER TABLE `invitaciones` DROP COLUMN `sucursal_id`;
