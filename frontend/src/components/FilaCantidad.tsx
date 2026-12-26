import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { calcularAjuste } from '@/lib/ajustes'
import type { Linea } from '@/lib/escaneo'
import { formatearCantidad, loQueQueda, UNIDADES } from '@/lib/productos'
import { conVariante } from '@/lib/stock'

// Un producto de la lista que se arma escaneando: cuánto hay, cuánto se mueve y cómo
// queda. La usan el ajuste de varios y las transferencias.
export function FilaCantidad({
  linea: { producto, texto },
  ajuste: { queda, sinCambios, enNegativo },
  error,
  reciente,
  onEscribir,
  onQuitar,
  onListo,
  children,
}: {
  linea: Linea
  ajuste: ReturnType<typeof calcularAjuste>
  error?: string
  // El último que se escaneó.
  reciente: boolean
  onEscribir: (texto: string) => void
  onQuitar: () => void
  onListo: () => void
  // Lo que haga falta además, como el lote. Va debajo, a todo el ancho.
  children?: ReactNode
}) {
  const { unidadMedida, cantidad, reservado } = producto
  // Lo que se puede sacar.
  const hay = String(loQueQueda(cantidad, reservado))
  const fondo = reciente ? 'bg-muted/40' : ''
  return (
    <>
      <tr className={`border-t align-top ${fondo}`}>
        <td className="py-3 pr-4 pl-2">
          <span className="font-medium wrap-anywhere">{producto.nombre}</span>
          {producto.variante && (
            <span className="wrap-anywhere text-muted-foreground"> ({producto.variante})</span>
          )}
          <span className="block text-xs wrap-anywhere text-muted-foreground">
            {producto.sku}
            <span className="sm:hidden">
              {' · Hay '}
              {formatearCantidad(hay, unidadMedida)}
            </span>
            {Number(reservado ?? 0) > 0 && (
              <span className="block">
                Sin contar {formatearCantidad(reservado ?? 0, unidadMedida)} en reservas
              </span>
            )}
          </span>
        </td>
        <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">
          {formatearCantidad(hay, unidadMedida)}
        </td>
        <td className="w-28 py-2 pr-4 sm:w-52">
          <div className="flex items-center gap-2">
            <Input
              className="w-20"
              inputMode="decimal"
              autoComplete="off"
              aria-label={`Cantidad de ${conVariante(producto)}`}
              aria-invalid={!!error}
              value={texto}
              onChange={(e) => onEscribir(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onListo()
              }}
            />
            <span className="hidden text-muted-foreground sm:inline">
              {UNIDADES[unidadMedida].por}
            </span>
          </div>
          <MensajeCampo error={error} />
        </td>
        <td className="py-3 pr-2 text-right tabular-nums">
          {queda === null ? (
            '—'
          ) : (
            <span className={enNegativo ? 'font-medium text-destructive' : 'font-medium'}>
              {formatearCantidad(queda, unidadMedida)}
            </span>
          )}
          {sinCambios && !error && (
            <span className="block text-xs text-muted-foreground">Sin cambios</span>
          )}
        </td>
        <td className="py-3 pr-2 text-right">
          <Button
            size="icon-xs"
            variant="ghost"
            title="Quitar"
            aria-label={`Quitar ${conVariante(producto)}`}
            onClick={onQuitar}
          >
            <X aria-hidden />
          </Button>
        </td>
      </tr>
      {children && (
        <tr className={fondo}>
          <td colSpan={5} className="px-2 pb-3">
            {children}
          </td>
        </tr>
      )}
    </>
  )
}
