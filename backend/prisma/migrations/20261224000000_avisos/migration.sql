-- CreateTable
CREATE TABLE `avisos` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `sucursal_id` VARCHAR(191) NULL,
    `tipo` VARCHAR(40) NOT NULL,
    `titulo` VARCHAR(150) NOT NULL,
    `mensaje` VARCHAR(500) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `avisos_negocio_id_idx`(`negocio_id`),
    UNIQUE INDEX `avisos_id_negocio_id_key`(`id`, `negocio_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `avisos_usuarios` (
    `aviso_id` VARCHAR(191) NOT NULL,
    `usuario_id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `recibido_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `leido_en` DATETIME(3) NULL,

    INDEX `avisos_usuarios_usuario_id_recibido_en_idx`(`usuario_id`, `recibido_en`),
    INDEX `avisos_usuarios_negocio_id_idx`(`negocio_id`),
    PRIMARY KEY (`aviso_id`, `usuario_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `avisos` ADD CONSTRAINT `avisos_negocio_id_fkey` FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `avisos` ADD CONSTRAINT `avisos_sucursal_id_negocio_id_fkey` FOREIGN KEY (`sucursal_id`, `negocio_id`) REFERENCES `sucursales`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `avisos_usuarios` ADD CONSTRAINT `avisos_usuarios_aviso_id_negocio_id_fkey` FOREIGN KEY (`aviso_id`, `negocio_id`) REFERENCES `avisos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `avisos_usuarios` ADD CONSTRAINT `avisos_usuarios_usuario_id_negocio_id_fkey` FOREIGN KEY (`usuario_id`, `negocio_id`) REFERENCES `usuarios`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;
