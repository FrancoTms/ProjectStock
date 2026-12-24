import { Controller, Get, Query } from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { RequiereFuncion } from '../planes/requiere-funcion.decorator.js';
import { AuditoriaService } from './auditoria.service.js';
import { ListarActividadDto } from './dto/listar-actividad.dto.js';

// Registro de actividad (HU-01-31). Se guarda en todos los planes; consultarlo
// depende del plan. Solo lectura, a propósito.
@RequierePermiso('auditoria.ver')
@RequiereFuncion('REGISTRO_ACTIVIDAD')
@Controller('auditoria')
export class AuditoriaController {
  constructor(private readonly auditoria: AuditoriaService) {}

  @Get()
  listar(
    @EmpresaActual() negocioId: string,
    @Query() filtros: ListarActividadDto,
  ) {
    return this.auditoria.listar(negocioId, filtros);
  }

  @Get('filtros')
  filtros(@EmpresaActual() negocioId: string) {
    return this.auditoria.filtros(negocioId);
  }
}
