-- AlterTable
ALTER TABLE `planes` ADD COLUMN `eliminado_en` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `suscripciones` ADD COLUMN `precio_mensual` DECIMAL(12, 2) NULL;

-- Las empresas que ya existen quedan con el precio actual de su plan.
UPDATE `suscripciones` s
JOIN `planes` p ON p.`id` = s.`plan_id`
SET s.`precio_mensual` = p.`precio_mensual`;

-- CreateTable
CREATE TABLE `eventos_plan` (
    `id` VARCHAR(191) NOT NULL,
    `plan_id` VARCHAR(191) NOT NULL,
    `admin_id` VARCHAR(191) NOT NULL,
    `tipo` ENUM('EDICION', 'FIN_OFERTA', 'VUELTA_OFERTA', 'ELIMINACION') NOT NULL,
    `cambios` JSON NOT NULL,
    `empresas` INTEGER NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `eventos_plan_creado_en_idx`(`creado_en`),
    INDEX `eventos_plan_plan_id_idx`(`plan_id`),
    INDEX `eventos_plan_admin_id_idx`(`admin_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `eventos_plan` ADD CONSTRAINT `eventos_plan_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `planes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `eventos_plan` ADD CONSTRAINT `eventos_plan_admin_id_fkey` FOREIGN KEY (`admin_id`) REFERENCES `admins_plataforma`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
