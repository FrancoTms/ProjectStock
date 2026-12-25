import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { EstadoTransferencia } from '@/components/EstadoTransferencia'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { api } from '@/lib/api'
import { usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad } from '@/lib/productos'
import { conVariante } from '@/lib/stock'
import { type TransferenciaDetallada, useTransferencia } from '@/lib/transferencias'

// Las dos formas de cerrarla. Ninguna se puede deshacer: primero se confirma.
const CIERRES = {
  recepcion: { boton: 'Confirmar recepción', confirmar: 'Sí, llegó todo', guardando: 'Guardando…' },
  cancelacion: {
    boton: 'Cancelar transferencia',
    confirmar: 'Sí, cancelarla',
    guardando: 'Cancelando…',
  },
} as const

type Cierre = keyof typeof CIERRES

function Cerrar({
  transferencia: { id, origen, destino, puedeRecibir, puedeCancelar },
}: {
  transferencia: TransferenciaDetallada
}) {
  const queryClient = useQueryClient()
  const [elegido, setElegido] = useState<Cierre | null>(null)
  const cerrar = useMutation({
    mutationFn: (cierre: Cierre) => api.post(`/stock/transferencias/${id}/${cierre}`),
    // También si se rechazó: otra persona la pudo haber cerrado antes.
    onSettled: async () => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
    },
  })
  const error = cerrar.isError && (
    <AvisoError
      error={cerrar.error}
      generico="No pudimos guardar el cambio. Probá de nuevo en unos minutos."
    />
  )
  if (!puedeRecibir && !puedeCancelar) return error || null

  if (elegido) {
    const { confirmar, guardando } = CIERRES[elegido]
    return (
      <div
        role="group"
        aria-label={CIERRES[elegido].boton}
        className="grid gap-3 rounded-lg bg-muted p-3 text-sm"
      >
        <div className="grid gap-1">
          <p className="font-medium">
            {elegido === 'recepcion'
              ? '¿Llegó todo lo que se envió?'
              : '¿Cancelar la transferencia?'}
          </p>
          <p>
            {elegido === 'recepcion'
              ? `Se suma al stock de ${destino.nombre}. Contalo antes de confirmar: no se puede deshacer.`
              : `El stock vuelve a ${origen.nombre}. No se puede deshacer.`}
          </p>
        </div>
        {error}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={elegido === 'cancelacion' ? 'destructive' : 'default'}
            disabled={cerrar.isPending}
            onClick={() => cerrar.mutate(elegido)}
          >
            {cerrar.isPending ? guardando : confirmar}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={cerrar.isPending}
            onClick={() => {
              cerrar.reset()
              setElegido(null)
            }}
          >
            Volver
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap gap-2">
      {puedeRecibir && (
        <Button onClick={() => setElegido('recepcion')}>{CIERRES.recepcion.boton}</Button>
      )}
      {puedeCancelar && (
        <Button variant="outline" onClick={() => setElegido('cancelacion')}>
          {CIERRES.cancelacion.boton}
        </Button>
      )}
    </div>
  )
}

function Detalle({ transferencia }: { transferencia: TransferenciaDetallada }) {
  const formato = useFormato()
  const { puede } = usePermisos()
  const { estado, origen, destino, enviadaPor, creadoEn, cerradaPor, cerradaEn, observacion } =
    transferencia
  const { productos } = transferencia
  return (
    <Card>
      <CardContent className="grid gap-5">
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Enviada desde {origen.nombre}</dt>
            <dd className="wrap-anywhere">
              {formato.fecha(creadoEn, true)} · {enviadaPor}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">
              {estado === 'CANCELADA' ? 'Cancelada' : `Recibida en ${destino.nombre}`}
            </dt>
            <dd className="wrap-anywhere">
              {cerradaEn ? `${formato.fecha(cerradaEn, true)} · ${cerradaPor}` : 'Todavía no'}
            </dd>
          </div>
          {observacion && (
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Observación</dt>
              <dd className="wrap-anywhere">{observacion}</dd>
            </div>
          )}
        </dl>
        <table className="w-full text-sm">
          <thead className="text-left align-bottom text-muted-foreground">
            <tr>
              <th className="py-2 pr-4 font-normal">
                {productos.length === 1 ? '1 producto' : `${productos.length} productos`}
              </th>
              <th className="py-2 text-right font-normal">Cantidad</th>
            </tr>
          </thead>
          <tbody>
            {productos.map((producto) => (
              // Dos variantes abren el mismo producto: el SKU sí es único.
              <tr key={producto.sku} className="border-t align-top">
                <td className="py-3 pr-4 wrap-anywhere">
                  {puede('productos.ver') ? (
                    <Link to={`/productos/${producto.id}`} className="font-medium hover:underline">
                      {conVariante(producto)}
                    </Link>
                  ) : (
                    <span className="font-medium">{conVariante(producto)}</span>
                  )}
                  <span className="block text-xs text-muted-foreground">{producto.sku}</span>
                </td>
                <td className="py-3 text-right tabular-nums">
                  {formatearCantidad(producto.cantidad, producto.unidadMedida)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Cerrar transferencia={transferencia} />
      </CardContent>
    </Card>
  )
}

// Una transferencia: qué se envió y, según dónde trabaja quien la mira, recibirla o
// cancelarla (HU-02-31).
export function TransferenciaPage() {
  const { id = '' } = useParams()
  // Lo que deja la pantalla de envío.
  const recien = useLocation().state as { enviada?: boolean; enNegativo?: number } | null
  const { puede, data: permisos } = usePermisos()
  const { data, error, isPending, isError } = useTransferencia(id)
  const veLista = puede('stock.transferir') && permisos?.plan?.funciones.includes('TRANSFERENCIAS')

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6">
      <div>
        <Link
          to={veLista ? '/stock/transferencias' : '/stock/movimientos'}
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> {veLista ? 'Transferencias' : 'Movimientos'}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-medium wrap-anywhere">
            {data
              ? `Transferencia de ${data.origen.nombre} a ${data.destino.nombre}`
              : 'Transferencia'}
          </h1>
          {data && <EstadoTransferencia estado={data.estado} />}
        </div>
      </div>
      {recien?.enviada && data?.estado === 'EN_TRANSITO' && (
        <div role="status" className="grid gap-1 rounded-lg bg-muted p-3 text-sm">
          <p>
            Enviada: ya salió del stock de {data.origen.nombre}. Falta que {data.destino.nombre}{' '}
            confirme la recepción.
          </p>
          {!!recien.enNegativo && (
            <p className="text-amber-900">
              {recien.enNegativo === 1
                ? 'Un producto quedó en negativo: revisalo cuando puedas.'
                : `${recien.enNegativo} productos quedaron en negativo: revisalos cuando puedas.`}
            </p>
          )}
        </div>
      )}
      {isPending && <p>Cargando…</p>}
      {isError && (
        <AvisoError
          error={error}
          generico="No pudimos cargar la transferencia. Probá de nuevo en unos minutos."
        />
      )}
      {data && <Detalle transferencia={data} />}
    </div>
  )
}
