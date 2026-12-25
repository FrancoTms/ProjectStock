import { Download, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { Buscador, FiltroLista, Paginas, Vacio } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  aDireccionMovimientos,
  CODIGOS_TIPO,
  type FiltrosMovimientos,
  type HistorialMovimientos,
  leerFiltrosMovimientos,
  type MovimientoDeEmpresa,
  SIN_FILTROS,
  useExportarMovimientos,
  useHistorial,
  useUsuariosConMovimientos,
} from '@/lib/movimientos'
import { usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad } from '@/lib/productos'
import { conVariante, MOTIVOS, TIPOS_MOVIMIENTO } from '@/lib/stock'
import { type SucursalPropia, useSucursalActiva } from '@/lib/sucursales'

function Filtros({
  filtros,
  producto,
  sucursales,
  onCambiar,
}: {
  filtros: FiltrosMovimientos
  producto: HistorialMovimientos['producto']
  // Las que se pueden elegir. Vacío = se ve una sola.
  sucursales: SucursalPropia[]
  onCambiar: (cambio: Partial<FiltrosMovimientos>) => void
}) {
  const { data: usuarios } = useUsuariosConMovimientos()
  const hayFiltros = aDireccionMovimientos({ ...filtros, pagina: 1 }).size > 0
  return (
    <div className="flex flex-wrap items-end gap-3">
      {filtros.producto ? (
        <div className="grid min-w-56 flex-1 gap-2">
          <span className="text-sm leading-none font-medium">Producto</span>
          <div className="flex h-8 items-center justify-between gap-2 rounded-lg border bg-muted pl-2.5 text-sm">
            <span className="truncate">{producto ? conVariante(producto) : '…'}</span>
            <Button
              size="icon-xs"
              variant="ghost"
              className="mr-1"
              title="Ver todos los productos"
              aria-label="Ver todos los productos"
              onClick={() => onCambiar({ producto: '' })}
            >
              <X aria-hidden />
            </Button>
          </div>
        </div>
      ) : (
        <Buscador buscar={filtros.buscar} onBuscar={(buscar) => onCambiar({ buscar })} />
      )}
      {sucursales.length > 0 && (
        <FiltroLista
          id="sucursal"
          titulo="Sucursal"
          elegida={filtros.sucursal}
          opciones={sucursales.map(({ id, nombre }) => ({ id, texto: nombre }))}
          onElegir={(sucursal) => onCambiar({ sucursal })}
        />
      )}
      <FiltroLista
        id="tipo"
        titulo="Tipo"
        todas="Todos"
        elegida={filtros.tipo}
        opciones={CODIGOS_TIPO.map((tipo) => ({ id: tipo, texto: TIPOS_MOVIMIENTO[tipo] }))}
        onElegir={(tipo) => onCambiar({ tipo: tipo as FiltrosMovimientos['tipo'] })}
      />
      <FiltroLista
        id="usuario"
        titulo="Usuario"
        todas="Todos"
        elegida={filtros.usuario}
        opciones={usuarios?.map(({ id, nombre }) => ({ id, texto: nombre }))}
        onElegir={(usuario) => onCambiar({ usuario })}
      />
      <div className="grid gap-2">
        <Label htmlFor="desde">Desde</Label>
        <Input
          id="desde"
          type="date"
          max={filtros.hasta || undefined}
          value={filtros.desde}
          onChange={(e) => onCambiar({ desde: e.target.value })}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="hasta">Hasta</Label>
        <Input
          id="hasta"
          type="date"
          min={filtros.desde || undefined}
          value={filtros.hasta}
          onChange={(e) => onCambiar({ hasta: e.target.value })}
        />
      </div>
      {hayFiltros && (
        <Button variant="outline" onClick={() => onCambiar(SIN_FILTROS)}>
          Quitar filtros
        </Button>
      )}
    </div>
  )
}

function Fila({
  movimiento,
  conSucursal,
  conEnlace,
}: {
  movimiento: MovimientoDeEmpresa
  conSucursal: boolean
  conEnlace: boolean
}) {
  const formato = useFormato()
  const { autor, cantidad, creadoEn, observacion, producto, stockResultante, sucursal } = movimiento
  const nombre = conVariante(producto)
  return (
    <tr className="border-t align-top">
      <td className="py-3 pr-4">
        {formato.fecha(creadoEn, true)}
        <span className="block text-xs wrap-anywhere text-muted-foreground lg:hidden">{autor}</span>
      </td>
      <td className="py-3 pr-4 wrap-anywhere">
        {conEnlace ? (
          <Link to={`/productos/${producto.id}`} className="font-medium hover:underline">
            {nombre}
          </Link>
        ) : (
          <span className="font-medium">{nombre}</span>
        )}
        <span className="block text-xs text-muted-foreground">
          {producto.sku}
          {conSucursal && ` · ${sucursal}`}
        </span>
        <span className="block text-xs text-muted-foreground md:hidden">
          <Que movimiento={movimiento} />
          {observacion && <span className="block">{observacion}</span>}
        </span>
      </td>
      <td className="hidden py-3 pr-4 wrap-anywhere md:table-cell">
        <Que movimiento={movimiento} />
        {observacion && <span className="block text-xs text-muted-foreground">{observacion}</span>}
      </td>
      <td className="py-3 pr-4 text-right tabular-nums">
        {Number(cantidad) > 0 && '+'}
        {formatearCantidad(cantidad, producto.unidadMedida)}
      </td>
      <td className="py-3 text-right tabular-nums lg:pr-4">
        {formatearCantidad(stockResultante, producto.unidadMedida)}
      </td>
      <td className="hidden py-3 wrap-anywhere lg:table-cell">{autor}</td>
    </tr>
  )
}

