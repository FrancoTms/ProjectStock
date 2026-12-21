import { ConflictException, Injectable } from '@nestjs/common';
import { hash } from 'bcrypt';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RegistroDto } from './dto/registro.dto.js';

const BCRYPT_ROUNDS = 12;

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async registrar({ nombre, email, password }: RegistroDto) {
    const passwordHash = await hash(password, BCRYPT_ROUNDS);

    try {
      return await this.prisma.usuario.create({
        data: { nombre, email, passwordHash },
        select: { id: true, nombre: true, email: true, creadoEn: true },
      });
    } catch (error) {
      // La unicidad la garantiza el índice de la base, así también quedan
      // cubiertos dos registros simultáneos con el mismo correo.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Ya existe una cuenta con ese correo');
      }
      throw error;
    }
  }
}
