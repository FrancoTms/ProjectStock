import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { ArrowLeft } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { ElegirLote } from '@/components/ElegirLote'
import { ElegirSucursal } from '@/components/ElegirSucursal'
import { Escaner } from '@/components/Escaner'
import { FilaCantidad } from '@/components/FilaCantidad'
import { LotesEntrada } from '@/components/LotesEntrada'
import { MotivoAjuste } from '@/components/MotivoAjuste'
import { SinGuardar } from '@/components/SinGuardar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { calcularAjuste, CODIGOS_OPERACION, type Operacion, OPERACIONES } from '@/lib/ajustes'
import { api } from '@/lib/api'
import { useEmpresaActual } from '@/lib/empresa'
import { type Linea, loEscaneado, useEscaneo } from '@/lib/escaneo'
import { LOTE_VACIO, leerLotes, redondear, sentidoDe } from '@/lib/lotes'
import { conVariante, type MotivoDeAjuste } from '@/lib/stock'
import { type SucursalPropia, useSucursalParaOperar } from '@/lib/sucursales'

// El mismo que el backend (ajustar-stock.dto.ts).
const MAXIMO = 200

type Ajustado = { productoId: string; stock: string; enNegativo: boolean }
type CambiarLineas = (cambiar: (antes: Linea[]) => Linea[]) => void

