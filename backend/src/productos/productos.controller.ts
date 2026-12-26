import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ArchivoMuyGrandeFilter } from '../archivos/archivo-muy-grande.filter.js';
import { TIPO_CSV } from '../archivos/csv.js';
import { TIPO_EXCEL } from '../archivos/excel.js';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { RequiereFuncion } from '../planes/requiere-funcion.decorator.js';
import { DetalleProductosService } from './detalle-productos.service.js';
import { BuscarCodigoDto } from './dto/buscar-codigo.dto.js';
import { CambiarEstadoProductoDto } from './dto/cambiar-estado-producto.dto.js';
import { CrearProductoDto } from './dto/crear-producto.dto.js';
import { EditarProductoDto } from './dto/editar-producto.dto.js';
import { ExportarProductosDto } from './dto/exportar-productos.dto.js';
import { PaginaDto } from './dto/filtros-de-listado.dto.js';
import { FiltrosPreciosDto } from './dto/filtros-precios.dto.js';
import { ListarProductosDto } from './dto/listar-productos.dto.js';
import { PresentacionDto } from './dto/presentacion.dto.js';
import { VerImagenDto } from './dto/ver-imagen.dto.js';
import { EdicionProductosService } from './edicion-productos.service.js';
import { EstadoProductosService } from './estado-productos.service.js';
import { ExportacionProductosService } from './exportacion-productos.service.js';
import { HistorialPreciosService } from './historial-precios.service.js';
import {
  IMAGEN_MAXIMA,
  ImagenProductosService,
  MENSAJE_IMAGEN_GRANDE,
} from './imagen-productos.service.js';
import { ListadoProductosService } from './listado-productos.service.js';
import { PresentacionesService } from './presentaciones.service.js';
import { ProductosService } from './productos.service.js';

// Lo que usa de lo que entrega multer.
type Archivo = { buffer: Buffer };

// Un id que no es UUID responde igual que uno que no existe.
const idProducto = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

// Catálogo de productos de la empresa (MOD-02).
@RequierePermiso('productos.ver')
@Controller('productos')
export class ProductosController {
  constructor(
    private readonly productos: ProductosService,
    private readonly listado: ListadoProductosService,
    private readonly detalle: DetalleProductosService,
    private readonly edicion: EdicionProductosService,
    private readonly estado: EstadoProductosService,
    private readonly imagenes: ImagenProductosService,
    private readonly exportacion: ExportacionProductosService,
    private readonly precios: HistorialPreciosService,
    private readonly presentaciones: PresentacionesService,
  ) {}

