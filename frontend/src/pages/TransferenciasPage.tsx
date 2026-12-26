import { Plus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { EstadoTransferencia } from '@/components/EstadoTransferencia'
import { FiltroLista, Paginas, Vacio } from '@/components/Listado'
import { LlegadaEstimada } from '@/components/PorLlegar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useFormato } from '@/lib/preferencias'
import { useSucursalActiva } from '@/lib/sucursales'
import {
  aDireccionTransferencias,
  CODIGOS_ESTADO,
  ESTADOS_TRANSFERENCIA,
  type FiltrosTransferencias,
  leerFiltrosTransferencias,
  type TransferenciaListada,
  useTransferencias,
} from '@/lib/transferencias'

function Fila({
  transferencia: {
    id,
    origen,
    destino,
    enviadaPor,
    creadoEn,
    fechaEstimada,
    atrasada,
    estado,
    productos,
    conDiferencias,
  },
}: {
  transferencia: TransferenciaListada
}) {
  const formato = useFormato()
  const fecha = formato.fecha(creadoEn, true)
  return (
    <tr className="border-t align-top">
      <td className="py-3 pr-4 wrap-anywhere">
        <Link to={`/stock/transferencias/${id}`} className="font-medium hover:underline">
          {origen.nombre} <span aria-hidden>→</span>
          <span className="sr-only">a</span> {destino.nombre}
        </Link>
        <span className="block text-xs text-muted-foreground sm:hidden">{fecha}</span>
      </td>
      <td className="hidden py-3 pr-4 sm:table-cell">{fecha}</td>
      <td className="hidden py-3 pr-4 wrap-anywhere md:table-cell">{enviadaPor}</td>
      <td className="py-3 pr-4 text-right tabular-nums">{productos}</td>
      <td className="py-3">
        <EstadoTransferencia estado={estado} conDiferencias={conDiferencias} />
        {estado === 'EN_TRANSITO' && fechaEstimada && (
          <span className="mt-1 block text-xs">
            Llega: <LlegadaEstimada fechaEstimada={fechaEstimada} atrasada={atrasada} />
          </span>
        )}
      </td>
    </tr>
  )
}

// Mercadería que va de una sucursal a otra (HU-02-31).
export function TransferenciasPage() {
  const [params, setParams] = useSearchParams()
  const filtros = leerFiltrosTransferencias(params)
  const { data: activa } = useSucursalActiva()
  const transferencias = useTransferencias(filtros)
  const lista = transferencias.data
  const sinSucursal = activa?.disponibles.length === 0
  const cambiar = (cambio: Partial<FiltrosTransferencias>) =>
    // Con otro filtro se empieza de nuevo por la primera página.
    setParams(aDireccionTransferencias({ ...filtros, pagina: 1, ...cambio }), { replace: true })

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium">Transferencias</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {activa?.sucursal
              ? `Lo que envía y recibe ${activa.sucursal.nombre}`
              : 'Lo que envían y reciben tus sucursales'}
            , primero lo último.
          </p>
        </div>
        {!sinSucursal && (
          <Button asChild>
            <Link to="/stock/transferencias/nueva">
              <Plus aria-hidden /> Nueva transferencia
            </Link>
          </Button>
        )}
      </div>

      {transferencias.isPending && <p>Cargando…</p>}
      {transferencias.isError && (
        <AvisoError
          error={transferencias.error}
          generico="No pudimos cargar las transferencias. Probá de nuevo en unos minutos."
        />
      )}
      {lista && sinSucursal && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para ver sus transferencias."
        />
      )}
      {lista && !sinSucursal && !filtros.estado && lista.total === 0 && (
        <Vacio
          titulo="Todavía no hay transferencias"
          detalle="Cuando envíes mercadería a otra sucursal o te envíen, la vas a ver acá."
        />
      )}
      {lista && !sinSucursal && (filtros.estado || lista.total > 0) && (
        <Card>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <FiltroLista
                id="estado"
                titulo="Estado"
                elegida={filtros.estado}
                opciones={CODIGOS_ESTADO.map((id) => ({
                  id,
                  texto: ESTADOS_TRANSFERENCIA[id].nombre,
                }))}
                onElegir={(estado) =>
                  cambiar({ estado: estado as FiltrosTransferencias['estado'] })
                }
              />
            </div>
            {lista.total === 0 ? (
              <p role="status" className="py-8 text-center text-muted-foreground">
                No hay transferencias con ese estado.
              </p>
            ) : (
              <>
                <table
                  aria-busy={transferencias.isPlaceholderData}
                  className={`w-full text-sm transition-opacity ${transferencias.isPlaceholderData ? 'opacity-60' : ''}`}
                >
                  <thead className="text-left align-bottom text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-4 font-normal">Desde y hacia</th>
                      <th className="hidden py-2 pr-4 font-normal sm:table-cell">Enviada</th>
                      <th className="hidden py-2 pr-4 font-normal md:table-cell">Por</th>
                      <th className="py-2 pr-4 text-right font-normal">Productos</th>
                      <th className="py-2 font-normal">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lista.transferencias.map((transferencia) => (
                      <Fila key={transferencia.id} transferencia={transferencia} />
                    ))}
                  </tbody>
                </table>
                <Paginas
                  lista={lista}
                  uno="transferencia"
                  varios="transferencias"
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
