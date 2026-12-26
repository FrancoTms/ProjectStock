import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { ArrowLeft } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { AgregarProductos } from '@/components/AgregarProductos'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { ElegirLote } from '@/components/ElegirLote'
import { ElegirSucursal } from '@/components/ElegirSucursal'
import { Escaner } from '@/components/Escaner'
import { FilaCantidad } from '@/components/FilaCantidad'
import { Vacio } from '@/components/Listado'
import { SinGuardar } from '@/components/SinGuardar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { calcularAjuste, LARGO_OBSERVACION } from '@/lib/ajustes'
import { api } from '@/lib/api'
import { useEmpresaActual } from '@/lib/empresa'
import { type Linea, loEscaneado, sumarProducto, useEscaneo } from '@/lib/escaneo'
import { ESTILO_SELECT } from '@/lib/estilos'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad, loQueQueda } from '@/lib/productos'
import { type SucursalPropia, useSucursalParaOperar } from '@/lib/sucursales'
import { useDestinos, useProductosParaTransferir } from '@/lib/transferencias'

// El mismo que el backend (transferencias.dto.ts).
const MAXIMO = 200

type Enviada = { id: string; enNegativo: string[]; sinReserva: string[] }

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
  const hoy = useFormato().hoy()
  const destinos = useDestinos()
  const [destinoId, setDestinoId] = useState('')
  const [faltaDestino, setFaltaDestino] = useState(false)
  const [fechaEstimada, setFechaEstimada] = useState('')
  const [observacion, setObservacion] = useState('')
  const [buscar, setBuscar] = useState('')
  const encontrados = useProductosParaTransferir(origen.id, buscar)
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
      // Lo reservado para clientes no se puede enviar (HU-02-42).
      loQueQueda(linea.producto.cantidad, linea.producto.reservado),
      linea.producto.unidadMedida,
    ),
  }))
  const fechaPasada = !!fechaEstimada && fechaEstimada < hoy
  const conError = fechaPasada || filas.some((f) => f.ajuste.error)
  const enNegativo = filas.some((f) => f.ajuste.enNegativo)
  const seRechaza = enNegativo && empresa?.stockNegativo === 'NO_PERMITIR'

  const enviar = useMutation({
    mutationFn: async () =>
      (
        await api.post<Enviada>('/stock/transferencias', {
          origenId: origen.id,
          destinoId,
          fechaEstimada,
          observacion,
          productos: filas.map(({ linea, ajuste }) => ({
            productoId: linea.producto.id,
            cantidad: ajuste.cantidad,
            loteId: linea.loteId,
          })),
        })
      ).data,
    onSuccess: (enviada) => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      void queryClient.invalidateQueries({ queryKey: ['stock'] })
      onEnviada(enviada)
    },
    onError: (error) => {
      void queryClient.invalidateQueries({ queryKey: ['stock', 'lotes'] })
      if (
        !isAxiosError<{
          codigo?: string
          faltantes?: { productoId: string; disponible: string; reservado?: string }[]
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
      const hay = new Map(
        faltantes.map(({ productoId, disponible, reservado = '0' }) => [
          productoId,
          { cantidad: String(Number(disponible) + Number(reservado)), reservado },
        ]),
      )
      onLineas((antes) =>
        antes.map(({ producto, ...linea }) => ({
          ...linea,
          producto: { ...producto, ...hay.get(producto.id) },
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
  const cambiarLinea = (id: string, cambio: Partial<Linea>) => {
    cambiar()
    onLineas((antes) => antes.map((l) => (l.producto.id === id ? { ...l, ...cambio } : l)))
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
        <div className="grid justify-items-start gap-2">
          <Label htmlFor={`${id}-llegada`}>Llegada estimada (opcional)</Label>
          <Input
            id={`${id}-llegada`}
            type="date"
            className="w-44"
            disabled={enviar.isPending}
            min={hoy}
            aria-invalid={fechaPasada}
            value={fechaEstimada}
            onChange={(e) => {
              setFechaEstimada(e.target.value)
              cambiar()
            }}
          />
          <MensajeCampo
            error={fechaPasada ? 'No puede ser anterior a hoy' : undefined}
            ayuda="El destino la ve en Productos por llegar. Si pasa ese día sin recibirse, se marca como atrasada."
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
        <AgregarProductos
          buscar={buscar}
          onBuscar={setBuscar}
          resultado={encontrados}
          detalle={({ sku, cantidad, reservado, unidadMedida }) =>
            `${sku} · Hay ${formatearCantidad(String(loQueQueda(cantidad, reservado)), unidadMedida)}`
          }
          deshabilitado={enviar.isPending}
          onAgregar={(producto) => {
            cambiar()
            onLineas((antes) => sumarProducto(antes, producto))
          }}
        />
        <p role="status" className="text-sm text-muted-foreground">
          {lineaDelUltimo
            ? `Último escaneado: ${loEscaneado(ultimo ?? lineaDelUltimo.producto)}, van ${lineaDelUltimo.texto || '0'}.`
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
                    onEscribir={(texto) => cambiarLinea(linea.producto.id, { texto })}
                    onQuitar={() => {
                      cambiar()
                      onLineas((antes) => antes.filter((l) => l.producto.id !== linea.producto.id))
                      campo.current?.focus()
                    }}
                    onListo={() => campo.current?.focus()}
                  >
                    {linea.producto.controlaVencimiento && (
                      <ElegirLote
                        productoId={linea.producto.id}
                        sucursalId={origen.id}
                        unidad={linea.producto.unidadMedida}
                        sale={ajuste.cantidad}
                        elegido={linea.loteId ?? ''}
                        onElegir={(loteId) => cambiarLinea(linea.producto.id, { loteId })}
                      />
                    )}
                  </FilaCantidad>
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
                  ? 'No alcanza en los marcados en rojo: tu empresa no permite sacar más de lo disponible.'
                  : 'Sale más de lo disponible en los marcados en rojo: van a quedar en negativo o sin alcanzar para lo reservado.'}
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
        state={{
          enviada: true,
          enNegativo: enviada.enNegativo.length,
          sinReserva: enviada.sinReserva.length,
        }}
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
