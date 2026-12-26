import { ArrowLeft, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { BajaVencido } from '@/components/BajaVencido'
import { Buscador, FiltroCategoria, FiltroLista, Paginas, Vacio } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad } from '@/lib/productos'
import { conVariante } from '@/lib/stock'
import { useSucursalActiva } from '@/lib/sucursales'
import {
  aDireccionVencimientos,
  ESTADOS_VENCIMIENTO,
  type EstadoVencimiento,
  type FiltrosVencimientos,
  leerFiltrosVencimientos,
  type LotePorVencer,
  type TotalVencimientos,
  useVencimientos,
} from '@/lib/vencimientos'

// Las de la tabla: el formulario ocupa el ancho completo.
const COLUMNAS = 4

function textoDias(dias: number) {
  if (dias === 0) return 'Vence hoy'
  if (dias === 1) return 'Vence mañana'
  if (dias > 1) return `En ${dias} días`
  return dias === -1 ? 'Venció ayer' : `Hace ${-dias} días`
}

function Total({ titulo, total }: { titulo: string; total: TotalVencimientos }) {
  const formato = useFormato()
  return (
    <Card>
      <CardContent className="grid gap-1">
        <p className="text-sm text-muted-foreground">{titulo}</p>
        <p className="text-2xl font-medium tabular-nums">
          {total.lotes} {total.lotes === 1 ? 'lote' : 'lotes'}
        </p>
        {total.valor !== undefined && total.lotes > 0 && (
          <p className="text-sm text-muted-foreground">
            {formato.importe(total.valor)} a costo
            {!!total.sinCosto && ` · ${total.sinCosto} sin costo cargado`}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function Fila({
  lote,
  conSucursal,
  conEnlace,
  conValor,
  puedeDarDeBaja,
  onBaja,
}: {
  lote: LotePorVencer
  conSucursal: boolean
  conEnlace: boolean
  conValor: boolean
  puedeDarDeBaja: boolean
  onBaja: (texto: string) => void
}) {
  const formato = useFormato()
  const [abierto, setAbierto] = useState(false)
  const { producto, sucursal, codigo, cantidad, valor, vencimiento, dias } = lote
  const nombre = conVariante(producto)
  const { estilo } = ESTADOS_VENCIMIENTO[dias < 0 ? 'VENCIDO' : 'POR_VENCER']
  const textoValor = valor === null ? 'Sin costo' : formato.importe(valor ?? null)
  return (
    <>
      <tr className="border-t align-top">
        <td className="py-3 pr-4 wrap-anywhere">
          {conEnlace ? (
            <Link to={`/productos/${producto.id}`} className="font-medium hover:underline">
              {nombre}
            </Link>
          ) : (
            <span className="font-medium">{nombre}</span>
          )}
          <span className="block text-xs text-muted-foreground">
            Lote {codigo}
            {conSucursal && ` · ${sucursal}`}
          </span>
        </td>
        <td className="py-3 pr-4 text-right tabular-nums">
          {formatearCantidad(cantidad, producto.unidadMedida)}
          {conValor && (
            <span className="block text-xs text-muted-foreground sm:hidden">{textoValor}</span>
          )}
        </td>
        {conValor && (
          <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">{textoValor}</td>
        )}
        <td className="py-3">
          {/* En el celular, el botón va debajo de la fecha. */}
          <div className="flex flex-col items-start gap-2 sm:flex-row sm:justify-between">
            <div>
              <span className="block tabular-nums">{formato.dia(vencimiento)}</span>
              <span
                className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${estilo}`}
              >
                {textoDias(dias)}
              </span>
            </div>
            {puedeDarDeBaja && dias < 0 && (
              <Button
                size="sm"
                variant="outline"
                aria-expanded={abierto}
                aria-label={`Dar de baja el lote ${codigo} de ${nombre}`}
                onClick={() => setAbierto(!abierto)}
              >
                <Trash2 aria-hidden /> Dar de baja
              </Button>
            )}
          </div>
        </td>
      </tr>
      {abierto && (
        <tr className="bg-muted/40">
          <td colSpan={COLUMNAS} className="p-3">
            <BajaVencido
              // Si cambió lo que hay, se empieza de nuevo con esa cantidad.
              key={cantidad}
              lote={lote}
              onListo={(cuanto) => {
                setAbierto(false)
                onBaja(`Dimos de baja ${cuanto} del lote ${codigo} de ${nombre}.`)
              }}
              onCancelar={() => setAbierto(false)}
            />
          </td>
        </tr>
      )}
    </>
  )
}

// Lotes vencidos y por vencer, con lo que valen (HU-02-40).
export function VencimientosPage() {
  const [params, setParams] = useSearchParams()
  const filtros = leerFiltrosVencimientos(params)
  const vencimientos = useVencimientos(filtros)
  const { data: activa } = useSucursalActiva()
  const { puede, data: mios } = usePermisos()
  const [aviso, setAviso] = useState('')
  const cambiar = (cambio: Partial<FiltrosVencimientos>) => {
    setAviso('')
    setParams(aDireccionVencimientos({ ...filtros, pagina: 1, ...cambio }), { replace: true })
  }
  const lista = vencimientos.data
  const sinSucursal = activa?.disponibles.length === 0
  const variasSucursales = (activa?.disponibles.length ?? 0) > 1
  const hayFiltros = !!filtros.buscar || !!filtros.categoria || !!filtros.estado
  const conValor = puede('costos.ver')
  // Las mermas dependen del plan, y en una sucursal en solo consulta no se registran.
  const puedeDarDeBaja = ({ sucursalId }: LotePorVencer) =>
    puede('stock.ajustar') &&
    !!mios?.plan?.funciones.includes('CONTROL_INVENTARIO') &&
    !!activa?.disponibles.some((s) => s.id === sucursalId && !s.soloConsulta)

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div>
        <Link
          to="/stock"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Inventario
        </Link>
        <h1 className="text-xl font-medium">Vencimientos</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Lotes
          {/* Con una sola sucursal no hace falta aclarar cuál es. */}
          {variasSucursales &&
            (activa?.sucursal ? ` de ${activa.sucursal.nombre}` : ' de todas las sucursales')}{' '}
          que vencieron
          {lista &&
            ` o vencen en ${lista.diasDeAviso === 1 ? 'el próximo día' : `los próximos ${lista.diasDeAviso} días`}`}
          .
          {puede('empresa.editar') && (
            <>
              {' '}
              <Link to="/empresa" className="underline hover:text-foreground">
                Cambiar los días
              </Link>
            </>
          )}
        </p>
      </div>

      <p role="status" className={aviso ? 'rounded-lg bg-muted p-3 text-sm' : 'sr-only'}>
        {aviso}
      </p>
      {vencimientos.isPending && <p>Cargando…</p>}
      {vencimientos.isError && (
        <AvisoError
          error={vencimientos.error}
          generico="No pudimos cargar los vencimientos. Probá de nuevo en unos minutos."
        />
      )}
      {lista && sinSucursal && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para ver sus vencimientos."
        />
      )}
      {lista && !sinSucursal && !hayFiltros && lista.total === 0 && (
        <Vacio
          titulo="No hay nada vencido ni por vencer"
          detalle="Acá aparecen los lotes de los productos que llevan control de vencimiento. Se activa al crear o editar cada producto."
        />
      )}
      {lista && !sinSucursal && (hayFiltros || lista.total > 0) && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Total titulo="Vencidos" total={lista.vencidos} />
            <Total titulo="Por vencer" total={lista.porVencer} />
          </div>
          <Card>
            <CardContent className="grid gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <Buscador buscar={filtros.buscar} onBuscar={(buscar) => cambiar({ buscar })} />
                <FiltroCategoria
                  categoria={filtros.categoria}
                  onElegir={(categoria) => cambiar({ categoria })}
                />
                <FiltroLista
                  id="estado"
                  titulo="Estado"
                  todas="Todos"
                  elegida={filtros.estado}
                  opciones={Object.entries(ESTADOS_VENCIMIENTO).map(([id, { nombre }]) => ({
                    id,
                    texto: nombre,
                  }))}
                  onElegir={(estado) => cambiar({ estado: estado as EstadoVencimiento | '' })}
                />
              </div>
              {lista.total === 0 ? (
                <div role="status" className="grid justify-items-center gap-3 py-8 text-center">
                  <p className="text-muted-foreground">No hay lotes con estos filtros.</p>
                  <Button
                    variant="outline"
                    onClick={() => cambiar({ buscar: '', categoria: '', estado: '' })}
                  >
                    Quitar filtros
                  </Button>
                </div>
              ) : (
                <>
                  <table
                    aria-busy={vencimientos.isPlaceholderData}
                    className={`w-full text-sm transition-opacity ${vencimientos.isPlaceholderData ? 'opacity-60' : ''}`}
                  >
                    <thead className="text-left align-bottom text-muted-foreground">
                      <tr>
                        <th className="py-2 font-normal">Producto</th>
                        <th className="py-2 pr-4 text-right font-normal">Cantidad</th>
                        {conValor && (
                          <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">
                            Valor a costo
                          </th>
                        )}
                        <th className="py-2 font-normal">Vencimiento</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lista.lotes.map((lote) => (
                        <Fila
                          key={lote.id}
                          lote={lote}
                          conSucursal={variasSucursales && !activa?.sucursal}
                          conEnlace={puede('productos.ver')}
                          conValor={conValor}
                          puedeDarDeBaja={puedeDarDeBaja(lote)}
                          onBaja={setAviso}
                        />
                      ))}
                    </tbody>
                  </table>
                  <Paginas
                    lista={lista}
                    uno="lote"
                    varios="lotes"
                    onIr={(pagina) => cambiar({ pagina })}
                  />
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
