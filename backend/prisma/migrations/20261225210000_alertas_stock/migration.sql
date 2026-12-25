-- AlterTable
ALTER TABLE `stock` ADD COLUMN `alerta_desde` DATETIME(3) NULL,
    ADD COLUMN `alerta_sin_stock` BOOLEAN NOT NULL DEFAULT false;
