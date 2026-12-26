import { Download } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { FiltroCategoria, FiltroLista, FiltroMarca, Vacio } from '@/components/Listado'
import { ProductosAparte } from '@/components/ProductosAparte'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useFormato } from '@/lib/preferencias'
import { useSucursalActiva } from '@/lib/sucursales'
import {
  aDireccionValorizacion,
  type FiltrosValorizacion,
  type GrupoValorizado,
  leerFiltrosValorizacion,
  leerVista,
  SIN_FILTROS,
  useExportarValorizacion,
  useValorizacion,
  type Valores,
  type Vista,
  VISTAS,
} from '@/lib/valorizacion'

function Totales({ total }: { total: Valores }) {
  const formato = useFormato()
  const tarjetas = [
    { titulo: 'Valor a costo', valor: total.costo, detalle: 'Lo que tenés invertido' },
    { titulo: 'Valor a precio de venta', valor: total.venta, detalle: 'Si vendés todo' },
    {
      titulo: 'Ganancia potencial',
      valor: total.ganancia,
      detalle: 'La diferencia entre los dos',
    },
  ]
  return (
    <dl className="grid gap-4 sm:grid-cols-3">
      {tarjetas.map(({ titulo, valor, detalle }) => (
        <Card key={titulo}>
          <CardContent className="grid gap-1">
            <dt className="text-muted-foreground">{titulo}</dt>
            <dd className="text-2xl font-medium wrap-anywhere tabular-nums">
              {formato.importe(valor)}
            </dd>
            <dd className="text-sm text-muted-foreground">{detalle}</dd>
          </CardContent>
        </Card>
      ))}
    </dl>
  )
}

