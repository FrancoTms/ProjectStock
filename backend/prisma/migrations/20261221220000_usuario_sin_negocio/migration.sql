-- El correo pasa a ser único en todo el sistema y el usuario puede existir sin
-- negocio ni rol: se registra primero y crea (o se suma a) su negocio después.

-- CreateIndex
-- Va primero a propósito: si ya hay un mismo correo repetido en varios negocios,
-- la migración falla acá, antes de modificar nada.
CREATE UNIQUE INDEX `usuarios_email_key` ON `usuarios`(`email`);

-- DropIndex
DROP INDEX `usuarios_negocio_id_email_key` ON `usuarios`;

-- DropForeignKey
ALTER TABLE `usuarios` DROP FOREIGN KEY `usuarios_rol_id_fkey`;

-- DropIndex
DROP INDEX `usuarios_rol_id_fkey` ON `usuarios`;

-- DropForeignKey
ALTER TABLE `usuarios_sucursales` DROP FOREIGN KEY `usuarios_sucursales_usuario_id_fkey`;

-- DropForeignKey
ALTER TABLE `usuarios_sucursales` DROP FOREIGN KEY `usuarios_sucursales_sucursal_id_fkey`;

-- DropIndex
DROP INDEX `usuarios_sucursales_sucursal_id_fkey` ON `usuarios_sucursales`;

-- AlterTable
ALTER TABLE `usuarios` MODIFY `negocio_id` VARCHAR(191) NULL,
    MODIFY `rol_id` VARCHAR(191) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `usuarios_id_negocio_id_key` ON `usuarios`(`id`, `negocio_id`);

-- CreateIndex
CREATE UNIQUE INDEX `roles_id_negocio_id_key` ON `roles`(`id`, `negocio_id`);

-- CreateIndex
CREATE UNIQUE INDEX `sucursales_id_negocio_id_key` ON `sucursales`(`id`, `negocio_id`);

-- AddForeignKey
ALTER TABLE `usuarios` ADD CONSTRAINT `usuarios_rol_id_negocio_id_fkey` FOREIGN KEY (`rol_id`, `negocio_id`) REFERENCES `roles`(`id`, `negocio_id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `usuarios_sucursales` ADD CONSTRAINT `usuarios_sucursales_usuario_id_negocio_id_fkey` FOREIGN KEY (`usuario_id`, `negocio_id`) REFERENCES `usuarios`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `usuarios_sucursales` ADD CONSTRAINT `usuarios_sucursales_sucursal_id_negocio_id_fkey` FOREIGN KEY (`sucursal_id`, `negocio_id`) REFERENCES `sucursales`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;