  // Con el stock de la sucursal elegida en la barra superior (HU-02-02).
  @Get()
  listar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: ListarProductosDto,
  ) {
    return this.listado.listar(negocioId, sesion.usuario.id, filtros);
  }

  // Lo que se está viendo en el listado, sin páginas (HU-02-16). Va antes de ':id'.
  @Get('exportacion')
  async exportar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() { formato, ...filtros }: ExportarProductosDto,
  ) {
    const archivo = await this.exportacion.exportar(
      negocioId,
      sesion.usuario.id,
      filtros,
      formato,
    );
    return new StreamableFile(archivo, {
      type: formato === 'csv' ? TIPO_CSV : TIPO_EXCEL,
      disposition: `attachment; filename="productos.${formato}"`,
    });
  }

  // El que coincide exactamente con lo que se escaneó, también si está inactivo
  // (HU-02-20). Va antes de ':id'.
  @Get('por-codigo')
  porCodigo(
    @EmpresaActual() negocioId: string,
    @Query() { codigo }: BuscarCodigoDto,
  ) {
    return this.listado.porCodigo(negocioId, codigo);
  }

  @RequierePermiso('productos.editar')
  @Post()
  crear(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: CrearProductoDto,
  ) {
    return this.productos.crear(negocioId, sesion.usuario.id, dto);
  }

  @Get(':id')
  buscar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idProducto) id: string,
  ) {
    return this.edicion.buscar(negocioId, sesion.usuario.id, id);
  }

  // Todo lo que se ve de un producto: según los permisos, también el costo, el margen
  // y el stock de cada sucursal (HU-02-03).
  @Get(':id/detalle')
  verDetalle(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idProducto) id: string,
  ) {
    return this.detalle.ver(negocioId, sesion.usuario.id, id);
  }

  @RequierePermiso('productos.ver', 'stock.ver')
  @Get(':id/movimientos')
  movimientos(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idProducto) id: string,
    @Query() { pagina }: PaginaDto,
  ) {
    return this.detalle.movimientos(negocioId, sesion.usuario.id, id, pagina);
  }

  // Cómo cambiaron el costo y el precio (HU-02-13).
  @RequierePermiso('productos.ver', 'costos.ver')
  @RequiereFuncion('PRODUCTOS_AVANZADOS')
  @Get(':id/precios')
  historialPrecios(
    @EmpresaActual() negocioId: string,
    @Param('id', idProducto) id: string,
    @Query() filtros: FiltrosPreciosDto,
  ) {
    return this.precios.listar(negocioId, id, filtros);
  }

  @RequierePermiso('productos.editar')
  @Patch(':id')
  editar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idProducto) id: string,
    @Body() dto: EditarProductoDto,
  ) {
    return this.edicion.editar(negocioId, sesion.usuario.id, id, dto);
  }

  @RequierePermiso('productos.desactivar')
  @Get(':id/stock-restante')
  stockRestante(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idProducto) id: string,
  ) {
    return this.estado.stockRestante(negocioId, sesion.usuario.id, id);
  }

  @RequierePermiso('productos.desactivar')
  @Patch(':id/estado')
  cambiarEstado(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idProducto) id: string,
    @Body() dto: CambiarEstadoProductoDto,
  ) {
    return this.estado.cambiar(negocioId, sesion.usuario.id, id, dto);
  }

  // En qué bultos viene un producto o una variante (HU-02-09). Se ven en el detalle; al
  // cambiarlas devuelve cómo quedaron todas.
  @RequierePermiso('productos.editar')
  @RequiereFuncion('PRODUCTOS_AVANZADOS')
  @Post(':id/presentaciones')
  crearPresentacion(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idProducto) id: string,
    @Body() dto: PresentacionDto,
  ) {
    return this.presentaciones.crear(negocioId, sesion.usuario.id, id, dto);
  }

  @RequierePermiso('productos.editar')
  @RequiereFuncion('PRODUCTOS_AVANZADOS')
  @Patch(':id/presentaciones/:presentacionId')
  editarPresentacion(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idProducto) id: string,
    @Param('presentacionId', idProducto) presentacionId: string,
    @Body() dto: PresentacionDto,
  ) {
    return this.presentaciones.editar(
      negocioId,
      sesion.usuario.id,
      id,
      presentacionId,
      dto,
    );
  }

  // Sin controlar el plan: si la empresa bajó, las puede sacar igual.
  @RequierePermiso('productos.editar')
  @Delete(':id/presentaciones/:presentacionId')
  quitarPresentacion(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idProducto) id: string,
    @Param('presentacionId', idProducto) presentacionId: string,
  ) {
    return this.presentaciones.quitar(
      negocioId,
      sesion.usuario.id,
      id,
      presentacionId,
    );
  }

  // Imagen del producto (HU-02-10).
  @Get(':id/imagen')
  @Header('Cache-Control', 'private, no-cache')
  async imagen(
    @EmpresaActual() negocioId: string,
    @Param('id', idProducto) id: string,
    @Query() { tamano }: VerImagenDto,
  ) {
    const imagen = await this.imagenes.leer(negocioId, id, tamano);
    return new StreamableFile(imagen, { type: 'image/webp' });
  }

  @RequierePermiso('productos.editar')
  @Put(':id/imagen')
  @UseInterceptors(
    FileInterceptor('imagen', {
      limits: { fileSize: IMAGEN_MAXIMA, files: 1 },
    }),
  )
  @UseFilters(new ArchivoMuyGrandeFilter(MENSAJE_IMAGEN_GRANDE))
  guardarImagen(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idProducto) id: string,
    @UploadedFile() archivo: Archivo | undefined,
  ) {
    return this.imagenes.guardar(
      negocioId,
      sesion.usuario.id,
      id,
      archivo?.buffer,
    );
  }

  @RequierePermiso('productos.editar')
  @Delete(':id/imagen')
  @HttpCode(204)
  quitarImagen(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idProducto) id: string,
  ) {
    return this.imagenes.quitar(negocioId, sesion.usuario.id, id);
  }
}
