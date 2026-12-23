-- AlterTable
ALTER TABLE `negocios` ADD COLUMN `moneda` CHAR(3) NOT NULL DEFAULT 'ARS',
    ADD COLUMN `stock_negativo` ENUM('NO_PERMITIR', 'PERMITIR_CON_AVISO') NOT NULL DEFAULT 'NO_PERMITIR',
    ADD COLUMN `zona_horaria` VARCHAR(40) NOT NULL DEFAULT 'America/Argentina/Buenos_Aires';
