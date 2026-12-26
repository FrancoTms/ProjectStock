import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { LotesEntrada } from '@/components/LotesEntrada'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { LOTE_VACIO, leerLotes } from '@/lib/lotes'
import { aTextoCantidad, formatearCantidad, leerCantidad, UNIDADES } from '@/lib/productos'
import { conVariante, type ProductoEnStock } from '@/lib/stock'

// Dice de qué lotes es lo que está sin lote, como lo que había antes de controlar el
// vencimiento (HU-02-39). El stock no cambia.
export function IdentificarLotes({
  producto,
  sucursalId,
  sinLote,
  onGuardado,
  onCancelar,
}: {
  producto: Pick<ProductoEnStock, 'id' | 'nombre' | 'variante' | 'unidadMedida'>
  sucursalId: string
  // Cuánto hay así.
  sinLote: string
  onGuardado: () => void
  onCancelar: () => void
}) {
  const id = useId()
  const queryClient = useQueryClient()
  const { unidadMedida } = producto
  const [texto, setTexto] = useState(aTextoCantidad(sinLote))
  const [lotes, setLotes] = useState([LOTE_VACIO])
  const [intentado, setIntentado] = useState(false)
  const cantidad = leerCantidad(texto)
  const error = !cantidad
    ? 'Ingresá una cantidad mayor que 0'
    : unidadMedida === 'UNIDAD' && !Number.isInteger(cantidad)
      ? 'Tiene que ser un número entero'
      : cantidad > Number(sinLote)
        ? `Sin lote hay ${formatearCantidad(sinLote, unidadMedida)}`
        : undefined
  const leidos = leerLotes(lotes, cantidad ?? 0, unidadMedida)

  const guardar = useMutation({
    mutationFn: () =>
      api.post('/stock/lotes', { productoId: producto.id, sucursalId, lotes: leidos.lotes }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
      onGuardado()
    },
    // Puede haber salido algo mientras tanto.
    onError: () => void queryClient.invalidateQueries({ queryKey: ['stock'] }),
  })

  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        setIntentado(true)
        if (!error && !leidos.error) guardar.mutate()
      }}
    >
      <p className="text-sm font-medium wrap-anywhere">
        De qué lote es lo que hay de {conVariante(producto)}
      </p>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-cantidad`}>Cantidad</Label>
        <div className="flex items-center gap-2 text-sm">
          <Input
            id={`${id}-cantidad`}
            className="w-24"
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={intentado && !!error}
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value)
              guardar.reset()
            }}
          />
          <span className="text-muted-foreground">{UNIDADES[unidadMedida].por}</span>
        </div>
        <MensajeCampo
          error={intentado ? error : undefined}
          ayuda="El stock no cambia: solo queda guardado cuándo vence."
        />
      </div>
      <LotesEntrada
        lotes={lotes}
        unidad={unidadMedida}
        de={conVariante(producto)}
        error={intentado && !error ? leidos.error : undefined}
        onCambiar={(nuevos) => {
          setLotes(nuevos)
          guardar.reset()
        }}
      />
      {guardar.isError && (
        <AvisoError
          error={guardar.error}
          generico="No pudimos guardar los lotes. Probá de nuevo en unos minutos."
        />
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={guardar.isPending}>
          {guardar.isPending ? 'Guardando…' : 'Guardar lotes'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={guardar.isPending}
          onClick={onCancelar}
        >
          Cancelar
        </Button>
      </div>
    </form>
  )
}
