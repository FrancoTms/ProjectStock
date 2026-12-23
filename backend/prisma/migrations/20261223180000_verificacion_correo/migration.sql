-- AlterTable
ALTER TABLE `usuarios` ADD COLUMN `email_verificado` BOOLEAN NOT NULL DEFAULT false;

-- Las cuentas que ya existen no recibieron el enlace: quedan verificadas.
UPDATE `usuarios` SET `email_verificado` = true;

-- CreateTable
CREATE TABLE `verificaciones_correo` (
    `id` VARCHAR(191) NOT NULL,
    `usuario_id` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `token_hash` VARCHAR(191) NOT NULL,
    `expira_en` DATETIME(3) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `verificaciones_correo_token_hash_key`(`token_hash`),
    INDEX `verificaciones_correo_usuario_id_idx`(`usuario_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `verificaciones_correo` ADD CONSTRAINT `verificaciones_correo_usuario_id_fkey` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
