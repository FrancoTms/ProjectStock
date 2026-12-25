import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useId, useState } from 'react'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LARGO_OBSERVACION } from '@/lib/ajustes'
import { api } from '@/lib/api'
import type { MovimientoDeEmpresa } from '@/lib/movimientos'
import { mensajeDeError } from '@/lib/permisos'
import { formatearCantidad } from '@/lib/productos'
import { conVariante, TIPOS_MOVIMIENTO } from '@/lib/stock'

export type Anulado = { stock: string; enNegativo: boolean }

// Confirma la anulación de un ajuste o una merma, con su motivo (HU-02-30).
export function AnularMovimiento({
  movimiento: { id: movimientoId, cantidad, producto, sucursal, tipo },
  onAnulado,
  onCancelar,
}: {
  movimiento: MovimientoDeEmpresa
  onAnulado: (resultado: Anulado) => void
  onCancelar: () => void
}) {
  const id = useId()
  const queryClient = useQueryClient()
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string>()
  const entro = Number(cantidad) > 0
  const cuanto = formatearCantidad(Math.abs(Number(cantidad)), producto.unidadMedida)

  const anular = useMutation({
    mutationFn: async () =>
      (await api.post<Anulado>(`/stock/movimientos/${movimientoId}/anulacion`, { motivo })).data,
    onSuccess: async (resultado) => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
      onAnulado(resultado)
    },
  })

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    if (motivo.trim()) anular.mutate()
    else setError('Indicá por qué lo anulás')
  }

  return (
    <form
      noValidate
      aria-label={`Anular ${TIPOS_MOVIMIENTO[tipo].toLowerCase()} de ${conVariante(producto)}`}
      className="grid gap-3 rounded-lg bg-muted p-3 text-sm"
      onSubmit={enviar}
    >
      <p className="wrap-anywhere">
        {entro ? 'Se van a restar' : 'Se van a sumar'}{' '}
        <strong className="font-medium">{cuanto}</strong> {entro ? 'del' : 'al'} stock de{' '}
        {conVariante(producto)} en {sucursal}. Los dos movimientos quedan en el historial.
      </p>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-motivo`}>¿Por qué lo anulás?</Label>
        <Input
          id={`${id}-motivo`}
          autoComplete="off"
          autoFocus
          maxLength={LARGO_OBSERVACION}
          aria-invalid={!!error}
          value={motivo}
          onChange={(e) => {
            setMotivo(e.target.value)
            setError(undefined)
            anular.reset()
          }}
        />
        <MensajeCampo error={error} />
      </div>
      {anular.isError && (
        <p role="alert" className="text-destructive">
          {mensajeDeError(
            anular.error,
            'No pudimos anular el movimiento. Probá de nuevo en unos minutos.',
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" variant="destructive" disabled={anular.isPending}>
          {anular.isPending ? 'Anulando…' : 'Sí, anular'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={anular.isPending}
          onClick={onCancelar}
        >
          Cancelar
        </Button>
      </div>
    </form>
  )
}
