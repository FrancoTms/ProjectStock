-- AlterTable
ALTER TABLE `usuarios` ADD COLUMN `es_compartida` BOOLEAN NOT NULL DEFAULT false;

-- Cada empleado con su propia cuenta solo en el plan Completo. El seed no
-- modifica los planes que ya existen, así que se agrega acá.
UPDATE `planes`
SET `funciones` = JSON_ARRAY_APPEND(`funciones`, '$', 'CUENTAS_INDIVIDUALES')
WHERE `codigo` = 'COMPLETO' AND NOT JSON_CONTAINS(`funciones`, '"CUENTAS_INDIVIDUALES"');
