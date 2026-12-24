import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { buscarCategoria, nombreCompletoCategoria } from './categorias.js';
import type {
  CrearCategoriaDto,
  EditarCategoriaDto,
} from './dto/categoria.dto.js';

const FILA = {
  id: true,
  nombre: true,
  // Activos e inactivos: los dos impiden eliminarla.
  _count: { select: { productos: true } },
} satisfies Prisma.CategoriaSelect;

const DATOS = {
  id: true,
  nombre: true,
  categoriaPadreId: true,
  categoriaPadre: { select: { nombre: true } },
  _count: { select: { productos: true, subcategorias: true } },
} satisfies Prisma.CategoriaSelect;

type DatosCategoria = Prisma.CategoriaGetPayload<{ select: typeof DATOS }>;

const aFila = ({
  _count,
  ...datos
}: Prisma.CategoriaGetPayload<{ select: typeof FILA }>) => ({
  ...datos,
  productos: _count.productos,
});

const aCategoria = ({ id, nombre, categoriaPadreId }: DatosCategoria) => ({
  id,
  nombre,
  categoriaPadreId,
});

// Lo que queda en el registro de actividad (HU-01-31).
const paraRegistro = ({ nombre, categoriaPadre }: DatosCategoria) => ({
  nombre,
  categoriaPadre: categoriaPadre?.nombre,
});

const cuantos = (cantidad: number, singular: string, plural: string) =>
  `${cantidad} ${cantidad === 1 ? singular : plural}`;

