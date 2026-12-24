import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { formatearPrecio } from '@/lib/planes'
import { apiPlataforma } from '@/lib/plataforma'

// Configuración de los planes desde el panel de StockAI (HU-01-45).
export type DatosPlan = {
  descripcion: string | null
  usuariosDescripcion: string
  // null = sin límite.
  maxUsuarios: number | null
  maxAdministradores: number | null
  maxSucursales: number | null
  funciones: string[]
  caracteristicas: { titulo: string; valor: string }[]
}

export type PlanPlataforma = DatosPlan & {
  codigo: string
  nombre: string
  // Decimal como texto; null = a definir.
  precioMensual: string | null
  activo: boolean
  actualizadoEn: string
  // Las que tienen el plan, sin contar las dadas de baja.
  empresas: number
  sePuedeDejarDeOfrecer: boolean
  sePuedeEliminar: boolean
}

export type Funcion = { codigo: string; nombre: string }

export type ConfiguracionPlanes = { planes: PlanPlataforma[]; funciones: Funcion[] }

export type PlanEditado = DatosPlan & { precioMensual: number | null; actualizadoEn: string }

export type CambioPlan = {
  campo:
    | 'descripcion'
    | 'precioMensual'
    | 'usuariosDescripcion'
    | 'maxUsuarios'
    | 'maxAdministradores'
    | 'maxSucursales'
    | 'funcion'
    | 'caracteristica'
  // El código de la función o el título de la fila.
  nombre?: string
  antes: string | number | boolean | null
  despues: string | number | boolean | null
}

export type VistaPreviaPlan = {
  cambios: CambioPlan[]
  empresas: number
  // Empresas que ya usan más de lo que permitiría el límite nuevo.
  superan: { usuarios: number; administradores: number; sucursales: number }
}

export type EventoPlan = {
  id: string
  tipo: 'EDICION' | 'FIN_OFERTA' | 'VUELTA_OFERTA' | 'ELIMINACION'
  cambios: CambioPlan[]
  empresas: number
  creadoEn: string
  responsable: string
  plan: { codigo: string; nombre: string }
}

const CLAVE = ['plataforma', 'planes']

export const usePlanesPlataforma = () =>
  useQuery({
    queryKey: CLAVE,
    queryFn: async () => (await apiPlataforma.get<ConfiguracionPlanes>('/planes')).data,
  })

export const useHistorialPlanes = () =>
  useQuery({
    queryKey: ['plataforma', 'planes-historial'],
    queryFn: async () => (await apiPlataforma.get<EventoPlan[]>('/planes/historial')).data,
  })

// Un cambio en los planes: la respuesta trae cómo quedaron todos.
export function useCambiarPlanes<T>(hacer: (datos: T) => Promise<{ data: ConfiguracionPlanes }>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: hacer,
    onSuccess: ({ data }) => {
      queryClient.setQueryData(CLAVE, data)
      // Los precios también se ven en la comparación pública y en cada empresa.
      for (const queryKey of [
        ['plataforma', 'planes-historial'],
        ['plataforma', 'empresa'],
        ['planes'],
      ]) {
        void queryClient.invalidateQueries({ queryKey })
      }
    },
  })
}

export const cantidadDeEmpresas = (cantidad: number) =>
  `${cantidad} ${cantidad === 1 ? 'empresa' : 'empresas'}`

const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1)

export const nombreDeFuncion = (codigo: string | undefined, funciones: Funcion[]) =>
  mayuscula(funciones.find((f) => f.codigo === codigo)?.nombre ?? codigo ?? '')

const LIMITES = {
  maxUsuarios: 'Usuarios',
  maxAdministradores: 'Administradores',
  maxSucursales: 'Sucursales',
}

const limite = (valor: CambioPlan['antes']) => (valor === null ? 'sin límite' : String(valor))

export function textoDeCambio(cambio: CambioPlan, funciones: Funcion[]) {
  const { campo, nombre, antes, despues } = cambio
  switch (campo) {
    case 'precioMensual':
      return `Precio: ${formatearPrecio(antes as string | null)} → ${formatearPrecio(despues as string | null)}`
    case 'maxUsuarios':
    case 'maxAdministradores':
    case 'maxSucursales':
      return `${LIMITES[campo]}: ${limite(antes)} → ${limite(despues)}`
    case 'funcion':
      return `${despues ? 'Suma' : 'Deja de incluir'}: ${nombreDeFuncion(nombre, funciones)}`
    case 'descripcion':
      return `Descripción: ${antes ?? '—'} → ${despues ?? '—'}`
    case 'usuariosDescripcion':
      return `Texto de usuarios: ${antes} → ${despues}`
    case 'caracteristica':
      return `Texto de "${nombre}": ${antes} → ${despues}`
  }
}
