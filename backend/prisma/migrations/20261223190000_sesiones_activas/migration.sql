-- AlterTable
ALTER TABLE `sesiones` ADD COLUMN `dispositivo` VARCHAR(60) NULL,
    ADD COLUMN `ultima_actividad` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

-- De las sesiones ya abiertas solo se sabe cuándo empezaron: el dato se corrige
-- la próxima vez que se usen.
UPDATE `sesiones` SET `ultima_actividad` = `creado_en`;
