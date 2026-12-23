import { IsUUID } from 'class-validator';

export class AsignarRolDto {
  @IsUUID('all', { message: 'Elegí un rol válido' })
  rolId!: string;
}
