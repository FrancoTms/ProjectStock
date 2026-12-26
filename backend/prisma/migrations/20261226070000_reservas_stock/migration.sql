-- CreateTable
CREATE TABLE `reservas` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `producto_id` VARCHAR(191) NOT NULL,
    `sucursal_id` VARCHAR(191) NOT NULL,
    `cantidad` DECIMAL(12, 3) NOT NULL,
    `referencia` VARCHAR(120) NOT NULL,
    `vencimiento` DATE NOT NULL,
    `creada_por_id` VARCHAR(191) NULL,
    `creada_por` VARCHAR(255) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `cancelada_por_id` VARCHAR(191) NULL,
    `cancelada_por` VARCHAR(255) NULL,
    `cancelada_en` DATETIME(3) NULL,

    INDEX `reservas_negocio_id_vencimiento_idx`(`negocio_id`, `vencimiento`),
    INDEX `reservas_producto_id_sucursal_id_vencimiento_idx`(`producto_id`, `sucursal_id`, `vencimiento`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `reservas` ADD CONSTRAINT `reservas_negocio_id_fkey` FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reservas` ADD CONSTRAINT `reservas_producto_id_negocio_id_fkey` FOREIGN KEY (`producto_id`, `negocio_id`) REFERENCES `productos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reservas` ADD CONSTRAINT `reservas_sucursal_id_negocio_id_fkey` FOREIGN KEY (`sucursal_id`, `negocio_id`) REFERENCES `sucursales`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reservas` ADD CONSTRAINT `reservas_creada_por_id_fkey` FOREIGN KEY (`creada_por_id`) REFERENCES `usuarios`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reservas` ADD CONSTRAINT `reservas_cancelada_por_id_fkey` FOREIGN KEY (`cancelada_por_id`) REFERENCES `usuarios`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Permiso nuevo: lo reciben los Administradores y los Encargados de las empresas que ya
-- existen. El Dueño tiene todos siempre, y las empresas nuevas lo traen del catálogo del
-- código. Al Empleado se lo da el administrador, como los demás permisos para operar.
INSERT INTO `permisos` (`id`, `codigo`, `modulo`, `descripcion`)
VALUES (UUID(), 'stock.reservar', 'Stock', 'Reservar stock para un cliente y cancelar reservas');

INSERT INTO `roles_permisos` (`rol_id`, `permiso_id`, `negocio_id`)
SELECT r.`id`, p.`id`, r.`negocio_id`
FROM `roles` r JOIN `permisos` p ON p.`codigo` = 'stock.reservar'
WHERE r.`clave` IN ('ADMINISTRADOR', 'ENCARGADO')
  -- No sirve sin stock.ver: no se le da a un rol al que se lo quitaron.
  AND EXISTS (
    SELECT 1 FROM `roles_permisos` rp JOIN `permisos` v ON v.`id` = rp.`permiso_id`
    WHERE rp.`rol_id` = r.`id` AND v.`codigo` = 'stock.ver');
