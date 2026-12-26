import { Plus, X } from 'lucide-react'
import { useId } from 'react'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LOTE_VACIO, type LoteEscrito, MAXIMO_LOTES } from '@/lib/lotes'
import { useFormato } from '@/lib/preferencias'
import { UNIDADES, type UnidadMedida } from '@/lib/productos'

// De qué lote es lo que entra y cuándo vence (HU-02-39). Si es de varios, cuánto de cada uno.
export function LotesEntrada({
  lotes,
  unidad,
  de,
  error,
  onCambiar,
}: {
  // Al menos uno.
  lotes: LoteEscrito[]
  unidad: UnidadMedida
  // De qué producto son, para los lectores de pantalla.
  de: string
  error?: string
  onCambiar: (lotes: LoteEscrito[]) => void
}) {
  const id = useId()
  const hoy = useFormato().hoy()
  const varios = lotes.length > 1
  const cambiar = (i: number, cambio: Partial<LoteEscrito>) =>
    onCambiar(lotes.map((lote, j) => (j === i ? { ...lote, ...cambio } : lote)))
  const vencido = lotes.some((l) => l.vencimiento.startsWith('20') && l.vencimiento < hoy)

  return (
    <div role="group" aria-label={`Lotes de ${de}`} className="grid justify-items-start gap-2">
      {lotes.map((lote, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1">
            <Label htmlFor={`${id}-lote-${i}`}>Lote</Label>
            <Input
              id={`${id}-lote-${i}`}
              className="w-26 sm:w-32"
              autoComplete="off"
              maxLength={50}
              aria-invalid={!!error && !lote.codigo.trim()}
              value={lote.codigo}
              onChange={(e) => cambiar(i, { codigo: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor={`${id}-vence-${i}`}>Vence</Label>
            <Input
              id={`${id}-vence-${i}`}
              type="date"
              className="w-36 sm:w-38"
              max="2099-12-31"
              aria-invalid={!!error && !lote.vencimiento}
              value={lote.vencimiento}
              onChange={(e) => cambiar(i, { vencimiento: e.target.value })}
            />
          </div>
          {varios && (
            <>
              <div className="grid gap-1">
                <Label htmlFor={`${id}-cantidad-${i}`}>Cantidad</Label>
                <div className="flex items-center gap-2 text-sm">
                  <Input
                    id={`${id}-cantidad-${i}`}
                    className="w-20"
                    inputMode="decimal"
                    autoComplete="off"
                    value={lote.texto}
                    onChange={(e) => cambiar(i, { texto: e.target.value })}
                  />
                  <span className="text-muted-foreground">{UNIDADES[unidad].por}</span>
                </div>
              </div>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                className="mb-1"
                title="Quitar lote"
                aria-label={`Quitar el lote ${lote.codigo || i + 1} de ${de}`}
                onClick={() => onCambiar(lotes.filter((_, j) => j !== i))}
              >
                <X aria-hidden />
              </Button>
            </>
          )}
        </div>
      ))}
      <MensajeCampo error={error} />
      {vencido && (
        <p role="status" className="text-sm text-amber-900">
          Esa fecha ya pasó: va a quedar marcado como vencido.
        </p>
      )}
      {lotes.length < MAXIMO_LOTES && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => onCambiar([...lotes, LOTE_VACIO])}
        >
          <Plus aria-hidden /> {varios ? 'Agregar otro lote' : 'Son de más de un lote'}
        </Button>
      )}
    </div>
  )
}
