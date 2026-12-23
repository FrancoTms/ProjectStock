import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';

export class AsignarSucursalesDto {
  @IsArray({ message: 'Elegí al menos una sucursal' })
  @ArrayMinSize(1, { message: 'Elegí al menos una sucursal' })
  @ArrayMaxSize(500, { message: 'Elegiste demasiadas sucursales' })
  @IsUUID('all', {
    each: true,
    message: 'Alguna de las sucursales no es válida',
  })
  sucursalIds!: string[];
}
