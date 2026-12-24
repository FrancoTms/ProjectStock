import type { Prisma } from '../generated/prisma/client.js';
import type { Caracteristica } from './catalogo.js';

// Lo que se puede cambiar de un plan desde el panel de StockAI (HU-01-45).
export const DATOS_EDITABLES = {
  descripcion: true,
  precioMensual: true,
  usuariosDescripcion: true,
  maxUsuarios: true,
  maxAdministradores: true,
  maxSucursales: true,
  funciones: true,
  caracteristicas: true,
} satisfies Prisma.PlanSelect;

type PlanGuardado = Prisma.PlanGetPayload<{ select: typeof DATOS_EDITABLES }>;

export type PlanNuevo = {
  descripcion: string | null;
  precioMensual: number | null;
  usuariosDescripcion: string;
  maxUsuarios: number | null;
  maxAdministradores: number | null;
  maxSucursales: number | null;
  funciones: string[];
  caracteristicas: Caracteristica[];
};

// Así queda en el historial (eventos_plan.cambios). Los importes van como texto con
// dos decimales y null es "a definir" o "sin límite". nombre: el código de la
// función o el título de la fila de la comparación.
export type CambioPlan = {
  campo:
    | 'descripcion'
    | 'precioMensual'
    | 'usuariosDescripcion'
    | 'maxUsuarios'
    | 'maxAdministradores'
    | 'maxSucursales'
    | 'funcion'
    | 'caracteristica';
  nombre?: string;
  antes: string | number | boolean | null;
  despues: string | number | boolean | null;
};

const SIMPLES = [
  'maxUsuarios',
  'maxAdministradores',
  'maxSucursales',
  'descripcion',
  'usuariosDescripcion',
] as const;

export function compararPlan(antes: PlanGuardado, despues: PlanNuevo) {
  const cambios: CambioPlan[] = [];
  const agregar = (cambio: CambioPlan) => {
    if (cambio.antes !== cambio.despues) cambios.push(cambio);
  };

  agregar({
    campo: 'precioMensual',
    antes: antes.precioMensual?.toFixed(2) ?? null,
    despues: despues.precioMensual?.toFixed(2) ?? null,
  });
  for (const campo of SIMPLES) {
    agregar({ campo, antes: antes[campo], despues: despues[campo] });
  }
  const tenia = antes.funciones as string[];
  for (const nombre of new Set([...tenia, ...despues.funciones])) {
    agregar({
      campo: 'funcion',
      nombre,
      antes: tenia.includes(nombre),
      despues: despues.funciones.includes(nombre),
    });
  }
  const filas = antes.caracteristicas as Caracteristica[];
  despues.caracteristicas.forEach(({ titulo, valor }, i) =>
    agregar({
      campo: 'caracteristica',
      nombre: titulo,
      antes: filas[i].valor,
      despues: valor,
    }),
  );
  return cambios;
}
