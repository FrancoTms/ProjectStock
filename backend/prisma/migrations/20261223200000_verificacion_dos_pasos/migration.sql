-- AlterTable
ALTER TABLE `usuarios` ADD COLUMN `dos_pasos_desde` DATETIME(3) NULL,
    ADD COLUMN `dos_pasos_secreto` VARCHAR(191) NULL,
    ADD COLUMN `dos_pasos_ultimo` INTEGER NULL;

-- CreateTable
CREATE TABLE `codigos_recuperacion` (
    `id` VARCHAR(191) NOT NULL,
    `usuario_id` VARCHAR(191) NOT NULL,
    `codigo_hash` VARCHAR(191) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `codigos_recuperacion_usuario_id_codigo_hash_key`(`usuario_id`, `codigo_hash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `codigos_recuperacion` ADD CONSTRAINT `codigos_recuperacion_usuario_id_fkey` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
