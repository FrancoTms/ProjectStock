import { z } from 'zod'

// La misma política que valida el backend.
export const passwordNueva = z
  .string()
  .min(8, 'Tiene que tener al menos 8 caracteres')
  .regex(/\p{Lu}/u, 'Tiene que incluir una mayúscula')
  .regex(/\d/, 'Tiene que incluir un número')
  .refine((valor) => new TextEncoder().encode(valor).length <= 72, 'Es demasiado larga')

export const AYUDA_PASSWORD = 'Mínimo 8 caracteres, con una mayúscula y un número.'