function Ajuste({
  sucursal,
  lineas,
  onLineas,
}: {
  sucursal: SucursalPropia
  // Se mantienen al cambiar de sucursal.
  lineas: Linea[]
  onLineas: CambiarLineas
}) {
  const id = useId()
  const campo = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()
  const { data: empresa } = useEmpresaActual()
  const [operacion, setOperacion] = useState<Operacion>('SUMAR')
  const [motivo, setMotivo] = useState<MotivoDeAjuste | ''>('')
  const [observacion, setObservacion] = useState('')
  // Ya se quiso confirmar: se marca lo que falta.
  const [intentado, setIntentado] = useState(false)
  const [guardados, setGuardados] = useState<{ cuantos: number; enNegativo: number } | null>(null)
  const { escanear, buscando, ultimo, rechazados, descartar } = useEscaneo(sucursal.id, onLineas)

  const filas = lineas.map((linea) => {
    const { cantidad, unidadMedida, controlaVencimiento } = linea.producto
    const ajuste = calcularAjuste(operacion, linea.texto, Number(cantidad), unidadMedida)
    // Al contar, lo que coincide no se ajusta: no es un error.
    const coincide = operacion === 'FIJAR' && ajuste.sinCambios
    // Con control de vencimiento (HU-02-39): de qué lotes es lo que entra, o de cuál sale.
    const sentido = controlaVencimiento
      ? sentidoDe(operacion, Number(cantidad), ajuste.queda)
      : null
    const mueve =
      ajuste.queda === null ? null : Math.abs(redondear(ajuste.queda - Number(cantidad)))
    const entran =
      sentido === 'entra' && mueve
        ? leerLotes(linea.lotes ?? [LOTE_VACIO], mueve, unidadMedida)
        : undefined
    return { linea, ajuste, error: coincide ? undefined : ajuste.error, sentido, mueve, entran }
  })
  const porAjustar = filas.filter((f) => !f.ajuste.sinCambios)
  const conError = filas.some((f) => f.error)
  const faltanLotes = filas.some((f) => f.entran?.error)
  const enNegativo = filas.filter((f) => f.ajuste.enNegativo)
  const seRechaza = enNegativo.length > 0 && empresa?.stockNegativo === 'NO_PERMITIR'

  const guardar = useMutation({
    mutationFn: async () =>
      (
        await api.post<Ajustado[]>('/stock/ajustes/varios', {
          sucursalId: sucursal.id,
          operacion,
          motivo,
          observacion,
          productos: porAjustar.map(({ linea: { producto, loteId }, ajuste, sentido, entran }) => ({
            productoId: producto.id,
            cantidad: ajuste.cantidad,
            // Si ya no es el que se ve, el backend lo rechaza y se vuelve a confirmar.
            stockActual: Number(producto.cantidad),
            lotes: entran?.lotes,
            loteId: sentido === 'sale' ? loteId : undefined,
          })),
        })
      ).data,
    onSuccess: (ajustados) => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      void queryClient.invalidateQueries({ queryKey: ['stock'] })
      onLineas(() => [])
      setMotivo('')
      setObservacion('')
      setIntentado(false)
      setGuardados({
        cuantos: ajustados.length,
        enNegativo: ajustados.filter((a) => a.enNegativo).length,
      })
    },
    onError: (error) => {
      void queryClient.invalidateQueries({ queryKey: ['stock', 'lotes'] })
      if (
        !isAxiosError<{
          codigo?: string
          cambiados?: { productoId: string; stockActual: string }[]
        }>(error)
      ) {
        return
      }
      const { codigo, cambiados = [] } = error.response?.data ?? {}
      // Se muestra el resultado con lo que hay ahora.
      if (codigo === 'STOCK_CAMBIO') {
        const actual = new Map(cambiados.map((c) => [c.productoId, c.stockActual]))
        onLineas((antes) =>
          antes.map(({ producto, ...linea }) => ({
            ...linea,
            producto: { ...producto, cantidad: actual.get(producto.id) ?? producto.cantidad },
          })),
        )
      }
      // Cambiaron la regla mientras tanto.
      if (codigo === 'STOCK_INSUFICIENTE') {
        void queryClient.invalidateQueries({ queryKey: ['empresa'] })
      }
    },
  })
  const cambiar = () => {
    setGuardados(null)
    guardar.reset()
  }
  const cambiarLinea = (id: string, cambio: Partial<Linea>) => {
    cambiar()
    onLineas((antes) => antes.map((l) => (l.producto.id === id ? { ...l, ...cambio } : l)))
  }
  const lineaDelUltimo = lineas.find((l) => l.producto.id === ultimo?.id)

  return (
    <Card>
      <CardContent className="grid gap-5">
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1" disabled={guardar.isPending}>
          <legend className="mb-1 text-sm font-medium">Qué hacer con las cantidades</legend>
          {CODIGOS_OPERACION.map((codigo) => (
            <label key={codigo} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-operacion`}
                checked={operacion === codigo}
                onChange={() => {
                  setOperacion(codigo)
                  cambiar()
                  campo.current?.focus()
                }}
              />
              {OPERACIONES[codigo].nombre}
            </label>
          ))}
        </fieldset>
        <Escaner
          campo={campo}
          guardando={guardar.isPending}
          rechazados={rechazados}
          onEscanear={(codigo) => {
            cambiar()
            void escanear(codigo)
          }}
          onDescartar={descartar}
        />
        <p role="status" className="text-sm text-muted-foreground">
          {guardados
            ? `Ajustamos el stock de ${guardados.cuantos} ${guardados.cuantos === 1 ? 'producto' : 'productos'}.${guardados.enNegativo ? ` ${guardados.enNegativo} en negativo: revisalos cuando puedas.` : ''}`
            : lineaDelUltimo
              ? `Último: ${loEscaneado(ultimo ?? lineaDelUltimo.producto)}, van ${lineaDelUltimo.texto || '0'}.`
              : 'Cada vez que escaneás un producto suma 1. También podés escribir la cantidad.'}
        </p>
        {lineas.length > 0 && (
          <>
            <table className="w-full text-sm">
              <thead className="text-left align-bottom text-muted-foreground">
                <tr>
                  <th className="py-2 pl-2 font-normal">Producto</th>
                  <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">Hay</th>
                  <th className="py-2 pr-4 font-normal">{OPERACIONES[operacion].campo}</th>
                  <th className="py-2 pr-2 text-right font-normal">Va a haber</th>
                  <th>
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filas.map(({ linea, ajuste, error, sentido, mueve, entran }) => (
                  <FilaCantidad
                    key={linea.producto.id}
                    linea={linea}
                    ajuste={ajuste}
                    error={error}
                    reciente={linea.producto.id === ultimo?.id}
                    onEscribir={(texto) => cambiarLinea(linea.producto.id, { texto })}
                    onQuitar={() => {
                      cambiar()
                      onLineas((antes) =>
                        antes.filter((l) => l.producto.id !== linea.producto.id),
                      )
                      campo.current?.focus()
                    }}
                    onListo={() => campo.current?.focus()}
                  >
                    {sentido === 'entra' ? (
                      <LotesEntrada
                        lotes={linea.lotes ?? [LOTE_VACIO]}
                        unidad={linea.producto.unidadMedida}
                        de={conVariante(linea.producto)}
                        error={intentado ? entran?.error : undefined}
                        onCambiar={(lotes) => cambiarLinea(linea.producto.id, { lotes })}
                      />
                    ) : (
                      sentido === 'sale' && (
                        <ElegirLote
                          productoId={linea.producto.id}
                          sucursalId={sucursal.id}
                          unidad={linea.producto.unidadMedida}
                          sale={mueve}
                          elegido={linea.loteId ?? ''}
                          onElegir={(loteId) => cambiarLinea(linea.producto.id, { loteId })}
                        />
                      )
                    )}
                  </FilaCantidad>
                ))}
              </tbody>
            </table>
            <div className="flex flex-wrap gap-3">
              <MotivoAjuste
                id={id}
                motivo={motivo}
                observacion={observacion}
                error={intentado && !motivo ? 'Elegí el motivo' : undefined}
                onMotivo={(nuevo) => {
                  setMotivo(nuevo)
                  cambiar()
                }}
                onObservacion={(nueva) => {
                  setObservacion(nueva)
                  cambiar()
                }}
              />
            </div>
            {enNegativo.length > 0 && (
              <p className={`text-sm ${seRechaza ? 'text-destructive' : 'text-amber-900'}`}>
                {seRechaza
                  ? 'No alcanza en los marcados en rojo: tu empresa no permite que el stock quede en negativo.'
                  : 'Sale más de lo que hay en los marcados en rojo: van a quedar en negativo.'}
              </p>
            )}
            {lineas.length > MAXIMO && (
              <p role="alert" className="text-sm text-destructive">
                Podés ajustar hasta {MAXIMO} productos a la vez: quitá algunos y ajustalos después.
              </p>
            )}
            {!porAjustar.length && !conError && (
              <p className="text-sm text-muted-foreground">
                Todo coincide con el stock: no hay nada que ajustar.
              </p>
            )}
            {intentado && faltanLotes && (
              <p role="alert" className="text-sm text-destructive">
                Revisá los lotes de{' '}
                {filas
                  .filter((f) => f.entran?.error)
                  .map((f) => conVariante(f.linea.producto))
                  .join(', ')}
                .
              </p>
            )}
            {guardar.isError && (
              <AvisoError
                error={guardar.error}
                generico="No pudimos guardar el ajuste. Probá de nuevo en unos minutos."
              />
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={
                  guardar.isPending ||
                  buscando ||
                  conError ||
                  seRechaza ||
                  !porAjustar.length ||
                  lineas.length > MAXIMO
                }
                onClick={() => {
                  setIntentado(true)
                  if (motivo && !faltanLotes) guardar.mutate()
                }}
              >
                {guardar.isPending
                  ? 'Guardando…'
                  : `Confirmar ajuste${porAjustar.length > 1 ? ` de ${porAjustar.length} productos` : ''}`}
              </Button>
              <Button
                variant="ghost"
                disabled={guardar.isPending}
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

// Ajuste de varios productos con el lector de códigos (HU-02-20).
export function AjusteVariosPage() {
  const { sucursal, variasSucursales, ...eleccion } = useSucursalParaOperar()
  // Las de cada sucursal van aparte: al pasar de una a otra no se mezclan.
  const [lineas, setLineas] = useState<Record<string, Linea[]>>({})

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6">
      {Object.values(lineas).some((l) => l.length > 0) && <SinGuardar que="productos" />}
      <div>
        <Link
          to="/stock"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Inventario
        </Link>
        <h1 className="text-xl font-medium">Ajustar varios productos</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Escaneá los productos y confirmá todos juntos, con el mismo motivo
          {variasSucursales && sucursal ? `. El ajuste es en ${sucursal.nombre}` : ''}.
        </p>
      </div>
      <ElegirSucursal {...eleccion} para="ajustar" />
      {sucursal && (
        <Ajuste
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
