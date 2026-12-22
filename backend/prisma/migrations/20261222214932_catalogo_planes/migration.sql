-- AlterTable
ALTER TABLE `usuarios` ADD COLUMN `plan_elegido_id` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `planes` (
    `id` VARCHAR(191) NOT NULL,
    `codigo` VARCHAR(30) NOT NULL,
    `nombre` VARCHAR(191) NOT NULL,
    `descripcion` VARCHAR(191) NULL,
    `precio_mensual` DECIMAL(12, 2) NULL,
    `usuarios_descripcion` VARCHAR(191) NOT NULL,
    `max_usuarios` INTEGER NULL,
    `max_administradores` INTEGER NULL,
    `max_sucursales` INTEGER NULL,
    `caracteristicas` JSON NOT NULL,
    `orden` INTEGER NOT NULL,
    `activo` BOOLEAN NOT NULL DEFAULT true,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizado_en` DATETIME(3) NOT NULL,

    UNIQUE INDEX `planes_codigo_key`(`codigo`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `usuarios` ADD CONSTRAINT `usuarios_plan_elegido_id_fkey` FOREIGN KEY (`plan_elegido_id`) REFERENCES `planes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
