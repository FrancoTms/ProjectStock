import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import {
  ControlPlanService,
  type Recurso,
} from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CrearSucursalDto,
  EditarSucursalDto,
} from './dto/crear-sucursal.dto.js';

const DATOS_SUCURSAL = {
  id: true,
  nombre: true,
  direccion: true,
  telefono: true,
  esPrincipal: true,
  activa: true,
  soloConsulta: true,
  creadoEn: true,
  // Usuarios activos asignados a la sucursal.
  _count: {
    select: { usuarios: { where: { usuario: { activo: true } } } },
  },
} satisfies Prisma.SucursalSelect;

type FilaSucursal = Prisma.SucursalGetPayload<{
  select: typeof DATOS_SUCURSAL;
}>;

const aSucursal = ({ _count, ...sucursal }: FilaSucursal) => ({
  ...sucursal,
  usuarios: _count.usuarios,
});

// El índice único (negocio, nombre) no distingue mayúsculas.
const nombreRepetido = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';

const yaExiste = () =>
  new ConflictException('Ya hay una sucursal con ese nombre en tu empresa');

@Injectable()
export class SucursalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
  ) {}

  // Con el máximo del plan, para que la pantalla avise antes de intentar.
  async listar(negocioId: string) {
    const [sucursales, plan] = await Promise.all([
      this.prisma.deEmpresa(negocioId).sucursal.findMany({
        orderBy: [
          { esPrincipal: 'desc' },
          { activa: 'desc' },
          { nombre: 'asc' },
        ],
        select: DATOS_SUCURSAL,
      }),
      this.control.planActual(negocioId),
    ]);
    return {
      sucursales: sucursales.map(aSucursal),
      maximo: plan.maxSucursales,
      plan: plan.nombre,
    };
  }

  // Nace activa. El cupo del plan se controla dentro de la transacción.
  async crear(
    negocioId: string,
    { nombre, direccion, telefono }: CrearSucursalDto,
  ) {
    try {
      return await this.control.conCupo(negocioId, ['sucursales'], (tx) =>
        tx.sucursal
          .create({
            data: { negocioId, nombre, direccion, telefono },
            select: DATOS_SUCURSAL,
          })
          .then(aSucursal),
      );
    } catch (error) {
      if (nombreRepetido(error)) throw yaExiste();
      throw error;
    }
  }

  // Cambia solo los datos: el stock y los movimientos se vinculan por id.
  async editar(negocioId: string, id: string, dto: EditarSucursalDto) {
    try {
      return aSucursal(
        await this.prisma.deEmpresa(negocioId).sucursal.update({
          where: { id },
          data: dto,
          select: DATOS_SUCURSAL,
        }),
      );
    } catch (error) {
      if (nombreRepetido(error)) throw yaExiste();
      throw error;
    }
  }

  // Desactivada no se opera, pero sigue en el listado con todo su historial.
  // Las asignaciones de usuarios se conservan: al reactivarla vuelven a entrar.
  // usuariosSinSucursal: cuántos trabajaban solo ahí y quedan sin ninguna.
  async cambiarEstado(negocioId: string, id: string, activa: boolean) {
    const actual = await this.buscar(this.prisma.deEmpresa(negocioId), id);
    // Al reactivarla vuelve a ocupar lugar en el plan. Si quedó fuera del plan
    // tras una baja (HU-01-42), vuelve solo para consulta y no lo ocupa.
    const recursos: Recurso[] =
      activa && !actual.activa && !actual.soloConsulta ? ['sucursales'] : [];
    // conCupo atiende los cambios de a uno, aunque no haga falta cupo: así
    // nunca se desactiva una sucursal que justo pasa a ser la principal.
    return this.control.conCupo(negocioId, recursos, async (tx) => {
      const sucursal = await this.buscar(tx, id);
      if (!activa && sucursal.activa) {
        if (sucursal.esPrincipal) {
          throw new ConflictException(
            'No se puede desactivar la sucursal principal: primero elegí otra como principal',
          );
        }
        await this.exigirSinPendientes(tx, negocioId, id);
      }
      const guardada = await tx.sucursal.update({
        where: { id },
        data: { activa },
        select: DATOS_SUCURSAL,
      });
      const usuariosSinSucursal = activa
        ? 0
        : await tx.usuario.count({
            where: {
              activo: true,
              rol: { esAdministrador: false },
              sucursales: {
                some: { sucursalId: id },
                none: { sucursal: { activa: true } },
              },
            },
          });
      return { ...aSucursal(guardada), usuariosSinSucursal };
    });
  }

  // Siempre hay exactamente una principal, activa y dentro del plan.
  async hacerPrincipal(negocioId: string, id: string) {
    return this.control.conCupo(negocioId, [], async (tx) => {
      const sucursal = await this.buscar(tx, id);
      if (!sucursal.activa) {
        throw new ConflictException(
          'La sucursal principal tiene que estar activa: reactivala primero',
        );
      }
      if (sucursal.soloConsulta) {
        throw new ConflictException(
          'Tu plan no incluye esta sucursal: no puede ser la principal',
        );
      }
      await tx.sucursal.updateMany({
        where: { esPrincipal: true, id: { not: id } },
        data: { esPrincipal: false },
      });
      return aSucursal(
        await tx.sucursal.update({
          where: { id },
          data: { esPrincipal: true },
          select: DATOS_SUCURSAL,
        }),
      );
    });
  }

  // Lo que impide desactivar una sucursal.
  // PENDIENTE: todavía no hay tablas de stock ni de transferencias. Las
  // historias que las creen (MOD-02) tienen que consultarlas acá, con el `tx`;
  // lo recuerda un test.
  async pendientes(
    _tx: Prisma.TransactionClient,
    _negocioId: string,
    _id: string,
  ): Promise<{ stock: boolean; transferencias: boolean }> {
    return { stock: false, transferencias: false };
  }

  private async exigirSinPendientes(
    tx: Prisma.TransactionClient,
    negocioId: string,
    id: string,
  ) {
    const { stock, transferencias } = await this.pendientes(tx, negocioId, id);
    const motivos = [
      stock && 'stock',
      transferencias && 'transferencias pendientes',
    ].filter(Boolean);
    if (!motivos.length) return;
    throw new ConflictException(
      `No se puede desactivar la sucursal: todavía tiene ${motivos.join(' y ')}`,
    );
  }

  // Si no existe o es de otra empresa, responde "No encontrado".
  private buscar(db: Pick<Prisma.TransactionClient, 'sucursal'>, id: string) {
    return db.sucursal.findUniqueOrThrow({
      where: { id },
      select: { activa: true, esPrincipal: true, soloConsulta: true },
    });
  }
}
