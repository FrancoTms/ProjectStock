import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import sharp from 'sharp';
import { AlmacenService } from '../archivos/almacen.service.js';
import { tipoDeImagen } from '../archivos/imagenes.js';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const IMAGEN_MAXIMA = 5 * 1024 * 1024;
export const MENSAJE_IMAGEN_GRANDE = 'La imagen no puede pesar más de 5 MB';

// Un archivo liviano puede descomprimirse en una imagen enorme.
const PIXELES_MAXIMOS = 100_000_000;

// El lado más largo, en píxeles. La miniatura es la del listado.
export const TAMANOS = { grande: 1200, miniatura: 160 } as const;

export type Tamano = keyof typeof TAMANOS;

const LISTA_TAMANOS = Object.keys(TAMANOS) as Tamano[];

const archivoDe = (imagen: string, tamano: Tamano) =>
  `${imagen}-${tamano}.webp`;

// Imagen de un producto (HU-02-10): los archivos van al almacén y en la base queda solo
// la ruta, distinta cada vez que se cambia.
@Injectable()
export class ImagenProductosService {
  private readonly logger = new Logger(ImagenProductosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
    private readonly almacen: AlmacenService,
  ) {}

  async leer(negocioId: string, id: string, tamano: Tamano = 'grande') {
    const { imagen } = await this.producto(
      this.prisma.deEmpresa(negocioId),
      id,
    );
    const archivo =
      imagen && (await this.almacen.leer(archivoDe(imagen, tamano)));
    if (!archivo) throw new NotFoundException('El producto no tiene imagen');
    return archivo;
  }

  async guardar(
    negocioId: string,
    actorId: string,
    id: string,
    archivo: Buffer | undefined,
  ) {
    if (!archivo?.length) throw new BadRequestException('Elegí una imagen');
    if (archivo.length > IMAGEN_MAXIMA) {
      throw new PayloadTooLargeException(MENSAJE_IMAGEN_GRANDE);
    }
    // Por el contenido, no por el nombre ni el tipo que manda el navegador.
    if (!tipoDeImagen(archivo)) {
      throw new BadRequestException('La imagen tiene que ser JPG, PNG o WebP');
    }
    // Antes de procesarla: si no existe, no se guarda nada.
    await this.producto(this.prisma.deEmpresa(negocioId), id);
    const versiones = await this.preparar(archivo);

    const imagen = `productos/${negocioId}/${randomUUID()}`;
    let anterior: string | null;
    try {
      for (const { tamano, contenido } of versiones) {
        await this.almacen.guardar(archivoDe(imagen, tamano), contenido);
      }
      anterior = await this.cambiar(negocioId, actorId, id, imagen);
    } catch (error) {
      await this.borrar(imagen);
      throw error;
    }
    if (anterior) await this.borrar(anterior);
    return { imagen };
  }

  async quitar(negocioId: string, actorId: string, id: string) {
    const anterior = await this.cambiar(negocioId, actorId, id, null);
    if (anterior) await this.borrar(anterior);
  }

  // Devuelve la que tenía. Va dentro de conCupo(): si llegan dos a la vez, la segunda
  // reemplaza a la primera y no queda ningún archivo suelto.
  private cambiar(
    negocioId: string,
    actorId: string,
    id: string,
    imagen: string | null,
  ) {
    return this.control.conCupo(negocioId, [], async (tx) => {
      const antes = await this.producto(tx, id);
      if (antes.imagen === imagen) return null;
      await tx.producto.update({
        where: { id },
        // La fecha no cambia: la edición no toca la imagen, así que a quien tenga el
        // formulario abierto no hay nada que advertirle.
        data: { imagen, actualizadoEn: antes.actualizadoEn },
      });
      await registrarActividad(tx, negocioId, {
        accion: imagen ? 'producto.cambiar_imagen' : 'producto.quitar_imagen',
        usuarioId: actorId,
        entidadId: id,
        entidad: antes.nombre,
      });
      return antes.imagen;
    });
  }

  // La imagen va en el producto que agrupa: con una variante, acá no se encuentra.
  private async producto(db: Prisma.TransactionClient, id: string) {
    const producto = await db.producto.findFirst({
      where: { id, productoPadreId: null },
      select: { nombre: true, imagen: true, actualizadoEn: true },
    });
    if (!producto) throw new NotFoundException('No encontrado');
    return producto;
  }

  // La achica y la vuelve a armar, derecha y sin los datos que agrega la cámara (como el
  // lugar donde se sacó).
  private async preparar(archivo: Buffer) {
    try {
      const original = sharp(archivo, {
        autoOrient: true,
        failOn: 'error',
        limitInputPixels: PIXELES_MAXIMOS,
      });
      return await Promise.all(
        LISTA_TAMANOS.map(async (tamano) => ({
          tamano,
          contenido: await original
            .clone()
            .resize({
              width: TAMANOS[tamano],
              height: TAMANOS[tamano],
              fit: 'inside',
              withoutEnlargement: true,
            })
            .webp()
            .toBuffer(),
        })),
      );
    } catch {
      throw new BadRequestException(
        'No pudimos leer la imagen: puede estar dañada o tener demasiada resolución. Probá con otra',
      );
    }
  }

  // Un archivo que no se pudo borrar solo ocupa lugar: no tiene que frenar el cambio.
  private async borrar(imagen: string) {
    try {
      for (const tamano of LISTA_TAMANOS) {
        await this.almacen.borrar(archivoDe(imagen, tamano));
      }
    } catch (error) {
      this.logger.warn(`No se pudo borrar ${imagen}: ${String(error)}`);
    }
  }
}
