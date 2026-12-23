-- AlterTable
ALTER TABLE `sucursales` ADD COLUMN `solo_consulta` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `suscripciones` ADD COLUMN `baja_aplica_en` DATETIME(3) NULL,
    ADD COLUMN `baja_conserva_sucursales` JSON NULL,
    ADD COLUMN `baja_conserva_usuarios` JSON NULL,
    ADD COLUMN `plan_baja_id` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `usuarios` ADD COLUMN `desactivado_por_plan` BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE `suscripciones` ADD CONSTRAINT `suscripciones_plan_baja_id_fkey` FOREIGN KEY (`plan_baja_id`) REFERENCES `planes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE `eventos_empresa` MODIFY `admin_id` VARCHAR(191) NULL;

