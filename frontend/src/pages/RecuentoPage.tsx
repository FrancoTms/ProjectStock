import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { Escaner } from '@/components/Escaner'
import { EstadoRecuento } from '@/components/EstadoRecuento'
import { FilaConteo } from '@/components/FilaConteo'
import { RevisionRecuento } from '@/components/RevisionRecuento'
import { Buscador, FiltroLista, OrdenarPor, Paginas } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { api } from '@/lib/api'
import { useCodigos } from '@/lib/escaneo'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad } from '@/lib/productos'
import {
  type Avance,
  type EstadoRecuento as Estado,
  type FiltrosAContar,
  type ProductoAContar,
  queSeCuenta,
  type RecuentoDetallado,
  useProductosAContar,
  useRecuento,
} from '@/lib/recuentos'
import { conVariante } from '@/lib/stock'

const AVISOS: Partial<Record<Estado, string>> = {
  FINALIZADO: 'Ya se terminó de contar. El stock no cambia hasta que se apruebe el recuento.',
  APROBADO: 'El stock ya se ajustó con estas diferencias.',
  DESCARTADO: 'El recuento se descartó: el stock no cambió.',
}

const SIN_FILTROS: FiltrosAContar = { buscar: '', avance: '', orden: '', pagina: 1 }

type Cierre = 'finalizacion' | 'cancelacion'

// Finalizarlo, mostrando antes lo que falta contar, o cancelarlo. Ninguna de las dos se
// puede deshacer: primero se confirma.
function Cerrar({
  recuento: { id, productos, contados },
  onVerSinContar,
}: {
  recuento: RecuentoDetallado
  onVerSinContar: () => void
}) {
  const queryClient = useQueryClient()
  const [elegido, setElegido] = useState<Cierre | null>(null)
  const sinContar = productos - contados
  const cerrar = useMutation({
    mutationFn: (cierre: Cierre) =>
      api.post(
        `/stock/recuentos/${id}/${cierre}`,
        cierre === 'finalizacion' ? { aunqueFalten: sinContar > 0 } : {},
      ),
    // También si se rechazó: otra persona lo pudo haber cerrado o seguir contando.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['recuentos'] }),
  })
  const error = cerrar.isError && (
    <AvisoError
      error={cerrar.error}
      generico="No pudimos guardar el cambio. Probá de nuevo en unos minutos."
    />
  )

  if (!elegido) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={!contados}
          onClick={() => {
            setElegido('finalizacion')
            if (sinContar) onVerSinContar()
          }}
        >
          Finalizar recuento
        </Button>
        <Button variant="outline" onClick={() => setElegido('cancelacion')}>
          Cancelar recuento
        </Button>
      </div>
    )
  }
  const finaliza = elegido === 'finalizacion'
  return (
    <div
      role="group"
      aria-label={finaliza ? 'Finalizar recuento' : 'Cancelar recuento'}
      className={`grid gap-3 rounded-lg p-3 text-sm ${finaliza && sinContar ? 'bg-amber-50 text-amber-900' : 'bg-muted'}`}
    >
      <div className="grid gap-1">
        <p className="font-medium">
          {!finaliza
            ? '¿Cancelar el recuento?'
            : sinContar
              ? sinContar === 1
                ? 'Queda 1 producto sin contar'
                : `Quedan ${sinContar} productos sin contar`
              : '¿Finalizar el recuento?'}
        </p>
        <p>
          {!finaliza
            ? 'Lo que se contó no se va a usar y el stock no cambia. No se puede deshacer.'
            : sinContar
              ? 'Los ves abajo. Si no quedó ninguno en el local, contalos con 0. Si finalizás así, quedan sin contar.'
              : 'Ya se contaron todos. Después no se puede seguir contando. El stock no cambia hasta que se apruebe.'}
        </p>
      </div>
      {error}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={finaliza ? 'default' : 'destructive'}
          disabled={cerrar.isPending}
          onClick={() => cerrar.mutate(elegido)}
        >
          {cerrar.isPending
            ? 'Guardando…'
            : !finaliza
              ? 'Sí, cancelarlo'
              : sinContar
                ? 'Finalizar igual'
                : 'Sí, finalizarlo'}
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
          Seguir contando
        </Button>
      </div>
    </div>
  )
}

