import type { LucideIcon } from 'lucide-react'
import { Package, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ConPermiso } from '@/components/ConPermiso'
import { Card, CardContent } from '@/components/ui/card'
import { leerFiltros, leerFiltrosComunes, useProductos } from '@/lib/productos'
import { useStockCritico } from '@/lib/stock'
import { useSucursalActiva } from '@/lib/sucursales'

const cantidades = new Intl.NumberFormat('es-AR')

// Los de cada listado al abrirlo desde el menú: el indicador da su mismo total.
const SIN_FILTROS = new URLSearchParams()

type Props = {
  titulo: string
  icono: LucideIcon
  ruta: string
  consulta: { data?: { total: number }; isError: boolean }
  detalle: string
  // Pide atención: hay algo para resolver.
  alerta?: boolean
}

function Indicador({ titulo, icono: Icono, ruta, consulta, detalle, alerta = false }: Props) {
  const { data, isError } = consulta
  return (
    <Card className="relative transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-muted/50">
      <CardContent className="grid gap-1">
        <div className="flex items-center justify-between gap-2 text-muted-foreground">
          {/* Toda la tarjeta lleva al listado. */}
          <Link to={ruta} className="outline-none after:absolute after:inset-0">
            {titulo}
          </Link>
          <Icono aria-hidden className={`size-4 shrink-0 ${alerta ? 'text-orange-700' : ''}`} />
        </div>
        <p className="text-3xl font-medium">
          {data ? cantidades.format(data.total) : isError ? '—' : '…'}
        </p>
        {data && <p className="text-muted-foreground">{detalle}</p>}
        {!data && isError && (
          <p role="alert" className="text-destructive">
            No pudimos cargar este dato.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function ProductosActivos() {
  const productos = useProductos(leerFiltros(SIN_FILTROS, false), true)
  return (
    <Indicador
      titulo="Productos activos"
      icono={Package}
      ruta="/productos"
      consulta={productos}
      detalle={
        productos.data?.hayProductos ? 'En el catálogo de la empresa' : 'Todavía no cargaste ninguno'
      }
    />
  )
}

function StockCritico() {
  const critico = useStockCritico(leerFiltrosComunes(SIN_FILTROS))
  const { data: activa } = useSucursalActiva()
  const total = critico.data?.total ?? 0

  let detalle = total > 0 ? 'Para reponer' : 'Nada para reponer'
  if (activa?.disponibles.length === 0) {
    detalle = 'Todavía no tenés una sucursal asignada'
  } else if (activa && activa.disponibles.length > 1) {
    // Con una sola no hace falta aclarar cuál es.
    detalle += activa.sucursal ? ` en ${activa.sucursal.nombre}` : ' entre todas las sucursales'
  }
  // Los productos activos las cuentan juntas: sin aclararlo, este puede dar más.
  if (critico.data?.productos.some((p) => p.variante)) {
    detalle += '. Cada variante cuenta por separado'
  }

  return (
    <Indicador
      titulo="Stock crítico"
      icono={TriangleAlert}
      ruta="/stock/critico"
      consulta={critico}
      detalle={detalle}
      alerta={total > 0}
    />
  )
}

// Indicadores del panel (HU-01-26). Cada uno se ve con el permiso de su listado.
// Ventas y ganancia, con el rango de fechas, se suman con el módulo de ventas.
export function IndicadoresPanel() {
  return (
    <section
      aria-label="Indicadores"
      className="mt-6 grid max-w-xl gap-4 empty:hidden sm:grid-cols-2"
    >
      <ConPermiso permisos={['productos.ver']}>
        <ProductosActivos />
      </ConPermiso>
      <ConPermiso permisos={['stock.ver']}>
        <StockCritico />
      </ConPermiso>
    </section>
  )
}
