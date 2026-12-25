import { Plus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { EstadoRecuento } from '@/components/EstadoRecuento'
import { FiltroLista, Paginas, Vacio } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useFormato } from '@/lib/preferencias'
import {
  aDireccionRecuentos,
  CODIGOS_ESTADO,
  ESTADOS_RECUENTO,
  type FiltrosRecuentos,
  leerFiltrosRecuentos,
  queSeCuenta,
  type RecuentoListado,
  useRecuentos,
} from '@/lib/recuentos'
import { useSucursalActiva } from '@/lib/sucursales'

function Fila({ recuento, conSucursal }: { recuento: RecuentoListado; conSucursal: boolean }) {
  const formato = useFormato()
  const { id, estado, sucursal, iniciadoPor, creadoEn, productos, contados } = recuento
  const fecha = formato.fecha(creadoEn, true)
  return (
    <tr className="border-t align-top">
      <td className="py-3 pr-4 wrap-anywhere">
        <Link to={`/stock/recuentos/${id}`} className="font-medium hover:underline">
          {queSeCuenta(recuento)}
        </Link>
        {conSucursal && (
          <span className="block text-xs text-muted-foreground">{sucursal.nombre}</span>
        )}
        <span className="block text-xs text-muted-foreground sm:hidden">{fecha}</span>
      </td>
      <td className="hidden py-3 pr-4 sm:table-cell">{fecha}</td>
      <td className="hidden py-3 pr-4 wrap-anywhere md:table-cell">{iniciadoPor}</td>
      <td className="py-3 pr-4 text-right tabular-nums">
        {contados} de {productos}
      </td>
      <td className="py-3">
        <EstadoRecuento estado={estado} />
      </td>
    </tr>
  )
}

// Contar lo que hay para compararlo con el sistema (HU-02-33).
export function RecuentosPage() {
  const [params, setParams] = useSearchParams()
  const filtros = leerFiltrosRecuentos(params)
  const { data: activa } = useSucursalActiva()
  const recuentos = useRecuentos(filtros)
  const lista = recuentos.data
  const sinSucursal = activa?.disponibles.length === 0
  const cambiar = (cambio: Partial<FiltrosRecuentos>) =>
    // Con otro filtro se empieza de nuevo por la primera página.
    setParams(aDireccionRecuentos({ ...filtros, pagina: 1, ...cambio }), { replace: true })

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium">Recuentos</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Contá lo que hay{activa?.sucursal ? ` en ${activa.sucursal.nombre}` : ''} y comparalo
            con lo que dice el sistema.
          </p>
        </div>
        {!sinSucursal && (
          <Button asChild>
            <Link to="/stock/recuentos/nuevo">
              <Plus aria-hidden /> Nuevo recuento
            </Link>
          </Button>
        )}
      </div>

      {recuentos.isPending && <p>Cargando…</p>}
      {recuentos.isError && (
        <AvisoError
          error={recuentos.error}
          generico="No pudimos cargar los recuentos. Probá de nuevo en unos minutos."
        />
      )}
      {lista && sinSucursal && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para hacer recuentos."
        />
      )}
      {lista && !sinSucursal && !filtros.estado && lista.total === 0 && (
        <Vacio
          titulo="Todavía no hay recuentos"
          detalle="Empezá uno para contar todo, una categoría o los productos que elijas."
        />
      )}
      {lista && !sinSucursal && (filtros.estado || lista.total > 0) && (
        <Card>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <FiltroLista
                id="estado"
                titulo="Estado"
                todas="Todos"
                elegida={filtros.estado}
                opciones={CODIGOS_ESTADO.map((id) => ({ id, texto: ESTADOS_RECUENTO[id].nombre }))}
                onElegir={(estado) => cambiar({ estado: estado as FiltrosRecuentos['estado'] })}
              />
            </div>
            {lista.total === 0 ? (
              <p role="status" className="py-8 text-center text-muted-foreground">
                No hay recuentos con ese estado.
              </p>
            ) : (
              <>
                <table
                  aria-busy={recuentos.isPlaceholderData}
                  className={`w-full text-sm transition-opacity ${recuentos.isPlaceholderData ? 'opacity-60' : ''}`}
                >
                  <thead className="text-left align-bottom text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-4 font-normal">Qué se cuenta</th>
                      <th className="hidden py-2 pr-4 font-normal sm:table-cell">Iniciado</th>
                      <th className="hidden py-2 pr-4 font-normal md:table-cell">Por</th>
                      <th className="py-2 pr-4 text-right font-normal">Contados</th>
                      <th className="py-2 font-normal">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lista.recuentos.map((recuento) => (
                      <Fila
                        key={recuento.id}
                        recuento={recuento}
                        conSucursal={!activa?.sucursal && (activa?.disponibles.length ?? 0) > 1}
                      />
                    ))}
                  </tbody>
                </table>
                <Paginas
                  lista={lista}
                  uno="recuento"
                  varios="recuentos"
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
