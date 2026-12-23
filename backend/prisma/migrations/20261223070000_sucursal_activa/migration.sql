-- AlterTable
ALTER TABLE `usuarios` ADD COLUMN `sucursal_activa_id` VARCHAR(191) NULL;

-- AddForeignKey
ALTER TABLE `usuarios` ADD CONSTRAINT `usuarios_sucursal_activa_id_fkey` FOREIGN KEY (`sucursal_activa_id`) REFERENCES `sucursales`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

