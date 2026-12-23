import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { compare } from 'bcrypt';
import {
  errorDeBloqueo,
  HASH_SENUELO,
  MAX_INTENTOS,
  MINUTOS_BLOQUEO,
} from '../auth/auth.service.js';
import { LoginDto } from '../auth/dto/login.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SesionesPlataformaService } from './sesiones-plataforma.service.js';

// Ingreso del equipo de StockAI. Mismas reglas que el de las empresas: mensaje
// genérico, bloqueo tras 5 intentos por 15 minutos y cuenta activa.
@Injectable()
export class PlataformaAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sesiones: SesionesPlataformaService,
  ) {}

  async login({ email, password }: LoginDto) {
    const admin = await this.prisma.adminPlataforma.findUnique({
      where: { email },
    });

    if (admin?.bloqueadoHasta && admin.bloqueadoHasta > new Date()) {
      throw errorDeBloqueo(admin.bloqueadoHasta);
    }
    const coincide = await compare(
      password,
      admin?.passwordHash ?? (await HASH_SENUELO),
    );
    if (!admin || !coincide) {
      if (admin) await this.registrarFallo(admin.id);
      throw new UnauthorizedException('Correo o contraseña incorrectos');
    }
    if (!admin.activo) {
      throw new ForbiddenException('Tu cuenta del panel está desactivada.');
    }

    const ahora = new Date();
    const { count } = await this.prisma.adminPlataforma.updateMany({
      where: {
        id: admin.id,
        OR: [{ bloqueadoHasta: null }, { bloqueadoHasta: { lte: ahora } }],
      },
      data: { intentosFallidos: 0, bloqueadoHasta: null, ultimoAcceso: ahora },
    });
    if (count === 0) throw errorDeBloqueo();

    return {
      token: await this.sesiones.crear(admin.id),
      admin: { id: admin.id, nombre: admin.nombre, email: admin.email },
    };
  }

  private async registrarFallo(id: string) {
    const { intentosFallidos } = await this.prisma.adminPlataforma.update({
      where: { id },
      data: { intentosFallidos: { increment: 1 } },
      select: { intentosFallidos: true },
    });
    if (intentosFallidos < MAX_INTENTOS) return;
    const bloqueadoHasta = new Date(Date.now() + MINUTOS_BLOQUEO * 60_000);
    await this.prisma.adminPlataforma.update({
      where: { id },
      data: { intentosFallidos: 0, bloqueadoHasta },
    });
    throw errorDeBloqueo(bloqueadoHasta);
  }
}
