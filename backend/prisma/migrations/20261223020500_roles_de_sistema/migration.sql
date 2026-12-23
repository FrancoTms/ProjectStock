-- AlterTable
ALTER TABLE `roles` ADD COLUMN `clave` VARCHAR(30) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `roles_negocio_id_clave_key` ON `roles`(`negocio_id`, `clave`);


-- El Dueño ya existía como único rol de sistema.
UPDATE `roles` SET `clave` = 'DUENO' WHERE `es_sistema` = true AND `nombre` = 'Dueño';

-- El rol Encargado solo está en el plan Completo. El seed no modifica los planes
-- que ya existen, así que se agrega acá.
UPDATE `planes`
SET `funciones` = JSON_ARRAY_APPEND(`funciones`, '$', 'ROL_ENCARGADO')
WHERE `codigo` = 'COMPLETO' AND NOT JSON_CONTAINS(`funciones`, '"ROL_ENCARGADO"');
