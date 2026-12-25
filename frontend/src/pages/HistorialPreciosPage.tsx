import { isAxiosError } from 'axios'
import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { Paginas, RangoFechas, Vacio } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  aDireccionPrecios,
  type CambioDePrecio,
  type FiltrosPrecios,
  leerFiltrosPrecios,
  ORIGENES_PRECIO,
  useHistorialPrecios,
} from '@/lib/historial-precios'
import { porcentaje, variacion } from '@/lib/precios'
import { useFormato } from '@/lib/preferencias'

const aNumero = (valor: string | null) => (valor === null ? null : Number(valor))

const conSigno = (valor: number) => `${valor > 0 ? '+' : ''}${porcentaje(valor)}`

// Lo nuevo y, debajo, lo que había. Si no cambió, atenuado.
function Valor({
  antes,
  despues,
  mostrar,
  detalle,
}: {
  antes: string | null
  despues: string | null
  mostrar: (valor: string | null) => string
  // Cuánto cambió.
  detalle?: ReactNode
}) {
  if (aNumero(antes) === aNumero(despues)) {
    return <span className="text-muted-foreground">{mostrar(despues)}</span>
  }
  return (
    <>
      <span className="font-medium">{mostrar(despues)}</span>
      {detalle && <span className="block text-xs">{detalle}</span>}
      <span className="block text-xs text-muted-foreground">Antes: {mostrar(antes)}</span>
    </>
  )
}

function Importe({ antes, despues }: { antes: string | null; despues: string | null }) {
  const formato = useFormato()
  const cambio = despues === null ? null : variacion(aNumero(antes), Number(despues))
  return (
    <Valor
      antes={antes}
      despues={despues}
      mostrar={(valor) => (valor === null ? 'Sin cargar' : formato.importe(valor))}
      detalle={cambio !== null && conSigno(cambio)}
    />
  )
}

function Fila({ cambio, conVariantes }: { cambio: CambioDePrecio; conVariantes: boolean }) {
  const formato = useFormato()
  const { autor, creadoEn, margenAnterior, margenNuevo, origen, variante } = cambio
  return (
    <tr className="border-t align-top">
      <td className="py-3 pr-4 wrap-anywhere">
        {formato.fecha(creadoEn, true)}
        {conVariantes && <span className="block text-xs">{variante ?? 'Precio general'}</span>}
        <span className="block text-xs text-muted-foreground">
          {autor}
          <span className="md:hidden"> · {ORIGENES_PRECIO[origen]}</span>
        </span>
      </td>
      <td className="hidden py-3 pr-4 md:table-cell">{ORIGENES_PRECIO[origen]}</td>
      <td className="py-3 pr-4 text-right tabular-nums">
        <Importe antes={cambio.costoAnterior} despues={cambio.costoNuevo} />
      </td>
      <td className="py-3 text-right tabular-nums sm:pr-4">
        <Importe antes={cambio.precioAnterior} despues={cambio.precioNuevo} />
        {margenNuevo !== null && (
          <span className="block text-xs text-muted-foreground sm:hidden">
            Margen: {porcentaje(margenNuevo)}
          </span>
        )}
      </td>
      <td className="hidden py-3 text-right tabular-nums sm:table-cell">
        <Valor
          antes={margenAnterior}
          despues={margenNuevo}
          mostrar={(valor) => (valor === null ? '—' : porcentaje(valor))}
        />
      </td>
    </tr>
  )
}

// Cómo cambiaron el costo y el precio de un producto (HU-02-13). Solo se consulta.
export function HistorialPreciosPage() {
  const { id = '' } = useParams()
  // Para volver al listado como estaba, después de volver al producto.
  const { state } = useLocation()
  const [params, setParams] = useSearchParams()
  const filtros = leerFiltrosPrecios(params)
  const { data, error, isPlaceholderData } = useHistorialPrecios(id, filtros)
  const hayFiltros = !!(filtros.desde || filtros.hasta)
  const cambiar = (cambio: Partial<FiltrosPrecios>) =>
    // Con otras fechas se empieza de nuevo por la primera página.
    setParams(aDireccionPrecios({ ...filtros, pagina: 1, ...cambio }), { replace: true, state })

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <Link
        to={`/productos/${id}`}
        state={state}
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Volver al producto
      </Link>
      <div>
        <h1 className="text-xl font-medium wrap-anywhere">
          Historial de precios{data && ` de ${data.producto.nombre}`}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Cambios del costo y del precio de venta, primero los últimos. Los importes incluyen IVA.
          {data?.producto.conVariantes &&
            ' El precio general vale para las variantes que no tienen uno propio.'}
        </p>
      </div>

      {!data && !error && <p>Cargando…</p>}
      {!data &&
        error &&
        (isAxiosError(error) && error.response?.status === 404 ? (
          <p role="alert" className="text-destructive">
            No encontramos ese producto.
          </p>
        ) : (
          <AvisoError
            error={error}
            generico="No pudimos cargar el historial. Probá de nuevo en unos minutos."
          />
        ))}
      {data && !hayFiltros && data.total === 0 && (
        <Vacio
          titulo="Todavía no hay cambios"
          detalle="Cuando cambie el costo o el precio de este producto, va a quedar registrado acá."
        />
      )}
      {data && (hayFiltros || data.total > 0) && (
        <Card>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <RangoFechas desde={filtros.desde} hasta={filtros.hasta} onCambiar={cambiar} />
              {hayFiltros && (
                <Button variant="outline" onClick={() => cambiar({ desde: '', hasta: '' })}>
                  Quitar filtros
                </Button>
              )}
            </div>
            {data.total === 0 ? (
              <p role="status" className="py-8 text-center text-muted-foreground">
                No hubo cambios en estas fechas.
              </p>
            ) : (
              <>
                <table
                  aria-busy={isPlaceholderData}
                  className={`w-full text-sm transition-opacity ${isPlaceholderData ? 'opacity-60' : ''}`}
                >
                  <thead className="text-left align-bottom text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-4 font-normal">Fecha</th>
                      <th className="hidden py-2 pr-4 font-normal md:table-cell">Origen</th>
                      <th className="py-2 pr-4 text-right font-normal">Costo</th>
                      <th className="py-2 text-right font-normal sm:pr-4">Precio de venta</th>
                      <th className="hidden py-2 text-right font-normal sm:table-cell">Margen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.cambios.map((cambio) => (
                      <Fila
                        key={cambio.id}
                        cambio={cambio}
                        conVariantes={data.producto.conVariantes}
                      />
                    ))}
                  </tbody>
                </table>
                <Paginas
                  lista={data}
                  uno="cambio"
                  varios="cambios"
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
