import { Plus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { ConPermiso } from '@/components/ConPermiso'
import { FiltroLista, RangoFechas, Vacio } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  aDireccionMermas,
  CODIGOS_MERMA,
  type FiltrosMermas,
  leerFiltrosMermas,
  SIN_FILTROS,
  type TotalMermas,
  useMermas,
} from '@/lib/mermas'
import { aDireccionMovimientos, SIN_FILTROS as TODOS_LOS_MOVIMIENTOS } from '@/lib/movimientos'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad } from '@/lib/productos'
import { TIPOS_MERMA } from '@/lib/stock'
import { useSucursalActiva } from '@/lib/sucursales'

type Renglon = TotalMermas & { id: string; nombre: string }

// Un renglón por tipo o por sucursal y, al final, el total.
function Tabla({ titulo, filas, total }: { titulo: string; filas: Renglon[]; total: TotalMermas }) {
  const formato = useFormato()
  const conImporte = total.importe !== undefined
  const celdas = ({ cantidades, importe, sinCosto }: TotalMermas) => (
    <>
      <td className="py-3 text-right tabular-nums">
        {cantidades.map(({ unidadMedida, cantidad }) => (
          <span key={unidadMedida} className="block">
            {formatearCantidad(cantidad, unidadMedida)}
          </span>
        ))}
      </td>
      {conImporte && (
        <td className="py-3 pl-4 text-right tabular-nums">
          {formato.importe(importe ?? null)}
          {!!sinCosto && (
            <span className="block text-xs text-muted-foreground">{sinCosto} sin costo</span>
          )}
        </td>
      )}
    </>
  )
  return (
    <table className="w-full text-sm">
      <thead className="text-left align-bottom text-muted-foreground">
        <tr>
          <th className="py-2 pr-4 font-normal">{titulo}</th>
          <th className="py-2 text-right font-normal">Cantidad</th>
          {conImporte && <th className="py-2 pl-4 text-right font-normal">Importe a costo</th>}
        </tr>
      </thead>
      <tbody>
        {filas.map((fila) => (
          <tr key={fila.id} className="border-t align-top">
            <td className="py-3 pr-4 wrap-anywhere">{fila.nombre}</td>
            {celdas(fila)}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t align-top font-medium">
          <td className="py-3 pr-4">Total</td>
          {celdas(total)}
        </tr>
      </tfoot>
    </table>
  )
}

// Cuánto se pierde y por qué (HU-02-26).
export function MermasPage() {
  const [params, setParams] = useSearchParams()
  const { data: activa } = useSucursalActiva()
  const disponibles = activa?.disponibles ?? []
  const verTodas = disponibles.length > 1 && !activa?.sucursal
  const leidos = leerFiltrosMermas(params)
  // Con una elegida arriba, rige esa.
  const filtros = { ...leidos, sucursal: verTodas ? leidos.sucursal : '' }
  const { data, error, isPending, isError, isPlaceholderData } = useMermas(filtros, !!activa)
  const sinSucursal = activa?.disponibles.length === 0
  const hayFiltros = aDireccionMermas(filtros).size > 0
  const hayMermas = !!data?.total.cantidades.length
  const cambiar = (cambio: Partial<FiltrosMermas>) =>
    setParams(aDireccionMermas({ ...filtros, ...cambio }), { replace: true })
  const { sucursal, desde, hasta } = filtros
  const enMovimientos = aDireccionMovimientos({
    ...TODOS_LOS_MOVIMIENTOS,
    tipo: 'MERMA',
    sucursal,
    desde,
    hasta,
  })

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium">Mermas</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Roturas, vencidos, robos, consumo interno y faltantes de transferencias
            {/* Con una sola sucursal no hace falta aclarar cuál es. */}
            {disponibles.length > 1 &&
              (activa?.sucursal ? ` de ${activa.sucursal.nombre}` : ' de todas las sucursales')}
            .
          </p>
        </div>
        {!sinSucursal && (
          <ConPermiso permisos={['stock.ver', 'stock.ajustar']}>
            <Button asChild>
              <Link to="/stock/mermas/nueva">
                <Plus aria-hidden /> Registrar merma
              </Link>
            </Button>
          </ConPermiso>
        )}
      </div>

      {isPending && <p>Cargando…</p>}
      {isError && (
        <AvisoError
          error={error}
          generico="No pudimos cargar las mermas. Probá de nuevo en unos minutos."
        />
      )}
      {data && sinSucursal && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para ver sus mermas."
        />
      )}
      {data && !sinSucursal && !hayFiltros && !hayMermas && (
        <Vacio
          titulo="Todavía no hay mermas"
          detalle="Cuando registres algo que se rompió, venció, robaron o se usó en el local, acá vas a ver cuánto suma."
        />
      )}
      {!sinSucursal && (hayFiltros || hayMermas) && (
        <Card>
          <CardContent className="grid gap-6">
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
              <FiltroLista
                id="tipo"
                titulo="Tipo"
                todas="Todos"
                elegida={filtros.tipo}
                opciones={CODIGOS_MERMA.map((id) => ({ id, texto: TIPOS_MERMA[id] }))}
                onElegir={(tipo) => cambiar({ tipo: tipo as FiltrosMermas['tipo'] })}
              />
              <RangoFechas desde={desde} hasta={hasta} onCambiar={cambiar} />
              {hayFiltros && (
                <Button variant="outline" onClick={() => cambiar(SIN_FILTROS)}>
                  Quitar filtros
                </Button>
              )}
            </div>
            {data && !hayMermas && (
              <p role="status" className="py-8 text-center text-muted-foreground">
                No hay mermas con estos filtros.
              </p>
            )}
            {data && hayMermas && (
              <div
                aria-busy={isPlaceholderData}
                className={`grid gap-6 transition-opacity ${isPlaceholderData ? 'opacity-60' : ''}`}
              >
                <Tabla
                  titulo="Tipo"
                  filas={data.porTipo.map((t) => ({
                    ...t,
                    id: t.tipo,
                    nombre: TIPOS_MERMA[t.tipo],
                  }))}
                  total={data.total}
                />
                {verTodas && !filtros.sucursal && (
                  <Tabla titulo="Sucursal" filas={data.porSucursal} total={data.total} />
                )}
                {data.total.importe !== undefined && (
                  <p className="text-sm text-muted-foreground">
                    El importe usa el costo que tenía cada producto al registrar la merma.
                    {!!data.total.sinCosto && ' Las que no tenían costo cargado no suman.'}
                  </p>
                )}
                <ConPermiso permisos={['stock.ver']}>
                  <Link
                    to={`/stock/movimientos?${enMovimientos}`}
                    className="w-fit text-sm font-medium underline"
                  >
                    Ver el detalle en Movimientos
                  </Link>
                </ConPermiso>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
