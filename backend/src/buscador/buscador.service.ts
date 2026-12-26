import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { coincide } from '../productos/busqueda.js';

// De cada tipo. Para ver el resto está el listado de cada módulo.
export const POR_TIPO = 6;

type FilaProducto = {
  id: string;
  nombre: string;
  sku: string;
  imagen: string | null;
  // Si coincide el producto entero y no solo alguna de sus variantes.
  propio: bigint | number;
  variantes: bigint | number;
  variante: string | null;
  skuVariante: string | null;
};

// Buscador global (HU-01-28). Un tipo que el usuario no puede ver no viene en la
// respuesta. Faltan las ventas (MOD-03) y los clientes (MOD-04).
@Injectable()
export class BuscadorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permisos: PermisosService,
  ) {}

  async buscar(negocioId: string, usuarioId: string, buscar: string) {
    const { permisos } = await this.permisos.delUsuario(usuarioId);
    return {
      productos: permisos.includes('productos.ver')
        ? await this.productos(negocioId, buscar)
        : undefined,
    };
  }

  // Los activos, por nombre, SKU o código de barras. Uno con variantes ocupa un solo
  // lugar. Primero el que tiene justo ese código o SKU, después los que empiezan así.
  private async productos(negocioId: string, buscar: string) {
    const empieza = `${buscar.replace(/[!%_]/g, '!$&')}%`;
    // Una más, para saber si hay otros.
    const filas = await this.prisma.deEmpresa(negocioId).$queryRaw<
      FilaProducto[]
    >(Prisma.sql`
      SELECT p.id, p.nombre, p.sku, p.imagen,
        MAX(b.id = p.id) AS propio,
        COUNT(*) AS variantes,
        MIN(b.variante) AS variante,
        MIN(b.sku) AS skuVariante
      FROM productos b
      JOIN productos p ON p.id = COALESCE(b.producto_padre_id, b.id)
      WHERE b.negocio_id = ${negocioId}
        AND b.activo = true AND p.activo = true
        AND ${coincide(buscar, 'b')}
      GROUP BY p.id
      ORDER BY
        MAX(b.sku = ${buscar} OR EXISTS (
          SELECT 1 FROM codigos_barras e
          WHERE e.producto_id = b.id AND e.codigo = ${buscar}
        )) DESC,
        p.nombre LIKE ${empieza} ESCAPE '!' DESC,
        p.nombre, p.id
      LIMIT ${POR_TIPO + 1}`);

    return {
      resultados: filas
        .slice(0, POR_TIPO)
        .map(({ propio, variantes, variante, skuVariante, ...producto }) => {
          // Si se encontró una sola variante, se muestra cuál es.
          const una = !Number(propio) && Number(variantes) === 1;
          return {
            ...producto,
            sku: una && skuVariante ? skuVariante : producto.sku,
            variante: una ? variante : null,
          };
        }),
      hayMas: filas.length > POR_TIPO,
    };
  }
}
