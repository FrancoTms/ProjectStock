import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { AvisoError } from '@/components/AvisosFormulario'
import { LlegadaEstimada } from '@/components/PorLlegar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { useFormato } from '@/lib/preferencias'
import type { TransferenciaDetallada } from '@/lib/transferencias'

// Cuándo se espera una transferencia (HU-02-41). Mientras está en camino la puede cambiar
// quien trabaja en cualquiera de las dos sucursales; vaciarla la quita.
export function FechaEstimada({
  transferencia: { id, estado, fechaEstimada, atrasada, puedeRecibir, puedeCancelar },
}: {
  transferencia: TransferenciaDetallada
}) {
  const campo = useId()
  const queryClient = useQueryClient()
  const { hoy } = useFormato()
  // null = no la está cambiando.
  const [fecha, setFecha] = useState<string | null>(null)
  const guardar = useMutation({
    mutationFn: () =>
      api.put(`/stock/transferencias/${id}/fecha-estimada`, { fechaEstimada: fecha }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
      setFecha(null)
    },
  })
  const enCamino = estado === 'EN_TRANSITO'
  if (!enCamino && !fechaEstimada) return null

  return (
    <div className="sm:col-span-2">
      <dt className="text-muted-foreground">
        {fecha === null ? 'Llegada estimada' : <Label htmlFor={campo}>Llegada estimada</Label>}
      </dt>
      <dd>
        {fecha === null ? (
          <span className="flex flex-wrap items-center gap-2">
            <LlegadaEstimada fechaEstimada={fechaEstimada} atrasada={atrasada} />
            {enCamino && (puedeRecibir || puedeCancelar) && (
              <Button size="xs" variant="outline" onClick={() => setFecha(fechaEstimada ?? '')}>
                {fechaEstimada ? 'Cambiar fecha' : 'Indicar fecha'}
              </Button>
            )}
          </span>
        ) : (
          <form
            className="mt-1 grid gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              guardar.mutate()
            }}
          >
            <div className="flex flex-wrap gap-2">
              <Input
                id={campo}
                type="date"
                className="w-44"
                autoFocus
                min={hoy()}
                value={fecha}
                onChange={(e) => {
                  setFecha(e.target.value)
                  guardar.reset()
                }}
              />
              <Button type="submit" disabled={guardar.isPending || fecha === (fechaEstimada ?? '')}>
                {guardar.isPending ? 'Guardando…' : 'Guardar'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={guardar.isPending}
                onClick={() => {
                  guardar.reset()
                  setFecha(null)
                }}
              >
                Cancelar
              </Button>
            </div>
            {guardar.isError && (
              <AvisoError
                error={guardar.error}
                generico="No pudimos guardar la fecha. Probá de nuevo en unos minutos."
              />
            )}
          </form>
        )}
      </dd>
    </div>
  )
}
