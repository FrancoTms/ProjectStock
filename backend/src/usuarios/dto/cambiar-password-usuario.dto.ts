import { PasswordNueva } from '../../auth/dto/password-nueva.decorator.js';

export class CambiarPasswordUsuarioDto {
  @PasswordNueva()
  password: string;
}
