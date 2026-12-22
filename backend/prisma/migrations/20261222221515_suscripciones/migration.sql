-- CreateTable
CREATE TABLE `suscripciones` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `plan_id` VARCHAR(191) NOT NULL,
    `plan_solicitado_id` VARCHAR(191) NULL,
    `solicitado_en` DATETIME(3) NULL,
    `estado` ENUM('ACTIVA', 'SUSPENDIDA', 'VENCIDA') NOT NULL DEFAULT 'ACTIVA',
    `inicia_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `vence_en` DATETIME(3) NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizado_en` DATETIME(3) NOT NULL,

    UNIQUE INDEX `suscripciones_negocio_id_key`(`negocio_id`),
    INDEX `suscripciones_plan_id_idx`(`plan_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `suscripciones` ADD CONSTRAINT `suscripciones_negocio_id_fkey` FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `suscripciones` ADD CONSTRAINT `suscripciones_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `planes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `suscripciones` ADD CONSTRAINT `suscripciones_plan_solicitado_id_fkey` FOREIGN KEY (`plan_solicitado_id`) REFERENCES `planes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
