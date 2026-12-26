import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { EstadoTransferencia } from '@/components/EstadoTransferencia'
import { FechaEstimada } from '@/components/FechaEstimada'
import { LotesMovidos } from '@/components/LotesMovidos'
import { RecibirConDiferencias } from '@/components/RecibirConDiferencias'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { api } from '@/lib/api'
import { usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad } from '@/lib/productos'
import { conVariante, MOTIVOS } from '@/lib/stock'
import {
  loQueFalta,
  type ProductoTransferido,
  type TransferenciaDetallada,
  useTransferencia,
} from '@/lib/transferencias'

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

function Cerrar({ transferencia }: { transferencia: TransferenciaDetallada }) {
  const { id, origen, destino, puedeRecibir, puedeCancelar } = transferencia
  const queryClient = useQueryClient()
  const [elegido, setElegido] = useState<Cierre | null>(null)
  const [llegoMenos, setLlegoMenos] = useState(false)
  const [rechazo, setRechazo] = useState<unknown>(null)
  const cerrar = useMutation({
    mutationFn: (cierre: Cierre) => api.post(`/stock/transferencias/${id}/${cierre}`),
    // También si se rechazó: otra persona la pudo haber cerrado antes.
    onSettled: async () => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
    },
  })
  const fallo = cerrar.error ?? rechazo
  const error = !!fallo && (
    <AvisoError
      error={fallo}
      generico="No pudimos guardar el cambio. Probá de nuevo en unos minutos."
    />
  )
  if (!puedeRecibir && !puedeCancelar) return error || null

  if (llegoMenos && puedeRecibir) {
    return (
      <RecibirConDiferencias
        transferencia={transferencia}
        onVolver={() => {
          setRechazo(null)
          setLlegoMenos(false)
        }}
        onRechazo={setRechazo}
      />
    )
  }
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
          {elegido === 'recepcion' && (
            <Button
              size="sm"
              variant="outline"
              disabled={cerrar.isPending}
              onClick={() => {
                cerrar.reset()
                setLlegoMenos(true)
              }}
            >
              Llegó menos
            </Button>
          )}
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

// De lo que llegó menos: cuánto faltó, por qué y qué se hizo (HU-02-32).
function Diferencia({
  producto: { cantidad, recibida, unidadMedida, motivoDiferencia, destinoDiferencia },
  origen,
}: {
  producto: ProductoTransferido
  origen: string
}) {
  if (!motivoDiferencia || recibida === null) return null
  const falta = loQueFalta(cantidad, recibida)
  return (
    <span className="mt-1 block text-xs text-amber-900">
      {falta === 1 ? 'Faltó' : 'Faltaron'} {formatearCantidad(falta, unidadMedida)}. Motivo:{' '}
      {MOTIVOS[motivoDiferencia].toLowerCase()}.{' '}
      {destinoDiferencia === 'MERMA'
        ? `Quedó como merma de ${origen}.`
        : `Volvió al stock de ${origen}.`}
    </span>
  )
}

function Detalle({ transferencia }: { transferencia: TransferenciaDetallada }) {
  const formato = useFormato()
  const { puede } = usePermisos()
  const { estado, origen, destino, enviadaPor, creadoEn, cerradaPor, cerradaEn, observacion } =
    transferencia
  const { productos, observacionRecepcion } = transferencia
  const conDiferencias = productos.some((p) => p.motivoDiferencia)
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
          <FechaEstimada transferencia={transferencia} />
          {observacion && (
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Observación</dt>
              <dd className="wrap-anywhere">{observacion}</dd>
            </div>
          )}
          {observacionRecepcion && (
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Observación al recibirla</dt>
              <dd className="wrap-anywhere">{observacionRecepcion}</dd>
            </div>
          )}
        </dl>
        <table className="w-full text-sm">
          <thead className="text-left align-bottom text-muted-foreground">
            <tr>
              <th className="py-2 pr-4 font-normal">
                {productos.length === 1 ? '1 producto' : `${productos.length} productos`}
              </th>
              <th className="py-2 text-right font-normal">
                {conDiferencias ? 'Enviada' : 'Cantidad'}
              </th>
              {conDiferencias && <th className="py-2 pl-4 text-right font-normal">Recibida</th>}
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
                  <LotesMovidos movido={producto} unidad={producto.unidadMedida} />
                  <Diferencia producto={producto} origen={origen.nombre} />
                </td>
                <td className="py-3 text-right tabular-nums">
                  {formatearCantidad(producto.cantidad, producto.unidadMedida)}
                </td>
                {conDiferencias && (
                  <td
                    className={`py-3 pl-4 text-right tabular-nums ${producto.motivoDiferencia ? 'font-medium' : ''}`}
                  >
                    {formatearCantidad(producto.recibida ?? 0, producto.unidadMedida)}
                  </td>
                )}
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
// cancelarla (HU-02-31). Al recibirla se puede indicar que llegó menos (HU-02-32).
export function TransferenciaPage() {
  const { id = '' } = useParams()
  // Lo que deja la pantalla de envío.
  const recien = useLocation().state as {
    enviada?: boolean
    enNegativo?: number
    sinReserva?: number
  } | null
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
          {data && (
            <EstadoTransferencia
              estado={data.estado}
              conDiferencias={data.productos.some((p) => p.motivoDiferencia)}
            />
          )}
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
          {!!recien.sinReserva && (
            <p className="text-amber-900">
              {recien.sinReserva === 1
                ? 'De un producto ya no alcanza para lo que estaba reservado: revisá sus reservas.'
                : `De ${recien.sinReserva} productos ya no alcanza para lo que estaba reservado: revisá sus reservas.`}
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
