-- DropForeignKey
ALTER TABLE `invitaciones` DROP FOREIGN KEY `invitaciones_rol_id_fkey`;

-- DropForeignKey
ALTER TABLE `roles_permisos` DROP FOREIGN KEY `roles_permisos_rol_id_fkey`;

-- DropIndex
DROP INDEX `invitaciones_rol_id_fkey` ON `invitaciones`;

-- AddForeignKey
ALTER TABLE `roles_permisos` ADD CONSTRAINT `roles_permisos_rol_id_negocio_id_fkey` FOREIGN KEY (`rol_id`, `negocio_id`) REFERENCES `roles`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invitaciones` ADD CONSTRAINT `invitaciones_rol_id_negocio_id_fkey` FOREIGN KEY (`rol_id`, `negocio_id`) REFERENCES `roles`(`id`, `negocio_id`) ON DELETE RESTRICT ON UPDATE CASCADE;