type Escaneado = {
  producto: ProductoAContar
  agregado: boolean
  // "Caja x 12", si se escaneó el bulto (HU-02-09).
  presentacion: string | null
}

function Contar({
  recuentoId,
  onEscaneado,
  onVer,
}: {
  recuentoId: string
  onEscaneado: (id: string) => void
  onVer: (sku: string) => void
}) {
  const campo = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()
  const { escanear, ultimo, rechazados, descartar } = useCodigos(
    async (codigo) =>
      (await api.post<Escaneado>(`/stock/recuentos/${recuentoId}/escaneos`, { codigo })).data,
    ({ producto }) => {
      onEscaneado(producto.id)
      void queryClient.invalidateQueries({ queryKey: ['recuentos', recuentoId] })
    },
  )
  return (
    <div className="grid gap-3">
      <Escaner
        campo={campo}
        guardando={false}
        rechazados={rechazados}
        onEscanear={(codigo) => void escanear(codigo)}
        onDescartar={descartar}
      />
      <p role="status" className="text-sm text-muted-foreground">
        {ultimo ? (
          <>
            Último escaneado: {conVariante(ultimo.producto)}
            {ultimo.presentacion && `, ${ultimo.presentacion}`}, van{' '}
            {formatearCantidad(ultimo.producto.contado ?? 0, ultimo.producto.unidadMedida)}.
            {ultimo.agregado && ' No estaba en la lista: lo agregamos.'}{' '}
            <button
              type="button"
              className="font-medium underline"
              onClick={() => onVer(ultimo.producto.sku)}
            >
              Corregir
            </button>
          </>
        ) : (
          'Cada vez que escaneás un producto suma 1. También podés escribir la cantidad en la lista. Se guarda solo.'
        )}
      </p>
    </div>
  )
}

