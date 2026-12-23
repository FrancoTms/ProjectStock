import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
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
}
