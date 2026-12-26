import { ArrowLeft, ArrowLeftRight, Download, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { EstadoStock } from '@/components/CeldasStock'
import { FiltroCategoria, FiltroLista, FiltroMarca, Vacio } from '@/components/Listado'
import { PorLlegar } from '@/components/PorLlegar'
import { SinGuardar } from '@/components/SinGuardar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { formatearCantidad, UNIDADES } from '@/lib/productos'
import {
  aDireccionReposicion,
  type Agrupar,
  agruparRenglones,
  calcularRenglon,
  type Cambio,
  claveDe,
  GRUPOS,
  leerVistaReposicion,
  type RenglonCalculado,
  useExportarReposicion,
  useReposicion,
  type Vista,
} from '@/lib/reposicion'
import { conVariante } from '@/lib/stock'
import { useSucursalActiva } from '@/lib/sucursales'

const productos = (cuantos: number) => `${cuantos} ${cuantos === 1 ? 'producto' : 'productos'}`

// Uno que falta en varias sucursales cuenta una sola vez.
const contar = (renglones: RenglonCalculado[]) =>
  productos(new Set(renglones.map((c) => c.renglon.productoId)).size)

function Fila({
  calculado: { renglon, traer, texto, error },
  conSucursal,
  onCambiar,
}: {
  calculado: RenglonCalculado
  conSucursal: boolean
  onCambiar: (cambio: Cambio) => void
}) {
  const { producto, cantidad, minimo, maximo, nivel } = renglon
  const { unidadMedida } = producto
  const nombre = conVariante(producto)
  const limites = [
    { nombre: 'Mínimo', valor: minimo },
    { nombre: 'Máximo', valor: maximo },
  ]
  return (
    <tr className="border-t align-top">
      <td className="py-3 pr-4">
        <span className="font-medium wrap-anywhere">{producto.nombre}</span>
        {producto.variante && (
          <span className="wrap-anywhere text-muted-foreground"> ({producto.variante})</span>
        )}
        <span className="block text-xs wrap-anywhere text-muted-foreground">
          {producto.sku}
          {conSucursal && ` · ${renglon.sucursal}`}
        </span>
        <span className="mt-0.5 block text-xs sm:hidden">
          Hay {formatearCantidad(cantidad, unidadMedida)}
        </span>
        <PorLlegar porLlegar={renglon.porLlegar} unidad={unidadMedida} />
        {renglon.traer.length > 0 && (
          <label className="mt-1 flex items-start gap-1.5 text-xs">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={traer.length > 0}
              // La cantidad a comprar se vuelve a calcular.
              onChange={(e) => onCambiar({ sinTraer: !e.target.checked, texto: undefined })}
            />
            <span className="wrap-anywhere">
              Traer{' '}
              {renglon.traer
                .map((t) => `${formatearCantidad(t.cantidad, unidadMedida)} de ${t.sucursal}`)
                .join(' y ')}
              <span className="sr-only">: {nombre}</span>
            </span>
          </label>
        )}
      </td>
      <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">
        {formatearCantidad(cantidad, unidadMedida)}
      </td>
      {limites.map(({ nombre: limite, valor }) => (
        <td key={limite} className="hidden py-3 pr-4 text-right tabular-nums md:table-cell">
          {valor === null ? (
            <span className="text-muted-foreground">—</span>
          ) : (
            formatearCantidad(valor, unidadMedida)
          )}
        </td>
      ))}
      <td className="hidden py-3 pr-4 sm:table-cell">
        <EstadoStock cantidad={cantidad} nivel={nivel} />
      </td>
      <td className="w-28 py-2 pr-2 sm:w-40">
        <div className="flex items-center gap-2">
          <Input
            className="w-20"
            inputMode="decimal"
            autoComplete="off"
            aria-label={`Cantidad a comprar de ${nombre}${conSucursal ? ` para ${renglon.sucursal}` : ''}`}
            aria-invalid={!!error}
            value={texto}
            onChange={(e) => onCambiar({ texto: e.target.value })}
          />
          <span className="hidden text-muted-foreground sm:inline">
            {UNIDADES[unidadMedida].por}
          </span>
        </div>
        <MensajeCampo error={error} />
      </td>
      <td className="py-3 text-right">
        <Button
          size="icon-xs"
          variant="ghost"
          title="Quitar"
          aria-label={`Quitar ${nombre}${conSucursal ? ` de ${renglon.sucursal}` : ''}`}
          onClick={() => onCambiar({ quitado: true })}
        >
          <X aria-hidden />
        </Button>
      </td>
    </tr>
  )
}

// La lista de compra, con cuánto pedir de cada producto (HU-02-38).
export function ReposicionPage() {
  const [params, setParams] = useSearchParams()
  const vista = leerVistaReposicion(params)
  const { categoria, marca } = vista
  const reposicion = useReposicion({ categoria, marca })
  const { data: activa } = useSucursalActiva()
  const exportar = useExportarReposicion()
  // Por renglón: se mantienen al filtrar o cambiar de sucursal.
  const [cambios, setCambios] = useState<Record<string, Cambio>>({})
  const [sinExportar, setSinExportar] = useState(false)

  const lista = reposicion.data
  const sinSucursal = activa?.disponibles.length === 0
  const variasSucursales = (activa?.disponibles.length ?? 0) > 1
  const verTodas = variasSucursales && !activa?.sucursal
  // Con una elegida arriba, sería un solo grupo.
  const agrupar = vista.agrupar === 'sucursal' && !verTodas ? '' : vista.agrupar
  const hayFiltros = !!categoria || !!marca

  const mostrar = (cambio: Partial<Vista>) => {
    exportar.reset()
    setParams(aDireccionReposicion({ ...vista, ...cambio }), { replace: true })
  }
  const cambiar = (clave: string, cambio: Cambio) => {
    exportar.reset()
    setSinExportar(true)
    setCambios((antes) => ({ ...antes, [clave]: { ...antes[clave], ...cambio } }))
  }
  const restaurar = () => {
    exportar.reset()
    setSinExportar(false)
    setCambios({})
  }

  const quedan = (lista?.productos ?? []).filter((r) => !cambios[claveDe(r)]?.quitado)
  const grupos = agruparRenglones(
    quedan.map((r) => calcularRenglon(r, cambios[claveDe(r)])),
    agrupar,
  )
  const calculados = grupos.flatMap((g) => g.renglones)
  const aComprar = calculados.filter((c) => c.comprar)
  const aTraer = calculados.filter((c) => c.traer.length)
  // En 0 y sin nada para traer, no va.
  const aExportar = calculados.filter((c) => c.comprar || c.traer.length)
  const conError = calculados.some((c) => c.error)
  const quitados = (lista?.productos.length ?? 0) - quedan.length

  const opciones = (Object.keys(GRUPOS) as Agrupar[])
    .filter((grupo) => grupo !== 'sucursal' || verTodas)
    .map((grupo) => ({ id: grupo, texto: GRUPOS[grupo].nombre }))

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      {sinExportar && <SinGuardar que="cambios en la lista" />}
      <div>
        <Link
          to="/stock/critico"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Stock crítico
        </Link>
        <h1 className="text-xl font-medium">Lista de reposición</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Cuánto comprar
          {variasSucursales &&
            (activa?.sucursal ? ` para ${activa.sucursal.nombre}` : ' para cada sucursal')}{' '}
          para llegar al máximo de cada producto o, si no tiene, al doble de su mínimo. Ya
          descuenta lo que está por llegar.
        </p>
      </div>

      {reposicion.isPending && <p>Cargando…</p>}
      {reposicion.isError && (
        <AvisoError
          error={reposicion.error}
          generico="No pudimos armar la lista. Probá de nuevo en unos minutos."
        />
      )}
      {lista && sinSucursal && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para armar su lista."
        />
      )}
      {lista && !sinSucursal && !hayFiltros && lista.total === 0 && (
        <Vacio
          titulo="No hay nada para pedir"
          detalle="Un producto aparece acá cuando llega a su mínimo y no alcanza con lo que está por llegar."
        />
      )}
      {lista && !sinSucursal && (hayFiltros || lista.total > 0) && (
        <Card>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <FiltroCategoria
                categoria={categoria}
                onElegir={(elegida) => mostrar({ categoria: elegida })}
              />
              <FiltroMarca marca={marca} onElegir={(elegida) => mostrar({ marca: elegida })} />
              <FiltroLista
                id="agrupar"
                titulo="Agrupar por"
                todas="Sin agrupar"
                elegida={agrupar}
                opciones={opciones}
                onElegir={(elegido) => mostrar({ agrupar: elegido as Agrupar | '' })}
              />
            </div>
            {lista.total > lista.productos.length && (
              <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                Son {lista.total} y acá están los {lista.productos.length} más urgentes. Para ver
                los demás, filtrá por categoría o marca.
              </p>
            )}
            {lista.total === 0 ? (
              <div role="status" className="grid justify-items-center gap-3 py-8 text-center">
                <p className="text-muted-foreground">No hay nada para pedir con estos filtros.</p>
                <Button variant="outline" onClick={() => mostrar({ categoria: '', marca: '' })}>
                  Quitar filtros
                </Button>
              </div>
            ) : (
              <>
                {calculados.length === 0 ? (
                  <p role="status" className="py-8 text-center text-muted-foreground">
                    Quitaste todos los productos de la lista.
                  </p>
                ) : (
                  <table
                    aria-busy={reposicion.isPlaceholderData}
                    className={`w-full text-sm transition-opacity ${reposicion.isPlaceholderData ? 'opacity-60' : ''}`}
                  >
                    <thead className="text-left align-bottom text-muted-foreground">
                      <tr>
                        <th className="py-2 font-normal">Producto</th>
                        <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">
                          Stock
                        </th>
                        <th className="hidden py-2 pr-4 text-right font-normal md:table-cell">
                          Mínimo
                        </th>
                        <th className="hidden py-2 pr-4 text-right font-normal md:table-cell">
                          Máximo
                        </th>
                        <th className="hidden py-2 pr-4 font-normal sm:table-cell">Estado</th>
                        <th className="py-2 font-normal">Comprar</th>
                        <th>
                          <span className="sr-only">Acciones</span>
                        </th>
                      </tr>
                    </thead>
                    {grupos.map((grupo) => (
                      <tbody key={grupo.id}>
                        {agrupar && (
                          <tr className="border-t bg-muted/40">
                            <th
                              scope="rowgroup"
                              colSpan={7}
                              className="px-2 py-2 text-left font-medium wrap-anywhere"
                            >
                              {grupo.titulo}
                              <span className="font-normal text-muted-foreground">
                                {' · '}
                                {contar(grupo.renglones)}
                              </span>
                            </th>
                          </tr>
                        )}
                        {grupo.renglones.map((calculado) => {
                          const clave = claveDe(calculado.renglon)
                          return (
                            <Fila
                              key={clave}
                              calculado={calculado}
                              conSucursal={verTodas && agrupar !== 'sucursal'}
                              onCambiar={(cambio) => cambiar(clave, cambio)}
                            />
                          )
                        })}
                      </tbody>
                    ))}
                  </table>
                )}
                <p role="status" className="text-sm text-muted-foreground">
                  {contar(aComprar)} para comprar
                  {aTraer.length > 0 && ` · ${contar(aTraer)} para traer de otra sucursal`}
                  {quitados > 0 && ` · ${quitados} ${quitados === 1 ? 'quitado' : 'quitados'}`}
                </p>
                {exportar.isError && (
                  <AvisoError
                    error={exportar.error}
                    generico="No pudimos exportar la lista. Probá de nuevo en unos minutos."
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={
                      exportar.isPending ||
                      reposicion.isPlaceholderData ||
                      conError ||
                      !aExportar.length
                    }
                    onClick={() =>
                      exportar.mutate(aExportar, { onSuccess: () => setSinExportar(false) })
                    }
                  >
                    <Download aria-hidden /> {exportar.isPending ? 'Exportando…' : 'Exportar a Excel'}
                  </Button>
                  {aTraer.length > 0 && (
                    <Button variant="outline" asChild>
                      <Link to="/stock/transferencias/nueva">
                        <ArrowLeftRight aria-hidden /> Nueva transferencia
                      </Link>
                    </Button>
                  )}
                  {Object.keys(cambios).length > 0 && (
                    <Button variant="ghost" onClick={restaurar}>
                      Volver a lo sugerido
                    </Button>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}
      {lista && !sinSucursal && (lista.cubiertos > 0 || lista.sinLimites > 0) && (
        <div className="grid gap-1 text-sm text-muted-foreground">
          {lista.cubiertos > 0 && (
            <p>
              {productos(lista.cubiertos)} en el mínimo o por debajo no{' '}
              {lista.cubiertos === 1 ? 'aparece' : 'aparecen'} porque alcanza con lo que está{' '}
              <Link to="/stock/por-llegar" className="underline">
                por llegar
              </Link>
              .
            </p>
          )}
          {lista.sinLimites > 0 && (
            <p>
              {productos(lista.sinLimites)} sin stock no{' '}
              {lista.sinLimites === 1 ? 'aparece' : 'aparecen'} porque no{' '}
              {lista.sinLimites === 1 ? 'tiene' : 'tienen'} mínimo ni máximo. Se definen en{' '}
              <Link to="/stock?estado=sin" className="underline">
                Inventario
              </Link>
              .
            </p>
          )}
        </div>
      )}
    </div>
  )
}
