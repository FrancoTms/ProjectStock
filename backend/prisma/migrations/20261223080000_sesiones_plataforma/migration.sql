-- AlterTable
ALTER TABLE `admins_plataforma` ADD COLUMN `bloqueado_hasta` DATETIME(3) NULL,
    ADD COLUMN `intentos_fallidos` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `ultimo_acceso` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `sesiones_plataforma` (
    `id` VARCHAR(191) NOT NULL,
    `admin_id` VARCHAR(191) NOT NULL,
    `expira_en` DATETIME(3) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sesiones_plataforma_admin_id_idx`(`admin_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sesiones_plataforma` ADD CONSTRAINT `sesiones_plataforma_admin_id_fkey` FOREIGN KEY (`admin_id`) REFERENCES `admins_plataforma`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