// Un renglón por grupo y, al final, el total. En pantallas chicas la ganancia va debajo
// del nombre.
function Tabla({
  titulo,
  grupos,
  total,
}: {
  titulo: string
  grupos: GrupoValorizado[]
  total: Valores
}) {
  const formato = useFormato()
  const fila = (nombre: string, { costo, venta, ganancia }: Valores) => (
    <>
      <td className="py-3 pr-4 wrap-anywhere">
        {nombre}
        <span className="block text-xs font-normal text-muted-foreground sm:hidden">
          Ganancia {formato.importe(ganancia)}
        </span>
      </td>
      <td className="py-3 text-right tabular-nums">{formato.importe(costo)}</td>
      <td className="py-3 pl-4 text-right tabular-nums">{formato.importe(venta)}</td>
      <td className="hidden py-3 pl-4 text-right tabular-nums sm:table-cell">
        {formato.importe(ganancia)}
      </td>
    </>
  )
  return (
    <table className="w-full text-sm">
      <thead className="text-left align-bottom text-muted-foreground">
        <tr>
          <th className="py-2 pr-4 font-normal">{titulo}</th>
          <th className="py-2 text-right font-normal">A costo</th>
          <th className="py-2 pl-4 text-right font-normal">A venta</th>
          <th className="hidden py-2 pl-4 text-right font-normal sm:table-cell">
            Ganancia potencial
          </th>
        </tr>
      </thead>
      <tbody>
        {grupos.map((grupo) => (
          <tr key={grupo.id ?? ''} className="border-t align-top">
            {fila(grupo.nombre, grupo)}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t align-top font-medium">{fila('Total', total)}</tr>
      </tfoot>
    </table>
  )
}

// Cuánto dinero hay en mercadería (HU-02-44).
export function ValorizacionPage() {
  const [params, setParams] = useSearchParams()
  const { data: activa } = useSucursalActiva()
  const exportar = useExportarValorizacion()
  const disponibles = activa?.disponibles ?? []
  const verTodas = disponibles.length > 1 && !activa?.sucursal
  const leidos = leerFiltrosValorizacion(params)
  // Con una elegida arriba, rige esa.
  const filtros = { ...leidos, sucursal: verTodas ? leidos.sucursal : '' }
  const variasSucursales = verTodas && !filtros.sucursal
  const pedida = leerVista(params)
  // Con una sola, agrupar por sucursal repetiría el total.
  const vista = pedida === 'sucursal' && !variasSucursales ? 'categoria' : pedida
  const { data, error, isPending, isError, isPlaceholderData } = useValorizacion(filtros, !!activa)
  const sinSucursal = activa?.disponibles.length === 0
  const hayFiltros = Object.values(filtros).some(Boolean)
  const hayAlgo = !!data && data.productos + data.sinCosto + data.negativos > 0
  const mostrar = (nuevos: FiltrosValorizacion, nueva: Vista) =>
    setParams(aDireccionValorizacion(nuevos, nueva), { replace: true })
  const cambiar = (cambio: Partial<FiltrosValorizacion>) => {
    exportar.reset()
    mostrar({ ...filtros, ...cambio }, vista)
  }
  const grupos = data && {
    categoria: data.porCategoria,
    marca: data.porMarca,
    sucursal: data.porSucursal,
  }[vista]
  // Con otros filtros, los listados empiezan de nuevo por la primera página.
  const claveFiltros = Object.values(filtros).join()

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium">Valorización del inventario</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Cuánto dinero tenés hoy en mercadería
            {/* Con una sola sucursal no hace falta aclarar cuál es. */}
            {disponibles.length > 1 &&
              (activa?.sucursal ? ` en ${activa.sucursal.nombre}` : ' en todas las sucursales')}
            .
          </p>
        </div>
        {hayAlgo && (
          <Button
            variant="outline"
            disabled={exportar.isPending || isPlaceholderData}
            onClick={() => exportar.mutate(filtros)}
          >
            <Download aria-hidden /> {exportar.isPending ? 'Exportando…' : 'Exportar a Excel'}
          </Button>
        )}
      </div>

      {exportar.isError && (
        <AvisoError
          error={exportar.error}
          generico="No pudimos exportar el reporte. Probá de nuevo en unos minutos."
        />
      )}
      {isPending && <p>Cargando…</p>}
      {isError && (
        <AvisoError
          error={error}
          generico="No pudimos cargar el reporte. Probá de nuevo en unos minutos."
        />
      )}
      {data && sinSucursal && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para ver cuánto vale su stock."
        />
      )}
      {data && !sinSucursal && !hayFiltros && !hayAlgo && (
        <Vacio
          titulo="Todavía no hay stock para valorizar"
          detalle="Cuando cargues el stock y el costo de tus productos, acá vas a ver cuánto valen."
        />
      )}
      {!sinSucursal && (hayFiltros || hayAlgo) && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            {verTodas && (
              <FiltroLista
                id="sucursal"
                titulo="Sucursal"
                elegida={filtros.sucursal}
                opciones={disponibles.map(({ id, nombre }) => ({ id, texto: nombre }))}
                onElegir={(sucursal) => cambiar({ sucursal })}
              />
            )}
            <FiltroCategoria
              categoria={filtros.categoria}
              onElegir={(categoria) => cambiar({ categoria })}
            />
            <FiltroMarca marca={filtros.marca} onElegir={(marca) => cambiar({ marca })} />
            {hayFiltros && (
              <Button variant="outline" onClick={() => cambiar(SIN_FILTROS)}>
                Quitar filtros
              </Button>
            )}
          </div>
          {data && !hayAlgo && (
            <p role="status" className="py-8 text-center text-muted-foreground">
              No hay stock con estos filtros.
            </p>
          )}
          {data && grupos && hayAlgo && (
            <div
              aria-busy={isPlaceholderData}
              className={`grid gap-6 transition-opacity ${isPlaceholderData ? 'opacity-60' : ''}`}
            >
              <Totales total={data.total} />
              {data.productos > 0 && (
                <Card>
                  <CardContent className="grid gap-4">
                    <div role="group" aria-label="Agrupar por" className="flex flex-wrap gap-2">
                      {(Object.keys(VISTAS) as Vista[])
                        .filter((v) => v !== 'sucursal' || variasSucursales)
                        .map((v) => (
                          <Button
                            key={v}
                            size="sm"
                            variant={v === vista ? 'default' : 'outline'}
                            aria-pressed={v === vista}
                            onClick={() => mostrar(filtros, v)}
                          >
                            Por {VISTAS[v].toLowerCase()}
                          </Button>
                        ))}
                    </div>
                    <Tabla titulo={VISTAS[vista]} grupos={grupos} total={data.total} />
                    <p className="text-sm text-muted-foreground">
                      Se usa el último costo y el precio de venta actual de cada producto, los dos
                      con IVA incluido.
                      {data.inactivos > 0 &&
                        (data.inactivos === 1
                          ? ' Incluye 1 producto inactivo que todavía tiene stock.'
                          : ` Incluye ${data.inactivos} productos inactivos que todavía tienen stock.`)}
                    </p>
                  </CardContent>
                </Card>
              )}
              {data.sinCosto > 0 && (
                <ProductosAparte key={`costo-${claveFiltros}`} motivo="SIN_COSTO" filtros={filtros} />
              )}
              {data.negativos > 0 && (
                <ProductosAparte
                  key={`negativo-${claveFiltros}`}
                  motivo="NEGATIVO"
                  filtros={filtros}
                />
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
