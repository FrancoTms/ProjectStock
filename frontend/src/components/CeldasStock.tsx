import { MapPin } from 'lucide-react'
import { formatearCantidad, type UnidadMedida } from '@/lib/productos'
import { EN_NEGATIVO, type Nivel, NIVELES, type StockDeSucursal } from '@/lib/stock'

export function EstadoStock({ cantidad, nivel }: { cantidad: string; nivel: Nivel }) {
  const { nombre, estilo } = Number(cantidad) < 0 ? EN_NEGATIVO : NIVELES[nivel]
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${estilo}`}
    >
      {nombre}
    </span>
  )
}

// En qué góndola o estante está (HU-02-43). Va debajo del nombre.
export function Ubicacion({ ubicacion }: { ubicacion: string | null }) {
  if (!ubicacion) return null
  return (
    <span className="mt-0.5 flex items-start gap-1 text-xs">
      <MapPin className="mt-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden />
      <span className="wrap-anywhere">
        <span className="sr-only">Ubicación: </span>
        {ubicacion}
      </span>
    </span>
  )
}

// Debajo del stock físico, si hay algo apartado para clientes (HU-02-42).
export function Reservado({
  reservado,
  disponible,
  unidad,
}: {
  reservado: string
  disponible: string
  unidad: UnidadMedida
}) {
  if (Number(reservado) === 0) return null
  return (
    <span className="block text-xs">
      <span className="block text-muted-foreground">
        Reservado: {formatearCantidad(reservado, unidad)}
      </span>
      <span className={`block ${Number(disponible) < 0 ? 'text-destructive' : ''}`}>
        Disponible: {formatearCantidad(disponible, unidad)}
      </span>
    </span>
  )
}

// Cantidad, mínimo, máximo y estado. En pantallas chicas los límites van debajo de la
// cantidad.
export function CeldasStock({
  stock: { cantidad, reservado, disponible, minimo, maximo, reponer, nivel },
  unidad,
  alto,
  conReponer = true,
}: {
  stock: Omit<StockDeSucursal, 'id' | 'nombre' | 'ubicacion'>
  unidad: UnidadMedida
  alto: string
  // En un total de varias no va: cada una repone lo suyo.
  conReponer?: boolean
}) {
  const limites = [
    { nombre: 'mínimo', valor: minimo },
    { nombre: 'máximo', valor: maximo },
  ].map(({ nombre, valor }) => ({
    nombre,
    texto: valor === null ? null : formatearCantidad(valor, unidad),
  }))
  return (
    <>
      <td className={`${alto} pr-4 text-right tabular-nums`}>
        {formatearCantidad(cantidad, unidad)}
        <Reservado reservado={reservado} disponible={disponible} unidad={unidad} />
        {limites.map(
          ({ nombre, texto }) =>
            texto && (
              <span key={nombre} className="block text-xs text-muted-foreground sm:hidden">
                {nombre} {texto}
              </span>
            ),
        )}
      </td>
      {limites.map(({ nombre, texto }) => (
        <td
          key={nombre}
          className={`hidden ${alto} pr-4 text-right tabular-nums sm:table-cell`}
        >
          {texto ?? <span className="text-muted-foreground">—</span>}
        </td>
      ))}
      <td className={alto}>
        <EstadoStock cantidad={cantidad} nivel={nivel} />
        {conReponer && reponer !== null && (
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Reponer {formatearCantidad(reponer, unidad)}
          </span>
        )}
      </td>
    </>
  )
}
