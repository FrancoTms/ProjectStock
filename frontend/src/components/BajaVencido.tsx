import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useId, useState } from 'react'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { calcularAjuste } from '@/lib/ajustes'
import { api } from '@/lib/api'
import { aTextoCantidad, formatearCantidad } from '@/lib/productos'
import { conVariante } from '@/lib/stock'
import type { LotePorVencer } from '@/lib/vencimientos'

// Da de baja un lote vencido como merma (HU-02-40): todo o una parte.
export function BajaVencido({
  lote: { id: loteId, codigo, cantidad, productoId, producto, sucursalId },
  onListo,
  onCancelar,
}: {
  lote: LotePorVencer
  // Cuánto se dio de baja.
  onListo: (cuanto: string) => void
  onCancelar: () => void
}) {
  const id = useId()
  const queryClient = useQueryClient()
  const [texto, setTexto] = useState(aTextoCantidad(cantidad))
  const unidad = producto.unidadMedida
  const baja = calcularAjuste('RESTAR', texto, Number(cantidad), unidad)
  const error =
    baja.error ??
    (baja.enNegativo ? `En este lote hay ${formatearCantidad(cantidad, unidad)}` : undefined)

  const registrar = useMutation({
    mutationFn: () =>
      api.post('/stock/mermas', {
        sucursalId,
        tipo: 'VENCIDO',
        productos: [{ productoId, cantidad: baja.cantidad, loteId }],
      }),
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
      onListo(formatearCantidad(baja.cantidad ?? 0, unidad))
    },
    // Pudo salir algo mientras tanto.
    onError: () => queryClient.invalidateQueries({ queryKey: ['stock'] }),
  })
  const enviar = (e: FormEvent) => {
    e.preventDefault()
    if (!error && baja.cantidad) registrar.mutate()
  }

  return (
    <form
      noValidate
      aria-label={`Dar de baja el lote ${codigo} de ${conVariante(producto)}`}
      className="grid gap-3 text-sm"
      onSubmit={enviar}
    >
      <p>Se descuenta del stock y queda registrado en Mermas como vencido.</p>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-cantidad`}>Cantidad a dar de baja</Label>
        <Input
          id={`${id}-cantidad`}
          inputMode="decimal"
          autoComplete="off"
          autoFocus
          className="max-w-32"
          aria-invalid={!!error}
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value)
            registrar.reset()
          }}
        />
        <MensajeCampo error={error} />
      </div>
      {registrar.isError && (
        <AvisoError
          error={registrar.error}
          generico="No pudimos dar de baja el lote. Probá de nuevo en unos minutos."
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          size="sm"
          variant="destructive"
          disabled={registrar.isPending || !!error || !baja.cantidad}
        >
          {registrar.isPending ? 'Guardando…' : 'Dar de baja'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={registrar.isPending}
          onClick={onCancelar}
        >
          Cancelar
        </Button>
      </div>
    </form>
  )
}
