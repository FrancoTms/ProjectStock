import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const noExiste = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === 'ENOENT';

// Donde se guardan los archivos que suben las empresas (HU-02-10). En la base va solo la
// ruta de cada uno. Hoy es una carpeta del servidor: para pasar a un servicio externo
// alcanza con cambiar esta clase.
@Injectable()
export class AlmacenService {
  private readonly carpeta: string;

  constructor(config: ConfigService) {
    this.carpeta = path.resolve(
      config.get<string>('ARCHIVOS_DIR') || 'archivos',
    );
  }

  // Las rutas las arma siempre el backend, nunca quien sube el archivo.
  async guardar(ruta: string, contenido: Buffer) {
    const destino = this.en(ruta);
    await mkdir(path.dirname(destino), { recursive: true });
    await writeFile(destino, contenido);
  }

  // null = no está.
  async leer(ruta: string) {
    try {
      return await readFile(this.en(ruta));
    } catch (error) {
      if (noExiste(error)) return null;
      throw error;
    }
  }

  async borrar(ruta: string) {
    await rm(this.en(ruta), { force: true });
  }

  private en(ruta: string) {
    const destino = path.resolve(this.carpeta, ruta);
    if (!destino.startsWith(this.carpeta + path.sep)) {
      throw new Error(`${ruta}: queda fuera de la carpeta de archivos`);
    }
    return destino;
  }
}
