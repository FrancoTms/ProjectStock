-- CreateTable
CREATE TABLE `productos` (
    `id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `sku` VARCHAR(50) NOT NULL,
    `nombre` VARCHAR(150) NOT NULL,
    `descripcion` VARCHAR(1000) NULL,
    `unidad_medida` ENUM('UNIDAD', 'KG', 'G', 'LITRO', 'ML', 'METRO') NOT NULL,
    `precio_costo` DECIMAL(12, 2) NULL,
    `precio_venta` DECIMAL(12, 2) NOT NULL,
    `alicuota_iva` DECIMAL(5, 2) NULL,
    `activo` BOOLEAN NOT NULL DEFAULT true,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizado_en` DATETIME(3) NOT NULL,

    INDEX `productos_negocio_id_nombre_idx`(`negocio_id`, `nombre`),
    UNIQUE INDEX `productos_negocio_id_sku_key`(`negocio_id`, `sku`),
    UNIQUE INDEX `productos_id_negocio_id_key`(`id`, `negocio_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `codigos_barras` (
    `producto_id` VARCHAR(191) NOT NULL,
    `codigo` VARCHAR(50) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `codigos_barras_negocio_id_codigo_idx`(`negocio_id`, `codigo`),
    PRIMARY KEY (`producto_id`, `codigo`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock` (
    `producto_id` VARCHAR(191) NOT NULL,
    `sucursal_id` VARCHAR(191) NOT NULL,
    `negocio_id` VARCHAR(191) NOT NULL,
    `cantidad` DECIMAL(12, 3) NOT NULL DEFAULT 0,

    INDEX `stock_negocio_id_idx`(`negocio_id`),
    PRIMARY KEY (`producto_id`, `sucursal_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `productos` ADD CONSTRAINT `productos_negocio_id_fkey` FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `codigos_barras` ADD CONSTRAINT `codigos_barras_producto_id_negocio_id_fkey` FOREIGN KEY (`producto_id`, `negocio_id`) REFERENCES `productos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock` ADD CONSTRAINT `stock_producto_id_negocio_id_fkey` FOREIGN KEY (`producto_id`, `negocio_id`) REFERENCES `productos`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock` ADD CONSTRAINT `stock_sucursal_id_negocio_id_fkey` FOREIGN KEY (`sucursal_id`, `negocio_id`) REFERENCES `sucursales`(`id`, `negocio_id`) ON DELETE CASCADE ON UPDATE CASCADE;