// Todos los cambios van dentro de conCupo(), que los atiende de a uno por empresa,
// junto con el alta de productos. Así dos pedidos a la vez no repiten un nombre, no
// arman un tercer nivel ni dejan un producto en una categoría eliminada.
@Injectable()
export class CategoriasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
  ) {}

  // Las principales, cada una con sus subcategorías.
  async listar(negocioId: string) {
    const categorias = await this.prisma
      .deEmpresa(negocioId)
      .categoria.findMany({
        where: { categoriaPadreId: null },
        orderBy: { nombre: 'asc' },
        select: {
          ...FILA,
          subcategorias: { orderBy: { nombre: 'asc' }, select: FILA },
        },
      });
    return categorias.map(({ subcategorias, ...categoria }) => ({
      ...aFila(categoria),
      subcategorias: subcategorias.map(aFila),
    }));
  }

  crear(
    negocioId: string,
    actorId: string,
    { nombre, categoriaPadreId = null }: CrearCategoriaDto,
  ) {
    return this.control.conCupo(negocioId, [], async (tx) => {
      if (categoriaPadreId) await this.exigirPrincipal(tx, categoriaPadreId);
      await this.exigirNombreLibre(tx, nombre, categoriaPadreId);
      const creada = await tx.categoria.create({
        data: { negocioId, nombre, categoriaPadreId },
        select: DATOS,
      });
      await registrarActividad(tx, negocioId, {
        accion: 'categoria.crear',
        usuarioId: actorId,
        entidadId: creada.id,
        entidad: nombreCompletoCategoria(creada),
        despues: paraRegistro(creada),
      });
      return aCategoria(creada);
    });
  }

  editar(
    negocioId: string,
    actorId: string,
    id: string,
    dto: EditarCategoriaDto,
  ) {
    return this.control.conCupo(negocioId, [], async (tx) => {
      const antes = await this.buscar(tx, id);
      const {
        nombre = antes.nombre,
        categoriaPadreId = antes.categoriaPadreId,
      } = dto;
      if (categoriaPadreId && categoriaPadreId !== antes.categoriaPadreId) {
        if (categoriaPadreId === id) {
          throw new BadRequestException(
            'Una categoría no puede ser subcategoría de sí misma',
          );
        }
        // Con dos niveles, esto también impide ponerla dentro de una de sus hijas.
        if (antes._count.subcategorias) {
          throw new ConflictException(
            `"${antes.nombre}" tiene subcategorías: para ponerla dentro de otra, primero reasignalas`,
          );
        }
        await this.exigirPrincipal(tx, categoriaPadreId);
      }
      await this.exigirNombreLibre(tx, nombre, categoriaPadreId, id);
      const despues = await tx.categoria.update({
        where: { id },
        data: { nombre, categoriaPadreId },
        select: DATOS,
      });
      await registrarActividad(tx, negocioId, {
        accion: 'categoria.editar',
        usuarioId: actorId,
        entidadId: id,
        entidad: nombreCompletoCategoria(antes),
        antes: paraRegistro(antes),
        despues: paraRegistro(despues),
      });
      return aCategoria(despues);
    });
  }

  // Los que están directamente en ella, no los de sus subcategorías.
  moverProductos(
    negocioId: string,
    actorId: string,
    id: string,
    destinoId: string,
  ) {
    if (id === destinoId) {
      throw new BadRequestException('Elegí una categoría distinta');
    }
    return this.control.conCupo(negocioId, [], async (tx) => {
      const origen = await this.buscar(tx, id);
      const destino = await buscarCategoria(tx, destinoId);
      const { count: movidos } = await tx.producto.updateMany({
        where: { categoriaId: id },
        data: { categoriaId: destinoId },
      });
      if (movidos) {
        await registrarActividad(tx, negocioId, {
          accion: 'categoria.mover_productos',
          usuarioId: actorId,
          entidadId: id,
          entidad: nombreCompletoCategoria(origen),
          antes: { categoria: nombreCompletoCategoria(origen) },
          despues: {
            categoria: nombreCompletoCategoria(destino),
            productosMovidos: movidos,
          },
        });
      }
      return { movidos };
    });
  }

  async eliminar(negocioId: string, actorId: string, id: string) {
    await this.control.conCupo(negocioId, [], async (tx) => {
      const categoria = await this.buscar(tx, id);
      const { productos, subcategorias } = categoria._count;
      const motivos = [
        productos && cuantos(productos, 'producto', 'productos'),
        subcategorias &&
          cuantos(subcategorias, 'subcategoría', 'subcategorías'),
      ].filter(Boolean);
      if (motivos.length) {
        throw new ConflictException(
          `No se puede eliminar "${categoria.nombre}": tiene ${motivos.join(' y ')}. Primero reasignalos a otra categoría`,
        );
      }
      await tx.categoria.delete({ where: { id } });
      await registrarActividad(tx, negocioId, {
        accion: 'categoria.eliminar',
        usuarioId: actorId,
        entidadId: id,
        entidad: nombreCompletoCategoria(categoria),
        antes: paraRegistro(categoria),
      });
    });
  }

  // Si no existe o es de otra empresa, responde "No encontrado".
  private buscar(tx: Prisma.TransactionClient, id: string) {
    return tx.categoria.findUniqueOrThrow({ where: { id }, select: DATOS });
  }

  private async exigirPrincipal(tx: Prisma.TransactionClient, id: string) {
    const { nombre, categoriaPadreId } = await buscarCategoria(tx, id);
    if (!categoriaPadreId) return;
    throw new ConflictException(
      `"${nombre}" ya es una subcategoría: elegí una categoría principal`,
    );
  }

  // La base compara sin distinguir mayúsculas ni tildes.
  private async exigirNombreLibre(
    tx: Prisma.TransactionClient,
    nombre: string,
    categoriaPadreId: string | null,
    id?: string,
  ) {
    const otra = await tx.categoria.findFirst({
      where: { nombre, categoriaPadreId, id: { not: id } },
      select: { nombre: true, categoriaPadre: { select: { nombre: true } } },
    });
    if (!otra) return;
    throw new ConflictException(
      otra.categoriaPadre
        ? `"${otra.categoriaPadre.nombre}" ya tiene una subcategoría "${otra.nombre}"`
        : `Ya hay una categoría "${otra.nombre}"`,
    );
  }
}
