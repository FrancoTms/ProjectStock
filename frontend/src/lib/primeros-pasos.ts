import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { usePermisos } from '@/lib/permisos'
import { useUsuarioActual } from '@/lib/usuario'

export type EstadoPaso = 'PENDIENTE' | 'COMPLETADO' | 'NO_INCLUIDO' | 'PROXIMAMENTE'
type ClavePaso = 'datos' | 'sucursales' | 'productos' | 'usuarios'

type Paso = {
  clave: ClavePaso
  titulo: string
  descripcion: string
  ruta: string
  permiso: string
}

const PASOS: Paso[] = [
  {
    clave: 'datos',
    titulo: 'Completá los datos de tu empresa',
    descripcion: 'Razón social, CUIT y condición frente al IVA.',
    ruta: '/empresa',
    permiso: 'empresa.editar',
  },
  {
    clave: 'sucursales',
    titulo: 'Creá tus sucursales',
    descripcion: 'La principal ya está: sumá los demás locales.',
    ruta: '/sucursales',
    permiso: 'sucursales.gestionar',
  },
  {
    clave: 'productos',
    titulo: 'Cargá tus productos',
    descripcion: 'Lo que vendés, con su precio y su stock.',
    ruta: '/productos',
    permiso: 'productos.editar',
  },
  {
    clave: 'usuarios',
    titulo: 'Invitá a tu equipo',
    descripcion: 'Dale acceso a las personas que trabajan con vos.',
    ruta: '/usuarios',
    permiso: 'usuarios.gestionar',
  },
]

// Primeros pasos de la empresa (HU-01-34). El backend deduce cuáles están hechos.
// Solo los recibe quien administra la empresa, y sin los que no puede hacer.
export function usePrimerosPasos() {
  const { data: usuario } = useUsuarioActual()
  const { puede } = usePermisos()
  const { data: estados } = useQuery({
    queryKey: ['empresa', 'primeros-pasos'],
    queryFn: async () =>
      (await api.get<Record<ClavePaso, EstadoPaso>>('/empresas/actual/primeros-pasos')).data,
    enabled: !!usuario?.negocioId && puede('empresa.editar'),
  })
  const pasos = estados
    ? PASOS.filter((paso) => puede(paso.permiso)).map((paso) => ({
        ...paso,
        estado: estados[paso.clave],
      }))
    : []
  const hechos = pasos.filter((paso) => paso.estado === 'COMPLETADO').length
  const pendientes = pasos.filter((paso) => paso.estado === 'PENDIENTE').length
  // Lo que todavía no se puede hacer no cuenta para el total.
  return { pasos, hechos, total: hechos + pendientes, terminado: pendientes === 0 }
}
