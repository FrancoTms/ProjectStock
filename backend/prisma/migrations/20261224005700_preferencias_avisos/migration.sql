-- AlterTable
ALTER TABLE `avisos_usuarios` ADD COLUMN `en_sistema` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `enviar_correo_en` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `preferencias_avisos` (
    `usuario_id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `tipo` VARCHAR(40) NOT NULL,
    `sistema` BOOLEAN NOT NULL,
    `correo` BOOLEAN NOT NULL,

    INDEX `preferencias_avisos_negocio_id_idx`(`negocio_id`),
    PRIMARY KEY (`usuario_id`, `tipo`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `avisos_usuarios_enviar_correo_en_idx` ON `avisos_usuarios`(`enviar_correo_en`);

-- AddForeignKey
ALTER TABLE `preferencias_avisos` ADD CONSTRAINT `preferencias_avisos_usuario_id_negocio_id_fkey` FOREIGN KEY (`usuario_id`, `negocio_id`) REFERENCES `usuarios`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;
