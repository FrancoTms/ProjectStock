-- AlterTable
ALTER TABLE `movimientos_stock` ADD COLUMN `costo_unitario` DECIMAL(12, 2) NULL,
    MODIFY `tipo` ENUM('CARGA_INICIAL', 'AJUSTE', 'TRANSFERENCIA_SALIDA', 'TRANSFERENCIA_ENTRADA', 'TRANSFERENCIA_CANCELADA', 'MERMA') NOT NULL,
    MODIFY `motivo` ENUM('ERROR_DE_CARGA', 'DIFERENCIA_DE_RECUENTO', 'DEVOLUCION', 'OTRO', 'ROTURA', 'VENCIDO', 'ROBO', 'CONSUMO_INTERNO') NULL;

-- CreateIndex
CREATE INDEX `movimientos_stock_negocio_id_tipo_creado_en_idx` ON `movimientos_stock`(`negocio_id`, `tipo`, `creado_en`);
