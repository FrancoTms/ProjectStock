import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import type { Prisma, UnidadMedida } from '../generated/prisma/client.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { exigirVerificadores } from './codigos-barras.js';
import type { PresentacionDto } from './dto/presentacion.dto.js';
import {
  exigirCodigosLibres,
  exigirCodigosSinUsarEn,
} from './identificadores.js';
import {
  aPresentacion,
  nombrePresentacion,
  PRESENTACIONES,
} from './presentaciones.js';
import { errorDeCantidad } from './unidades.js';
import { clave, conVariante } from './variantes.js';

const MAX_PRESENTACIONES = 20;

type Producto = Awaited<ReturnType<PresentacionesService['leer']>>;

// Las presentaciones de un producto o de una variante (HU-02-09). Cambiarlas no toca los
// movimientos, que guardan las unidades y cómo era el bulto.
@Injectable()
export class PresentacionesService {
  constructor(private readonly control: ControlPlanService) {}

  crear(
    negocioId: string,
    actorId: string,
    productoId: string,
    datos: PresentacionDto,
  ) {
    return this.cambiar(negocioId, actorId, productoId, async (tx, antes) => {
      if (antes.conVariantes) {
        throw new BadRequestException(
          'Con variantes, las presentaciones van en cada una',
        );
      }
      if (antes.presentaciones.length >= MAX_PRESENTACIONES) {
        throw new ConflictException(
          `Un producto puede tener hasta ${MAX_PRESENTACIONES} presentaciones`,
        );
      }
      this.exigirDatosValidos(antes, datos);
      if (datos.codigoBarras) {
        await this.exigirCodigo(tx, antes, datos.codigoBarras);
      }
      const { nombre, unidades } = datos;
      const { id } = await tx.presentacion.create({
        data: { negocioId, productoId, nombre, unidades },
        select: { id: true },
      });
      await this.guardarCodigo(tx, negocioId, productoId, id, datos);
    });
  }

  editar(
    negocioId: string,
    actorId: string,
    productoId: string,
    id: string,
    datos: PresentacionDto,
  ) {
    return this.cambiar(negocioId, actorId, productoId, async (tx, antes) => {
      const actual = this.buscar(antes, id);
      this.exigirDatosValidos(antes, datos, id);
      const nuevo = datos.codigoBarras ?? null;
      const cambiaCodigo = nuevo !== actual.codigoBarras;
      if (cambiaCodigo) {
        // Primero se libera: puede ser el mismo, escrito con otras mayúsculas.
        await tx.codigoBarras.deleteMany({ where: { presentacionId: id } });
        if (nuevo) await this.exigirCodigo(tx, antes, nuevo);
      }
      const { nombre, unidades } = datos;
      await tx.presentacion.update({
        where: { id },
        data: { nombre, unidades },
      });
      if (cambiaCodigo) {
        await this.guardarCodigo(tx, negocioId, productoId, id, datos);
      }
    });
  }

  quitar(negocioId: string, actorId: string, productoId: string, id: string) {
    return this.cambiar(negocioId, actorId, productoId, async (tx, antes) => {
      this.buscar(antes, id);
      await tx.presentacion.delete({ where: { id } });
    });
  }

  // Devuelve cómo quedaron todas.
  private cambiar(
    negocioId: string,
    actorId: string,
    productoId: string,
    operacion: (tx: Prisma.TransactionClient, antes: Producto) => Promise<void>,
  ) {
    // conCupo() atiende de a uno los cambios del catálogo: dos a la vez no pueden tomar
    // el mismo código, ni cambiar la unidad de medida mientras tanto.
    return this.control.conCupo(negocioId, [], async (tx) => {
      const antes = await this.leer(tx, productoId);
      await operacion(tx, antes);
      const despues = await this.leer(tx, productoId);
      await registrarActividad(tx, negocioId, {
        accion: 'producto.editar',
        usuarioId: actorId,
        entidadId: productoId,
        entidad: conVariante(antes).slice(0, 255),
        antes: { presentaciones: this.paraElRegistro(antes) },
        despues: { presentaciones: this.paraElRegistro(despues) },
      });
      return despues.presentaciones;
    });
  }

  private async leer(db: Prisma.TransactionClient, id: string) {
    const producto = await db.producto.findFirst({
      where: { id },
      select: {
        id: true,
        nombre: true,
        variante: true,
        unidadMedida: true,
        conVariantes: true,
        productoPadreId: true,
        presentaciones: PRESENTACIONES,
      },
    });
    if (!producto) throw new NotFoundException('No encontrado');
    return {
      ...producto,
      presentaciones: producto.presentaciones.map(aPresentacion),
    };
  }

  private buscar({ presentaciones }: Producto, id: string) {
    const presentacion = presentaciones.find((p) => p.id === id);
    if (!presentacion) throw new NotFoundException('No encontrado');
    return presentacion;
  }

  private exigirDatosValidos(
    { presentaciones, unidadMedida }: Producto,
    { nombre, unidades }: PresentacionDto,
    id?: string,
  ) {
    this.exigirUnidades(unidadMedida, unidades);
    const repetida = presentaciones.some(
      (p) =>
        p.id !== id &&
        clave(p.nombre) === clave(nombre) &&
        p.unidades.eq(unidades),
    );
    if (repetida) {
      throw new ConflictException(
        `El producto ya tiene la presentación ${nombrePresentacion({ nombre, unidades }, unidadMedida)}`,
      );
    }
  }

  private exigirUnidades(unidad: UnidadMedida, unidades: number) {
    if (errorDeCantidad(unidad, unidades)) {
      throw new BadRequestException(
        'Este producto se maneja por unidad: lo que trae tiene que ser un número entero',
      );
    }
    if (unidad === 'UNIDAD' && unidades < 2) {
      throw new BadRequestException(
        'Una presentación tiene que traer 2 unidades o más',
      );
    }
  }

  private async exigirCodigo(
    tx: Prisma.TransactionClient,
    { id, productoPadreId }: Producto,
    valor: string,
  ) {
    exigirVerificadores([{ valor }]);
    // En otro producto importa solo si está activo; en el mismo, siempre.
    await exigirCodigosSinUsarEn(tx, [{ valor }], productoPadreId ?? id);
    await exigirCodigosLibres(tx, [{ valor }]);
  }

  private async guardarCodigo(
    tx: Prisma.TransactionClient,
    negocioId: string,
    productoId: string,
    presentacionId: string,
    { codigoBarras }: PresentacionDto,
  ) {
    if (!codigoBarras) return;
    await tx.codigoBarras.create({
      data: { negocioId, productoId, presentacionId, codigo: codigoBarras },
    });
  }

  private paraElRegistro({ presentaciones, unidadMedida }: Producto) {
    return presentaciones.map(
      (p) =>
        `${nombrePresentacion(p, unidadMedida)}${p.codigoBarras ? ` (código ${p.codigoBarras})` : ''}`,
    );
  }
}
