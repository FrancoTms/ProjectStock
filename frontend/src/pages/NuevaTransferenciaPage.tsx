import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { ArrowLeft, Plus } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { ElegirSucursal } from '@/components/ElegirSucursal'
import { Escaner } from '@/components/Escaner'
import { FilaCantidad } from '@/components/FilaCantidad'
import { Buscador, Vacio } from '@/components/Listado'
import { SinGuardar } from '@/components/SinGuardar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { calcularAjuste, LARGO_OBSERVACION } from '@/lib/ajustes'
import { api } from '@/lib/api'
import { useEmpresaActual } from '@/lib/empresa'
import { type Linea, type ProductoEscaneado, sumarUno, useEscaneo } from '@/lib/escaneo'
import { ESTILO_SELECT } from '@/lib/estilos'
import { formatearCantidad } from '@/lib/productos'
import { conVariante } from '@/lib/stock'
import { type SucursalPropia, useSucursalParaOperar } from '@/lib/sucursales'
import { useDestinos, useProductosParaTransferir } from '@/lib/transferencias'

// El mismo que el backend (transferencias.dto.ts).
const MAXIMO = 200

type Enviada = { id: string; enNegativo: string[] }

// Para agregar sin lector: los primeros que coinciden con lo que se escribe.
function BuscarProductos({
  sucursalId,
  deshabilitado,
  onAgregar,
}: {
  sucursalId: string
  deshabilitado: boolean
  onAgregar: (producto: ProductoEscaneado) => void
}) {
  const [buscar, setBuscar] = useState('')
  const { data, error, isError } = useProductosParaTransferir(sucursalId, buscar)
  return (
    <div className="grid gap-2">
      <Buscador buscar={buscar} onBuscar={setBuscar} />
      {isError && (
        <AvisoError
          error={error}
          generico="No pudimos buscar los productos. Probá de nuevo en unos minutos."
        />
      )}
      {buscar && data?.length === 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          Ningún producto activo coincide.
        </p>
      )}
      {buscar && !!data?.length && (
        <ul className="grid rounded-lg border text-sm">
          {data.map((producto) => (
            <li
              key={producto.id}
              className="flex items-center gap-3 border-t px-3 py-2 first:border-t-0"
            >
              <span className="min-w-0 flex-1 wrap-anywhere">
                {conVariante(producto)}
                <span className="block text-xs text-muted-foreground">
                  {producto.sku} · Hay {formatearCantidad(producto.cantidad, producto.unidadMedida)}
                </span>
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={deshabilitado}
                aria-label={`Agregar ${conVariante(producto)}`}
                onClick={() => onAgregar(producto)}
              >
                <Plus aria-hidden /> Agregar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Envio({
  origen,
  lineas,
  onLineas,
  onEnviada,
}: {
  origen: SucursalPropia
  // Se mantienen al cambiar de sucursal.
  lineas: Linea[]
  onLineas: (cambiar: (antes: Linea[]) => Linea[]) => void
  onEnviada: (enviada: Enviada) => void
}) {
  const id = useId()
  const campo = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()
  const { data: empresa } = useEmpresaActual()
  const destinos = useDestinos()
  const [destinoId, setDestinoId] = useState('')
  const [faltaDestino, setFaltaDestino] = useState(false)
  const [observacion, setObservacion] = useState('')
  const { escanear, buscando, ultimo, rechazados, descartar } = useEscaneo(
    origen.id,
    onLineas,
    '/stock/transferencias/por-codigo',
  )

  const opciones = destinos.data?.filter((d) => d.id !== origen.id)
  const filas = lineas.map((linea) => ({
    linea,
    ajuste: calcularAjuste(
      'RESTAR',
      linea.texto,
      Number(linea.producto.cantidad),
      linea.producto.unidadMedida,
    ),
  }))
  const conError = filas.some((f) => f.ajuste.error)
  const enNegativo = filas.some((f) => f.ajuste.enNegativo)
  const seRechaza = enNegativo && empresa?.stockNegativo === 'NO_PERMITIR'

  const enviar = useMutation({
    mutationFn: async () =>
      (
        await api.post<Enviada>('/stock/transferencias', {
          origenId: origen.id,
          destinoId,
          observacion,
          productos: filas.map(({ linea, ajuste }) => ({
            productoId: linea.producto.id,
            cantidad: ajuste.cantidad,
          })),
        })
      ).data,
    onSuccess: (enviada) => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      void queryClient.invalidateQueries({ queryKey: ['stock'] })
      onEnviada(enviada)
    },
    onError: (error) => {
      if (
        !isAxiosError<{
          codigo?: string
          faltantes?: { productoId: string; disponible: string }[]
        }>(error)
      ) {
        return
      }
      const { codigo, faltantes = [] } = error.response?.data ?? {}
      if (codigo !== 'STOCK_INSUFICIENTE') {
        // La sucursal elegida pudo haberse desactivado mientras tanto.
        void queryClient.invalidateQueries({ queryKey: ['sucursales', 'destinos'] })
        return
      }
      // Salió algo mientras tanto o cambiaron la regla: se muestra lo que hay ahora.
      void queryClient.invalidateQueries({ queryKey: ['empresa'] })
      const disponible = new Map(faltantes.map((f) => [f.productoId, f.disponible]))
      onLineas((antes) =>
        antes.map(({ producto, texto }) => ({
          producto: { ...producto, cantidad: disponible.get(producto.id) ?? producto.cantidad },
          texto,
        })),
      )
    },
  })
  const cambiar = () => enviar.reset()

  if (destinos.isPending) return <p>Cargando…</p>
  if (destinos.isError) {
    return (
      <AvisoError
        error={destinos.error}
        generico="No pudimos cargar las sucursales. Probá de nuevo en unos minutos."
      />
    )
  }
  if (!opciones?.length) {
    return (
      <Vacio
        titulo="No hay otra sucursal a donde enviar"
        detalle="Para transferir mercadería hacen falta dos sucursales activas."
      />
    )
  }
  const lineaDelUltimo = lineas.find((l) => l.producto.id === ultimo?.id)

  return (
    <Card>
      <CardContent className="grid gap-5">
        <div className="grid justify-items-start gap-2">
          <Label htmlFor={`${id}-destino`}>Sucursal de destino</Label>
          <select
            id={`${id}-destino`}
            className={ESTILO_SELECT}
            disabled={enviar.isPending}
            aria-invalid={faltaDestino && !destinoId}
            value={destinoId}
            onChange={(e) => {
              setDestinoId(e.target.value)
              cambiar()
            }}
          >
            <option value="">Elegí una sucursal</option>
            {opciones.map((d) => (
              <option key={d.id} value={d.id}>
                {d.nombre}
              </option>
            ))}
          </select>
          <MensajeCampo
            error={faltaDestino && !destinoId ? 'Elegí a qué sucursal va' : undefined}
          />
        </div>
        <Escaner
          campo={campo}
          guardando={enviar.isPending}
          rechazados={rechazados}
          onEscanear={(codigo) => {
            cambiar()
            void escanear(codigo)
          }}
          onDescartar={descartar}
        />
        <BuscarProductos
          sucursalId={origen.id}
          deshabilitado={enviar.isPending}
          onAgregar={(producto) => {
            cambiar()
            onLineas((antes) => sumarUno(antes, producto))
          }}
        />
        <p role="status" className="text-sm text-muted-foreground">
          {lineaDelUltimo
            ? `Último escaneado: ${conVariante(lineaDelUltimo.producto)}, van ${lineaDelUltimo.texto || '0'}.`
            : 'Cada vez que agregás un producto suma 1. También podés escribir la cantidad.'}
        </p>
        {lineas.length > 0 && (
          <>
            <table className="w-full text-sm">
              <thead className="text-left align-bottom text-muted-foreground">
                <tr>
                  <th className="py-2 pl-2 font-normal">Producto</th>
                  <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">Hay</th>
                  <th className="py-2 pr-4 font-normal">Cantidad a enviar</th>
                  <th className="py-2 pr-2 text-right font-normal">Va a quedar</th>
                  <th>
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filas.map(({ linea, ajuste }) => (
                  <FilaCantidad
                    key={linea.producto.id}
                    linea={linea}
                    ajuste={ajuste}
                    error={ajuste.error}
                    reciente={linea.producto.id === ultimo?.id}
                    onEscribir={(texto) => {
                      cambiar()
                      onLineas((antes) =>
                        antes.map((l) =>
                          l.producto.id === linea.producto.id ? { ...l, texto } : l,
                        ),
                      )
                    }}
                    onQuitar={() => {
                      cambiar()
                      onLineas((antes) => antes.filter((l) => l.producto.id !== linea.producto.id))
                      campo.current?.focus()
                    }}
                    onListo={() => campo.current?.focus()}
                  />
                ))}
              </tbody>
            </table>
            <div className="grid gap-1">
              <Label htmlFor={`${id}-observacion`}>Observación (opcional)</Label>
              <Input
                id={`${id}-observacion`}
                autoComplete="off"
                disabled={enviar.isPending}
                maxLength={LARGO_OBSERVACION}
                value={observacion}
                onChange={(e) => {
                  setObservacion(e.target.value)
                  cambiar()
                }}
              />
            </div>
            {enNegativo && (
              <p className={`text-sm ${seRechaza ? 'text-destructive' : 'text-amber-900'}`}>
                {seRechaza
                  ? 'No alcanza en los marcados en rojo: tu empresa no permite que el stock quede en negativo.'
                  : 'Sale más de lo que hay en los marcados en rojo: van a quedar en negativo.'}
              </p>
            )}
            {lineas.length > MAXIMO && (
              <p role="alert" className="text-sm text-destructive">
                Podés transferir hasta {MAXIMO} productos a la vez: quitá algunos y envialos en
                otra.
              </p>
            )}
            {enviar.isError && (
              <AvisoError
                error={enviar.error}
                generico="No pudimos enviar la transferencia. Probá de nuevo en unos minutos."
              />
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={
                  enviar.isPending || buscando || conError || seRechaza || lineas.length > MAXIMO
                }
                onClick={() => {
                  setFaltaDestino(!destinoId)
                  if (destinoId) enviar.mutate()
                }}
              >
                {enviar.isPending
                  ? 'Enviando…'
                  : `Enviar ${lineas.length === 1 ? '1 producto' : `${lineas.length} productos`}`}
              </Button>
              <Button
                variant="ghost"
                disabled={enviar.isPending}
                onClick={() => {
                  cambiar()
                  onLineas(() => [])
                  campo.current?.focus()
                }}
              >
                Vaciar lista
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

// Enviar mercadería a otra sucursal (HU-02-31).
export function NuevaTransferenciaPage() {
  const { sucursal, ...eleccion } = useSucursalParaOperar()
  // Las de cada sucursal van aparte: al pasar de una a otra no se mezclan.
  const [lineas, setLineas] = useState<Record<string, Linea[]>>({})
  const [enviada, setEnviada] = useState<Enviada | null>(null)

  if (enviada) {
    return (
      <Navigate
        replace
        to={`/stock/transferencias/${enviada.id}`}
        state={{ enviada: true, enNegativo: enviada.enNegativo.length }}
      />
    )
  }
  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6">
      {Object.values(lineas).some((l) => l.length > 0) && <SinGuardar que="productos" />}
      <div>
        <Link
          to="/stock/transferencias"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Transferencias
        </Link>
        <h1 className="text-xl font-medium">Nueva transferencia</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {sucursal ? `Sale de ${sucursal.nombre}. ` : ''}Al enviarla se descuenta del stock, y se
          suma en el destino cuando confirman que llegó.
        </p>
      </div>
      <ElegirSucursal {...eleccion} titulo="Sucursal de origen" para="transferir" />
      {sucursal && (
        <Envio
          key={sucursal.id}
          origen={sucursal}
          lineas={lineas[sucursal.id] ?? []}
          onLineas={(cambiar) =>
            setLineas((antes) => ({
              ...antes,
              [sucursal.id]: cambiar(antes[sucursal.id] ?? []),
            }))
          }
          onEnviada={setEnviada}
        />
      )}
    </div>
  )
}
