-- AlterTable
ALTER TABLE `movimientos_stock` MODIFY `tipo` ENUM('CARGA_INICIAL', 'AJUSTE', 'TRANSFERENCIA_SALIDA', 'TRANSFERENCIA_ENTRADA', 'TRANSFERENCIA_CANCELADA', 'TRANSFERENCIA_DIFERENCIA', 'MERMA', 'ANULACION') NOT NULL,
    MODIFY `motivo` ENUM('ERROR_DE_CARGA', 'DIFERENCIA_DE_RECUENTO', 'DEVOLUCION', 'OTRO', 'ROTURA', 'VENCIDO', 'ROBO', 'CONSUMO_INTERNO', 'FALTANTE') NULL;

-- AlterTable
ALTER TABLE `transferencia_items` ADD COLUMN `destino_diferencia` ENUM('MERMA', 'ORIGEN') NULL,
    ADD COLUMN `motivo_diferencia` ENUM('ERROR_DE_CARGA', 'DIFERENCIA_DE_RECUENTO', 'DEVOLUCION', 'OTRO', 'ROTURA', 'VENCIDO', 'ROBO', 'CONSUMO_INTERNO', 'FALTANTE') NULL,
    ADD COLUMN `recibida` DECIMAL(12, 3) NULL;

-- AlterTable
ALTER TABLE `transferencias` ADD COLUMN `observacion_recepcion` VARCHAR(300) NULL;

-- Las que ya se recibieron llegaron completas: hasta ahora no se podía indicar otra cosa.
UPDATE `transferencia_items` i
JOIN `transferencias` t ON t.`id` = i.`transferencia_id`
SET i.`recibida` = i.`cantidad`
WHERE t.`estado` = 'RECIBIDA';
