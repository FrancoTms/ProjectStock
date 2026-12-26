import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useRef, useState } from 'react'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { Ubicacion } from '@/components/CeldasStock'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { mensajeDeError } from '@/lib/permisos'
import { aTextoCantidad, formatearCantidad, leerCantidad, UNIDADES } from '@/lib/productos'
import { diferenciaDe, type ProductoAContar } from '@/lib/recuentos'
import { conVariante } from '@/lib/stock'

// Lo escrito y la cantidad que se veía al empezar: si otra persona lo contó mientras
// tanto, el backend lo rechaza y se vuelve a confirmar sobre la nueva.
type Edicion = { texto: string; anterior: string | null }

function CampoContado({ recuentoId, producto }: { recuentoId: string; producto: ProductoAContar }) {
  const { id, contado, unidadMedida } = producto
  const queryClient = useQueryClient()
  const [edicion, setEdicion] = useState<Edicion | null>(null)
  const [invalida, setInvalida] = useState<string>()
  // Enter guarda y pasa al siguiente, que hace salir del campo: no se guarda dos veces.
  const enviado = useRef<string | null>(null)

  const guardar = useMutation({
    mutationFn: ({ cantidad, anterior }: { cantidad: number | null; anterior: string | null }) =>
      api.put(`/stock/recuentos/${recuentoId}/productos/${id}`, {
        cantidad,
        anterior: anterior === null ? null : Number(anterior),
      }),
    onSuccess: async () => {
      // Lo que se ve pasa de lo escrito a lo guardado, sin mostrar lo anterior.
      await queryClient.invalidateQueries({ queryKey: ['recuentos', recuentoId] })
      setEdicion(null)
    },
    onError: (error) => {
      void queryClient.invalidateQueries({ queryKey: ['recuentos', recuentoId] })
      if (!isAxiosError<{ codigo?: string; contado?: string | null }>(error)) return
      const { codigo, contado: ahora = null } = error.response?.data ?? {}
      if (codigo === 'CONTEO_CAMBIO') {
        setEdicion((antes) => antes && { ...antes, anterior: ahora })
      }
    },
    onSettled: () => {
      enviado.current = null
    },
  })

  const confirmar = () => {
    if (!edicion || enviado.current === edicion.texto) return
    const texto = edicion.texto.trim()
    const cantidad = leerCantidad(texto)
    if (texto && cantidad === null) {
      return setInvalida('Ingresá un número, con hasta 3 decimales')
    }
    if (unidadMedida === 'UNIDAD' && !Number.isInteger(cantidad ?? 0)) {
      return setInvalida('Va por unidad: tiene que ser un número entero')
    }
    const igual =
      cantidad === null
        ? edicion.anterior === null
        : edicion.anterior !== null && Number(edicion.anterior) === cantidad
    if (igual) return setEdicion(null)
    enviado.current = edicion.texto
    guardar.mutate({ cantidad, anterior: edicion.anterior })
  }

  const error =
    invalida ??
    (guardar.isError ? mensajeDeError(guardar.error, 'No se guardó: probá de nuevo') : undefined)
  return (
    <>
      <div className="flex items-center gap-2">
        <Input
          className="w-20"
          data-conteo
          inputMode="decimal"
          autoComplete="off"
          placeholder="—"
          aria-label={`Cantidad contada de ${conVariante(producto)}`}
          aria-invalid={!!error}
          readOnly={guardar.isPending}
          value={edicion?.texto ?? aTextoCantidad(contado)}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const texto = e.target.value
            setInvalida(undefined)
            guardar.reset()
            setEdicion((antes) => ({ texto, anterior: antes ? antes.anterior : contado }))
          }}
          onBlur={confirmar}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setInvalida(undefined)
              guardar.reset()
              setEdicion(null)
            }
            if (e.key !== 'Enter') return
            // Al pasar al siguiente sale del campo, y ahí se guarda.
            const campos = [...document.querySelectorAll<HTMLInputElement>('input[data-conteo]')]
            const siguiente = campos[campos.indexOf(e.currentTarget) + 1]
            if (siguiente) siguiente.focus()
            else e.currentTarget.blur()
          }}
        />
        <span className="hidden text-muted-foreground sm:inline">{UNIDADES[unidadMedida].por}</span>
      </div>
      {guardar.isPending && <p className="text-xs text-muted-foreground">Guardando…</p>}
      <MensajeCampo error={error} />
    </>
  )
}

// Un producto del recuento: lo que dice el sistema, lo contado y la diferencia.
export function FilaConteo({
  recuentoId,
  producto,
  puedeContar,
  veStock,
  reciente,
}: {
  recuentoId: string
  producto: ProductoAContar
  puedeContar: boolean
  veStock: boolean
  // El último que se escaneó.
  reciente: boolean
}) {
  const { sku, nombre, variante, unidadMedida, contado, contadores, agregado, stock, recontar } =
    producto
  const diferencia = diferenciaDe(producto)
  return (
    <tr className={`border-t align-top ${reciente ? 'bg-muted/40' : ''}`}>
      <td className="py-3 pr-4 pl-2">
        <span className="font-medium wrap-anywhere">{nombre}</span>
        {variante && <span className="wrap-anywhere text-muted-foreground"> ({variante})</span>}
        <span className="block text-xs wrap-anywhere text-muted-foreground">
          {sku}
          {agregado && ' · No estaba en la lista'}
          {recontar &&
            (contado === null ? ' · Hay que volver a contarlo' : ' · Se volvió a contar')}
          {veStock && stock != null && (
            <span className="sm:hidden"> · Sistema: {formatearCantidad(stock, unidadMedida)}</span>
          )}
        </span>
        <Ubicacion ubicacion={producto.ubicacion} />
        {contadores.length > 0 && (
          <span className="block text-xs wrap-anywhere text-muted-foreground">
            Contó {contadores.join(', ')}
          </span>
        )}
      </td>
      {veStock && (
        <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">
          {stock == null ? '—' : formatearCantidad(stock, unidadMedida)}
        </td>
      )}
      <td className={puedeContar ? 'w-28 py-2 pr-4 sm:w-52' : 'py-3 pr-4 text-right tabular-nums'}>
        {puedeContar ? (
          <CampoContado recuentoId={recuentoId} producto={producto} />
        ) : contado === null ? (
          <span className="text-muted-foreground">Sin contar</span>
        ) : (
          formatearCantidad(contado, unidadMedida)
        )}
      </td>
      {veStock && (
        <td className="py-3 pr-2 text-right tabular-nums">
          {diferencia === null ? (
            '—'
          ) : diferencia === 0 ? (
            <span className="text-muted-foreground">Coincide</span>
          ) : (
            <span className={`font-medium ${diferencia < 0 ? 'text-destructive' : ''}`}>
              {diferencia > 0 && '+'}
              {formatearCantidad(diferencia, unidadMedida)}
            </span>
          )}
        </td>
      )}
    </tr>
  )
}
