-- CreateTable
CREATE TABLE `eventos_empresa` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `admin_id` VARCHAR(191) NOT NULL,
    `tipo` ENUM('SUSPENSION', 'REACTIVACION', 'CAMBIO_PLAN') NOT NULL,
    `motivo` VARCHAR(300) NULL,
    `plan_anterior_id` VARCHAR(191) NULL,
    `plan_nuevo_id` VARCHAR(191) NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `eventos_empresa_negocio_id_creado_en_idx`(`negocio_id`, `creado_en`),
    INDEX `eventos_empresa_admin_id_idx`(`admin_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `eventos_empresa` ADD CONSTRAINT `eventos_empresa_negocio_id_fkey` FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `eventos_empresa` ADD CONSTRAINT `eventos_empresa_admin_id_fkey` FOREIGN KEY (`admin_id`) REFERENCES `admins_plataforma`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `eventos_empresa` ADD CONSTRAINT `eventos_empresa_plan_anterior_id_fkey` FOREIGN KEY (`plan_anterior_id`) REFERENCES `planes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `eventos_empresa` ADD CONSTRAINT `eventos_empresa_plan_nuevo_id_fkey` FOREIGN KEY (`plan_nuevo_id`) REFERENCES `planes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

