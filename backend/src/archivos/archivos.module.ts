import { Module } from '@nestjs/common';
import { AlmacenService } from './almacen.service.js';

@Module({
  providers: [AlmacenService],
  exports: [AlmacenService],
})
export class ArchivosModule {}