const Que = ({ movimiento: { motivo, tipo } }: { movimiento: MovimientoDeEmpresa }) => (
  <>
    {TIPOS_MOVIMIENTO[tipo]}
    {motivo && `: ${MOTIVOS[motivo].toLowerCase()}`}
  </>
)

// Todas las entradas y salidas de stock (HU-02-29). Solo se consulta: un error se
// corrige con otro movimiento.
export function MovimientosPage() {
  const [params, setParams] = useSearchParams()
  const { data: activa } = useSucursalActiva()
  const { puede } = usePermisos()
  const exportar = useExportarMovimientos()
  const disponibles = activa?.disponibles ?? []
  const verTodas = disponibles.length > 1 && !activa?.sucursal
  const leidos = leerFiltrosMovimientos(params)
  // Con una elegida arriba, rige esa.
  const filtros = { ...leidos, sucursal: verTodas ? leidos.sucursal : '' }
  const historial = useHistorial(filtros, !!activa)
  const lista = historial.data
  const sinSucursal = activa?.disponibles.length === 0
  const hayFiltros = aDireccionMovimientos({ ...filtros, pagina: 1 }).size > 0
  const cambiar = (cambio: Partial<FiltrosMovimientos>) => {
    exportar.reset()
    // Con otro filtro se empieza de nuevo por la primera página.
    setParams(aDireccionMovimientos({ ...filtros, pagina: 1, ...cambio }), { replace: true })
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium">Movimientos</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Entradas y salidas de stock
            {/* Con una sola sucursal no hace falta aclarar cuál es. */}
            {disponibles.length > 1 &&
              (activa?.sucursal ? ` de ${activa.sucursal.nombre}` : ' de todas las sucursales')}
            , primero las últimas.
          </p>
        </div>
        {!!lista?.total && (
          <Button
            variant="outline"
            disabled={exportar.isPending || historial.isPlaceholderData}
            onClick={() => exportar.mutate(filtros)}
          >
            <Download aria-hidden /> {exportar.isPending ? 'Exportando…' : 'Exportar a Excel'}
          </Button>
        )}
      </div>

      {exportar.isError && (
        <AvisoError
          error={exportar.error}
          generico="No pudimos exportar los movimientos. Probá de nuevo en unos minutos."
        />
      )}
      {historial.isPending && <p>Cargando…</p>}
      {historial.isError && (
        <AvisoError
          error={historial.error}
          generico="No pudimos cargar los movimientos. Probá de nuevo en unos minutos."
        />
      )}
      {lista && sinSucursal && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para ver sus movimientos."
        />
      )}
      {lista && !sinSucursal && !hayFiltros && lista.total === 0 && (
        <Vacio
          titulo="Todavía no hay movimientos"
          detalle="Cuando cargues o ajustes el stock de un producto, va a quedar registrado acá."
        />
      )}
      {!sinSucursal && (hayFiltros || !!lista?.total) && (
        <Card>
          <CardContent className="grid gap-4">
            <Filtros
              filtros={filtros}
              producto={lista?.producto ?? null}
              sucursales={verTodas ? disponibles : []}
              onCambiar={cambiar}
            />
            {lista?.total === 0 && (
              <p role="status" className="py-8 text-center text-muted-foreground">
                No hay movimientos con estos filtros.
              </p>
            )}
            {!!lista?.total && (
              <>
                <table
                  aria-busy={historial.isPlaceholderData}
                  className={`w-full text-sm transition-opacity ${historial.isPlaceholderData ? 'opacity-60' : ''}`}
                >
                  <thead className="text-left align-bottom text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-4 font-normal">Fecha</th>
                      <th className="py-2 pr-4 font-normal">Producto</th>
                      <th className="hidden py-2 pr-4 font-normal md:table-cell">Movimiento</th>
                      <th className="py-2 pr-4 text-right font-normal">Cantidad</th>
                      <th className="py-2 text-right font-normal lg:pr-4">Quedó</th>
                      <th className="hidden py-2 font-normal lg:table-cell">Usuario</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lista.movimientos.map((movimiento) => (
                      <Fila
                        key={movimiento.id}
                        movimiento={movimiento}
                        conSucursal={verTodas}
                        conEnlace={puede('productos.ver')}
                      />
                    ))}
                  </tbody>
                </table>
                <Paginas
                  lista={lista}
                  uno="movimiento"
                  varios="movimientos"
                  onIr={(pagina) => cambiar({ pagina })}
                />
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