function Detalle({ recuento }: { recuento: RecuentoDetallado }) {
  const { id, estado, puedeContar, veStock, productos, contados } = recuento
  const [filtros, setFiltros] = useState(SIN_FILTROS)
  const [reciente, setReciente] = useState('')
  const lista = useProductosAContar(id, estado === 'EN_CURSO', filtros)
  // Con otro filtro se empieza de nuevo por la primera página.
  const cambiar = (cambio: Partial<FiltrosAContar>) =>
    setFiltros((antes) => ({ ...antes, pagina: 1, ...cambio }))

  return (
    <Card>
      <CardContent className="grid gap-5">
        <div className="grid gap-2">
          <p className="text-sm">
            <span className="font-medium">
              {contados} de {productos}
            </span>{' '}
            {productos === 1 ? 'producto contado' : 'productos contados'}
          </p>
          <progress
            className="h-2 w-full overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
            aria-label="Productos contados"
            max={productos}
            value={contados}
          />
        </div>
        {puedeContar && (
          <>
            <Contar
              recuentoId={id}
              onEscaneado={setReciente}
              onVer={(sku) => cambiar({ avance: '', buscar: sku })}
            />
            <Cerrar
              recuento={recuento}
              onVerSinContar={() => cambiar({ buscar: '', avance: 'SIN_CONTAR' })}
            />
          </>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <Buscador
            buscar={filtros.buscar}
            onBuscar={(buscar) => cambiar({ buscar })}
            conUbicacion
          />
          <FiltroLista
            id="avance"
            titulo="Mostrar"
            todas="Todos"
            elegida={filtros.avance}
            opciones={[
              { id: 'SIN_CONTAR', texto: 'Sin contar' },
              { id: 'CONTADOS', texto: 'Contados' },
            ]}
            onElegir={(avance) => cambiar({ avance: avance as Avance })}
          />
          <OrdenarPor orden={filtros.orden} onElegir={(orden) => cambiar({ orden })} />
        </div>
        {lista.isPending && <p>Cargando…</p>}
        {lista.isError && (
          <AvisoError
            error={lista.error}
            generico="No pudimos cargar los productos. Probá de nuevo en unos minutos."
          />
        )}
        {lista.data?.total === 0 && (
          <p role="status" className="py-8 text-center text-muted-foreground">
            {filtros.avance === 'SIN_CONTAR' && !filtros.buscar
              ? 'No queda ninguno sin contar.'
              : 'Ningún producto del recuento coincide.'}
          </p>
        )}
        {!!lista.data?.total && (
          <>
            <table
              aria-busy={lista.isPlaceholderData}
              className={`w-full text-sm transition-opacity ${lista.isPlaceholderData ? 'opacity-60' : ''}`}
            >
              <thead className="text-left align-bottom text-muted-foreground">
                <tr>
                  <th className="py-2 pl-2 font-normal">Producto</th>
                  {veStock && (
                    <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">
                      Sistema
                    </th>
                  )}
                  <th className={`py-2 pr-4 font-normal ${puedeContar ? '' : 'text-right'}`}>
                    Contado
                  </th>
                  {veStock && <th className="py-2 pr-2 text-right font-normal">Diferencia</th>}
                </tr>
              </thead>
              <tbody>
                {lista.data.productos.map((producto) => (
                  <FilaConteo
                    key={producto.id}
                    recuentoId={id}
                    producto={producto}
                    puedeContar={puedeContar}
                    veStock={veStock}
                    reciente={producto.id === reciente}
                  />
                ))}
              </tbody>
            </table>
            <Paginas lista={lista.data} onIr={(pagina) => cambiar({ pagina })} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

// Contar los productos de un recuento, escaneando o a mano, y finalizarlo (HU-02-33).
// Después se revisan las diferencias (HU-02-34).
export function RecuentoPage() {
  const { id = '' } = useParams()
  const formato = useFormato()
  const { data, error, isPending } = useRecuento(id)

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6">
      <div>
        <Link
          to="/stock/recuentos"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Recuentos
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-medium wrap-anywhere">
            {data ? `Recuento de ${data.sucursal.nombre}` : 'Recuento'}
          </h1>
          {data && <EstadoRecuento estado={data.estado} />}
        </div>
        {data && (
          <div className="mt-1 grid gap-1 text-sm wrap-anywhere text-muted-foreground">
            <p>
              {queSeCuenta(data)} · Lo inició {data.iniciadoPor} el{' '}
              {formato.fecha(data.creadoEn, true)}
            </p>
            {data.cerradoEn && (
              <p>
                {data.estado === 'CANCELADO' ? 'Lo canceló' : 'Lo finalizó'} {data.cerradoPor} el{' '}
                {formato.fecha(data.cerradoEn, true)}
              </p>
            )}
            {data.resueltoEn && (
              <p>
                {data.estado === 'APROBADO' ? 'Lo aprobó' : 'Lo descartó'} {data.resueltoPor} el{' '}
                {formato.fecha(data.resueltoEn, true)}
              </p>
            )}
            {data.observacion && <p>{data.observacion}</p>}
          </div>
        )}
      </div>
      {data && AVISOS[data.estado] && !data.puedeResolver && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm">
          {AVISOS[data.estado]}
        </p>
      )}
      {data && !data.veStock && data.estado !== 'CANCELADO' && (
        <p className="text-sm text-muted-foreground">
          La cantidad del sistema está oculta en este recuento.
        </p>
      )}
      {isPending && <p>Cargando…</p>}
      {/* Si falla una actualización sola, queda lo que ya se veía. */}
      {error && !data && (
        <AvisoError
          error={error}
          generico="No pudimos cargar el recuento. Probá de nuevo en unos minutos."
        />
      )}
      {/* Al cerrarlo se vuelve a ver la lista entera. */}
      {data?.diferencias && (
        <RevisionRecuento
          key={`${data.estado} ${data.cerradoEn}`}
          recuento={data}
          diferencias={data.diferencias}
        />
      )}
      {data && !data.diferencias && <Detalle key={data.estado} recuento={data} />}
    </div>
  )
}
