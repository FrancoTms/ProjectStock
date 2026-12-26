-- AlterTable
ALTER TABLE `lotes` ADD COLUMN `aviso_vencimiento` VARCHAR(20) NULL;

-- AlterTable
ALTER TABLE `negocios` ADD COLUMN `dias_aviso_vencimiento` INTEGER NOT NULL DEFAULT 30;
