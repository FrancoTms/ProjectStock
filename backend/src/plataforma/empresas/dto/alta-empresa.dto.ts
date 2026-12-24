import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { CrearEmpresaDto } from '../../../empresas/dto/crear-empresa.dto.js';
import { CrearSucursalDto } from '../../../sucursales/dto/crear-sucursal.dto.js';
import { CorreoDueno } from './invitar-dueno.dto.js';

export class AltaEmpresaDto extends CrearEmpresaDto {
  @CorreoDueno()
  email: string;

  // La primera es la principal.
  @IsArray({ message: 'Cargá al menos una sucursal' })
  @ArrayMinSize(1, { message: 'Cargá al menos una sucursal' })
  @ArrayMaxSize(100, { message: 'Podés cargar hasta 100 sucursales' })
  @ValidateNested({ each: true, message: 'Alguna sucursal no es válida' })
  @Type(() => CrearSucursalDto)
  sucursales: CrearSucursalDto[];
}
