import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { ArrowLeft } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AgregarProductos } from '@/components/AgregarProductos'
import { AvisoError } from '@/components/AvisosFormulario'
import { ElegirLote } from '@/components/ElegirLote'
import { ElegirSucursal } from '@/components/ElegirSucursal'
import { Escaner } from '@/components/Escaner'
import { FilaCantidad } from '@/components/FilaCantidad'
import { MotivoAjuste } from '@/components/MotivoAjuste'
import { SinGuardar } from '@/components/SinGuardar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { calcularAjuste } from '@/lib/ajustes'
import { api } from '@/lib/api'
import { type Linea, loEscaneado, sumarProducto, useEscaneo } from '@/lib/escaneo'
import { useProductosParaMerma } from '@/lib/mermas'
import { usePermisos } from '@/lib/permisos'
import { formatearCantidad } from '@/lib/productos'
import { type MermaAMano, MERMAS_A_MANO } from '@/lib/stock'
import { type SucursalPropia, useSucursalParaOperar } from '@/lib/sucursales'

// El mismo que el backend (mermas.dto.ts).
const MAXIMO = 200

function Registro({
  sucursal,
  lineas,
  onLineas,
}: {
  sucursal: SucursalPropia
  // Se mantienen al cambiar de sucursal.
  lineas: Linea[]
  onLineas: (cambiar: (antes: Linea[]) => Linea[]) => void
}) {
  const id = useId()
  const campo = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()
  const [tipo, setTipo] = useState<MermaAMano | ''>('')
  const [faltaTipo, setFaltaTipo] = useState(false)
  const [observacion, setObservacion] = useState('')
  const [buscar, setBuscar] = useState('')
  const [guardados, setGuardados] = useState(0)
  const encontrados = useProductosParaMerma(sucursal.id, buscar)
  const { escanear, buscando, ultimo, rechazados, descartar } = useEscaneo(sucursal.id, onLineas)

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
  // No se puede perder lo que no hay, aunque la empresa permita el stock negativo.
  const noAlcanza = filas.some((f) => f.ajuste.enNegativo)

  const registrar = useMutation({
    mutationFn: () =>
      api.post('/stock/mermas', {
        sucursalId: sucursal.id,
        tipo,
        observacion,
        productos: filas.map(({ linea, ajuste }) => ({
          productoId: linea.producto.id,
          cantidad: ajuste.cantidad,
          loteId: linea.loteId,
        })),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      void queryClient.invalidateQueries({ queryKey: ['stock'] })
      setGuardados(lineas.length)
      onLineas(() => [])
      setTipo('')
      setObservacion('')
      setBuscar('')
    },
    onError: (error) => {
      void queryClient.invalidateQueries({ queryKey: ['stock', 'lotes'] })
      if (!isAxiosError<{ faltantes?: { productoId: string; disponible: string }[] }>(error)) return
      // Salió algo mientras tanto: se muestra lo que hay ahora.
      const faltantes = error.response?.data?.faltantes ?? []
      const disponible = new Map(faltantes.map((f) => [f.productoId, f.disponible]))
      onLineas((antes) =>
        antes.map(({ producto, ...linea }) => ({
          ...linea,
          producto: { ...producto, cantidad: disponible.get(producto.id) ?? producto.cantidad },
        })),
      )
    },
  })
  const cambiar = () => {
    setGuardados(0)
    registrar.reset()
  }
  const cambiarLinea = (id: string, cambio: Partial<Linea>) => {
    cambiar()
    onLineas((antes) => antes.map((l) => (l.producto.id === id ? { ...l, ...cambio } : l)))
  }
  const lineaDelUltimo = lineas.find((l) => l.producto.id === ultimo?.id)

  return (
    <Card>
      <CardContent className="grid gap-5">
        <Escaner
          campo={campo}
          guardando={registrar.isPending}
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
          detalle={({ sku, cantidad, unidadMedida }) =>
            `${sku} · Hay ${formatearCantidad(cantidad, unidadMedida)}`
          }
          deshabilitado={registrar.isPending}
          onAgregar={(producto) => {
            cambiar()
            onLineas((antes) => sumarProducto(antes, producto))
          }}
        />
        <p role="status" className="text-sm text-muted-foreground">
          {guardados
            ? `Registramos la merma de ${guardados === 1 ? '1 producto' : `${guardados} productos`} y la descontamos del stock.`
            : lineaDelUltimo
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
                  <th className="py-2 pr-4 font-normal">Cantidad a descontar</th>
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
                        sucursalId={sucursal.id}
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
            <div className="flex flex-wrap gap-3">
              <MotivoAjuste
                id={id}
                titulo="Tipo de merma"
                vacio="Elegí el tipo"
                opciones={MERMAS_A_MANO}
                motivo={tipo}
                observacion={observacion}
                error={faltaTipo && !tipo ? 'Elegí el tipo de merma' : undefined}
                onMotivo={(nuevo) => {
                  setTipo(nuevo)
                  cambiar()
                }}
                onObservacion={(nueva) => {
                  setObservacion(nueva)
                  cambiar()
                }}
              />
            </div>
            {noAlcanza && (
              <p className="text-sm text-destructive">
                No alcanza en los marcados en rojo: no se puede registrar más de lo que hay.
              </p>
            )}
            {lineas.length > MAXIMO && (
              <p role="alert" className="text-sm text-destructive">
                Podés registrar hasta {MAXIMO} productos a la vez: quitá algunos y registralos
                después.
              </p>
            )}
            {registrar.isError && (
              <AvisoError
                error={registrar.error}
                generico="No pudimos registrar la merma. Probá de nuevo en unos minutos."
              />
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={
                  registrar.isPending || buscando || conError || noAlcanza || lineas.length > MAXIMO
                }
                onClick={() => {
                  setFaltaTipo(!tipo)
                  if (tipo) registrar.mutate()
                }}
              >
                {registrar.isPending
                  ? 'Guardando…'
                  : `Registrar merma${lineas.length > 1 ? ` de ${lineas.length} productos` : ''}`}
              </Button>
              <Button
                variant="ghost"
                disabled={registrar.isPending}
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

// Dar de baja lo que se rompió, venció, robaron o se usó en el local (HU-02-26).
export function RegistrarMermaPage() {
  const { sucursal, variasSucursales, ...eleccion } = useSucursalParaOperar()
  const { puede } = usePermisos()
  // Las de cada sucursal van aparte: al pasar de una a otra no se mezclan.
  const [lineas, setLineas] = useState<Record<string, Linea[]>>({})
  const volver = puede('stock.reportes')
    ? { ruta: '/stock/mermas', texto: 'Mermas' }
    : { ruta: '/stock', texto: 'Inventario' }

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6">
      {Object.values(lineas).some((l) => l.length > 0) && <SinGuardar que="productos" />}
      <div>
        <Link
          to={volver.ruta}
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> {volver.texto}
        </Link>
        <h1 className="text-xl font-medium">Registrar merma</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Lo que se rompió, venció, robaron o se usó en el local se descuenta del stock
          {variasSucursales && sucursal ? ` de ${sucursal.nombre}` : ''}.
        </p>
      </div>
      <ElegirSucursal {...eleccion} para="descontar" />
      {sucursal && (
        <Registro
          key={sucursal.id}
          sucursal={sucursal}
          lineas={lineas[sucursal.id] ?? []}
          onLineas={(cambiar) =>
            setLineas((antes) => ({
              ...antes,
              [sucursal.id]: cambiar(antes[sucursal.id] ?? []),
            }))
          }
        />
      )}
    </div>
  )
}
