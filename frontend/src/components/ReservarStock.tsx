import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useId, useState } from 'react'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import type { ProductoElegido } from '@/components/LimitesStock'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { calcularAjuste } from '@/lib/ajustes'
import { api } from '@/lib/api'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad } from '@/lib/productos'
import { DIAS_MAXIMO, LARGO_REFERENCIA, sumarDias } from '@/lib/reservas'
import { conVariante, type StockDeSucursal } from '@/lib/stock'

// Los que se proponen al abrirlo.
const DIAS_INICIALES = 7

// Aparta unidades de un producto en una sucursal para un cliente (HU-02-42). El stock no
// cambia: baja lo disponible.
export function ReservarStock({
  producto,
  sucursal,
  stock: { cantidad: hay, reservado, disponible },
  onGuardado,
  onCancelar,
}: {
  producto: ProductoElegido
  sucursal: { id: string; nombre: string }
  stock: Pick<StockDeSucursal, 'cantidad' | 'reservado' | 'disponible'>
  // Qué se reservó y cuánto queda disponible.
  onGuardado: (texto: string) => void
  onCancelar: () => void
}) {
  const id = useId()
  const queryClient = useQueryClient()
  const formato = useFormato()
  const hoy = formato.hoy()
  const [texto, setTexto] = useState('1')
  const [referencia, setReferencia] = useState('')
  const [vencimiento, setVencimiento] = useState(() => sumarDias(hoy, DIAS_INICIALES))
  // Los que faltan completar se marcan recién al confirmar.
  const [revisar, setRevisar] = useState(false)
  const unidad = producto.unidadMedida
  const { cantidad, error, enNegativo } = calcularAjuste(
    'RESTAR',
    texto,
    Number(disponible),
    unidad,
  )
  const errorCantidad =
    error ??
    (enNegativo || Number(disponible) <= 0
      ? `Disponible: ${formatearCantidad(String(Math.max(0, Number(disponible))), unidad)}`
      : undefined)
  const errorReferencia = referencia.trim() ? undefined : 'Indicá para quién es'
  const hasta = sumarDias(hoy, DIAS_MAXIMO)
  let errorVencimiento: string | undefined
  if (!vencimiento) errorVencimiento = 'Indicá hasta qué día se reserva'
  else if (vencimiento < hoy) errorVencimiento = 'No puede ser anterior a hoy'
  else if (vencimiento > hasta) errorVencimiento = 'Se puede reservar hasta por un año'

  const reservar = useMutation({
    mutationFn: async () =>
      (
        await api.post<{ disponible: string }>('/stock/reservas', {
          productoId: producto.id,
          sucursalId: sucursal.id,
          cantidad,
          referencia,
          vencimiento,
        })
      ).data,
    onSuccess: async ({ disponible: queda }) => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
      onGuardado(
        `Reservamos ${formatearCantidad(cantidad ?? 0, unidad)} de ${conVariante(producto)} para ${referencia.trim()}, hasta el ${formato.dia(vencimiento)}. Disponible: ${formatearCantidad(queda, unidad)}.`,
      )
    },
    // Pudo salir o reservarse algo mientras tanto: se muestra lo que hay ahora.
    onError: () => queryClient.invalidateQueries({ queryKey: ['stock'] }),
  })
  const enviar = (e: FormEvent) => {
    e.preventDefault()
    setRevisar(true)
    if (!errorCantidad && !errorReferencia && !errorVencimiento) reservar.mutate()
  }

  return (
    <form
      noValidate
      aria-label={`Reservar ${conVariante(producto)} en ${sucursal.nombre}`}
      className="grid gap-4 text-sm"
      onSubmit={enviar}
    >
      <p>
        Stock: {formatearCantidad(hay, unidad)} · Reservado: {formatearCantidad(reservado, unidad)}{' '}
        · <span className="font-medium">Disponible: {formatearCantidad(disponible, unidad)}</span>
      </p>
      <div className="flex flex-wrap items-start gap-4">
        <div className="grid gap-2">
          <Label htmlFor={`${id}-cantidad`}>Cantidad a reservar</Label>
          <Input
            id={`${id}-cantidad`}
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            className="w-32"
            aria-invalid={!!errorCantidad}
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value)
              reservar.reset()
            }}
          />
          <MensajeCampo error={errorCantidad} />
        </div>
        <div className="grid min-w-56 flex-1 gap-2">
          <Label htmlFor={`${id}-referencia`}>Cliente o referencia</Label>
          <Input
            id={`${id}-referencia`}
            autoComplete="off"
            maxLength={LARGO_REFERENCIA}
            placeholder="Juana Pérez, 11 5555-5555"
            aria-invalid={revisar && !!errorReferencia}
            value={referencia}
            onChange={(e) => {
              setReferencia(e.target.value)
              reservar.reset()
            }}
          />
          <MensajeCampo error={revisar ? errorReferencia : undefined} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-vencimiento`}>Reservado hasta</Label>
          <Input
            id={`${id}-vencimiento`}
            type="date"
            className="w-44"
            min={hoy}
            max={hasta}
            aria-invalid={!!errorVencimiento}
            value={vencimiento}
            onChange={(e) => {
              setVencimiento(e.target.value)
              reservar.reset()
            }}
          />
          <MensajeCampo error={errorVencimiento} />
        </div>
      </div>
      <p className="text-muted-foreground">
        El stock no cambia. Si pasa ese día o la cancelás, la cantidad vuelve a estar disponible.
      </p>
      {reservar.isError && (
        <AvisoError
          error={reservar.error}
          generico="No pudimos guardar la reserva. Probá de nuevo en unos minutos."
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={reservar.isPending || !!errorCantidad}>
          {reservar.isPending ? 'Guardando…' : 'Reservar'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={reservar.isPending}
          onClick={onCancelar}
        >
          Cancelar
        </Button>
      </div>
    </form>
  )
}
