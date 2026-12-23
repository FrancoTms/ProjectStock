-- AlterTable
ALTER TABLE `invitaciones` ADD COLUMN `enviada_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

-- Las que ya existen: el enlace siempre venció 72 horas después de enviarse.
UPDATE `invitaciones` SET `enviada_en` = DATE_SUB(`expira_en`, INTERVAL 72 HOUR);
