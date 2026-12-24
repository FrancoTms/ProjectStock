-- AlterTable
ALTER TABLE `productos` ADD COLUMN `categoria_id` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `categorias` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `nombre` VARCHAR(60) NOT NULL,
    `categoria_padre_id` VARCHAR(191) NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizado_en` DATETIME(3) NOT NULL,

    INDEX `categorias_negocio_id_nombre_idx`(`negocio_id`, `nombre`),
    UNIQUE INDEX `categorias_id_negocio_id_key`(`id`, `negocio_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `categorias` ADD CONSTRAINT `categorias_negocio_id_fkey` FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `categorias` ADD CONSTRAINT `categorias_categoria_padre_id_negocio_id_fkey` FOREIGN KEY (`categoria_padre_id`, `negocio_id`) REFERENCES `categorias`(`id`, `negocio_id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `productos` ADD CONSTRAINT `productos_categoria_id_negocio_id_fkey` FOREIGN KEY (`categoria_id`, `negocio_id`) REFERENCES `categorias`(`id`, `negocio_id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Permiso nuevo: lo reciben los Administradores de las empresas que ya existen. El
-- Dueño tiene todos siempre, y las empresas nuevas lo traen del catálogo del código.
INSERT INTO `permisos` (`id`, `codigo`, `modulo`, `descripcion`)
VALUES (UUID(), 'categorias.gestionar', 'Stock', 'Crear, editar y eliminar categorías');

INSERT INTO `roles_permisos` (`rol_id`, `permiso_id`, `negocio_id`)
SELECT r.`id`, p.`id`, r.`negocio_id`
FROM `roles` r JOIN `permisos` p ON p.`codigo` = 'categorias.gestionar'
WHERE r.`clave` = 'ADMINISTRADOR';
