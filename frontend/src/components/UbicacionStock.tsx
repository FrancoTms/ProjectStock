import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { AvisoError } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'

// En qué góndola o estante está un producto en una sucursal (HU-02-43). Vaciarla la quita.
export function UbicacionStock({
  productoId,
  sucursalId,
  actual,
  onGuardado,
  onCancelar,
}: {
  productoId: string
  sucursalId: string
  actual: string | null
  onGuardado: () => void
  onCancelar: () => void
}) {
  const id = useId()
  const queryClient = useQueryClient()
  const [ubicacion, setUbicacion] = useState(actual ?? '')
  const guardar = useMutation({
    mutationFn: () => api.put('/stock/ubicacion', { productoId, sucursalId, ubicacion }),
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      void queryClient.invalidateQueries({ queryKey: ['recuentos'] })
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
      onGuardado()
    },
  })

  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        guardar.mutate()
      }}
    >
      <div className="grid max-w-sm gap-1">
        <Label htmlFor={id}>Ubicación en el depósito</Label>
        <Input
          id={id}
          autoComplete="off"
          // Al abrirlo se escribe directo.
          autoFocus
          // El mismo tope que el backend (definir-ubicacion.dto.ts).
          maxLength={60}
          placeholder="Góndola 3, estante B"
          value={ubicacion}
          onChange={(e) => setUbicacion(e.target.value)}
        />
      </div>
      {guardar.isError && (
        <AvisoError
          error={guardar.error}
          generico="No pudimos guardar la ubicación. Probá de nuevo en unos minutos."
        />
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={guardar.isPending}>
          {guardar.isPending ? 'Guardando…' : 'Guardar'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}
