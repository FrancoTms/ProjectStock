import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Store } from 'lucide-react'
import { api } from '@/lib/api'
import { mensajeDeError } from '@/lib/permisos'
import { type SucursalActiva, useSucursalActiva } from '@/lib/sucursales'

const TODAS = ''

// Sucursal en la que se está trabajando (HU-01-23). Con una sola, solo se muestra.
export function SelectorSucursal() {
  const queryClient = useQueryClient()
  const activa = useSucursalActiva()
  const elegir = useMutation({
    mutationFn: async (sucursalId: string | null) =>
      (await api.put<SucursalActiva>('/sucursales/activa', { sucursalId })).data,
    onSuccess: (nueva) => {
      queryClient.setQueryData(['sucursales', 'activa'], nueva)
      // Todo lo que se ve depende de la sucursal: se vuelve a pedir.
      void queryClient.invalidateQueries({
        predicate: (consulta) => consulta.queryKey.join('/') !== 'sucursales/activa',
      })
    },
  })

  const datos = activa.data
  if (!datos || datos.disponibles.length === 0) return null

  if (datos.disponibles.length === 1) {
    return (
      <span className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
        <Store className="size-4" aria-hidden />
        <span className="max-w-32 truncate sm:max-w-48">{datos.disponibles[0].nombre}</span>
      </span>
    )
  }

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Store className="hidden size-4 sm:block text-muted-foreground" aria-hidden />
      <label htmlFor="sucursal-activa" className="sr-only">
        Sucursal
      </label>
      <select
        id="sucursal-activa"
        className="h-8 max-w-36 rounded-lg border border-input bg-background px-2 text-sm sm:max-w-56"
        value={datos.sucursal?.id ?? TODAS}
        disabled={elegir.isPending}
        title={elegir.isError ? mensajeDeError(elegir.error, 'No pudimos cambiar la sucursal') : undefined}
        aria-invalid={elegir.isError}
        onChange={(e) => elegir.mutate(e.target.value === TODAS ? null : e.target.value)}
      >
        {datos.puedeVerTodas && <option value={TODAS}>Todas las sucursales</option>}
        {datos.disponibles.map((sucursal) => (
          <option key={sucursal.id} value={sucursal.id}>
            {sucursal.nombre}
          </option>
        ))}
      </select>
    </div>
  )
}
