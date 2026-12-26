import { BadRequestException, Injectable } from '@nestjs/common';
import { zipSync } from 'fflate';
import { crearCsv } from '../../archivos/csv.js';
import { crearHoja, crearLibro, TIPO_EXCEL } from '../../archivos/excel.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ExportacionProductosService } from '../../productos/exportacion-productos.service.js';
import { HistorialStockService } from '../../stock/historial-stock.service.js';
import type { ExportarEmpresaDto } from './dto/exportar-empresa.dto.js';

type Formato = ExportarEmpresaDto['formato'];

// Cuántos movimientos se arman en un pedido. Un .csv ocupa mucho menos que un .xlsx.
const MAXIMO_MOVIMIENTOS: Record<Formato, number> = {
  xlsx: 20_000,
  csv: 100_000,
};

// Los datos que el Dueño se lleva antes de dar de baja la empresa (HU-01-33): todos los
// productos con su stock, también los inactivos, y todos los movimientos.
@Injectable()
export class ExportacionEmpresaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly productos: ExportacionProductosService,
    private readonly historial: HistorialStockService,
  ) {}

  // En Excel, un archivo con dos hojas. En CSV, un .zip con dos archivos.
  async exportar(negocioId: string, usuarioId: string, formato: Formato) {
    const { zonaHoraria } = await this.prisma.negocio.findUniqueOrThrow({
      where: { id: negocioId },
      select: { zonaHoraria: true },
    });
    const movimientos = await this.historial.todos(
      negocioId,
      zonaHoraria,
      MAXIMO_MOVIMIENTOS[formato],
    );
    if (!movimientos) throw demasiados(formato);
    const productos = await this.productos.tabla(negocioId, usuarioId, {
      estado: 'todos',
    });

    if (formato === 'csv') {
      return {
        archivo: Buffer.from(
          zipSync({
            'productos-y-stock.csv': crearCsv(
              zonaHoraria,
              productos.columnas,
              productos.filas,
            ),
            'movimientos.csv': crearCsv(
              zonaHoraria,
              movimientos.columnas,
              movimientos.filas,
            ),
          }),
        ),
        tipo: 'application/zip',
        nombre: 'datos-de-la-empresa.zip',
      };
    }
    return {
      archivo: await crearLibro([
        crearHoja(
          'Productos y stock',
          zonaHoraria,
          productos.columnas,
          productos.filas,
        ),
        crearHoja(
          'Movimientos',
          zonaHoraria,
          movimientos.columnas,
          movimientos.filas,
        ),
      ]),
      tipo: TIPO_EXCEL,
      nombre: 'datos-de-la-empresa.xlsx',
    };
  }
}

function demasiados(formato: Formato) {
  const maximo = MAXIMO_MOVIMIENTOS[formato].toLocaleString('es-AR');
  return new BadRequestException(
    formato === 'xlsx'
      ? `Son más de ${maximo} movimientos y no entran en un Excel: descargalos en CSV`
      : `Son más de ${maximo} movimientos: descargalos por partes desde Movimientos, eligiendo las fechas`,
  );
}
