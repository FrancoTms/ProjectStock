import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, BookmarkPlus } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { Buscador, FiltroCategoria, Paginas, Vacio } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { ESTILO_SELECT } from '@/lib/estilos'
import { usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad } from '@/lib/productos'
import {
  aDireccionReservas,
  ESTADOS_RESERVA,
  type EstadoReserva,
  type FiltrosReservas,
  leerFiltrosReservas,
  type Reserva,
  useDondeReservar,
  useReservas,
} from '@/lib/reservas'
import { conVariante } from '@/lib/stock'
import { useSucursalActiva } from '@/lib/sucursales'

// Las de la tabla: la confirmación ocupa el ancho completo.
const COLUMNAS = 4

function textoDias(dias: number) {
  if (dias === 0) return 'Vence hoy'
  if (dias === 1) return 'Vence mañana'
  if (dias > 1) return `En ${dias} días`
  return dias === -1 ? 'Venció ayer' : `Hace ${-dias} días`
}

// No se puede deshacer: primero se confirma.
function Cancelar({
  reserva: { id, cantidad, producto, referencia },
  onListo,
  onVolver,
}: {
  reserva: Reserva
  onListo: (texto: string) => void
  onVolver: () => void
}) {
  const queryClient = useQueryClient()
  const cuanto = `${formatearCantidad(cantidad, producto.unidadMedida)} de ${conVariante(producto)}`
  const cancelar = useMutation({
    mutationFn: () => api.post(`/stock/reservas/${id}/cancelacion`),
    onSuccess: () => {
      onListo(`Cancelamos la reserva de ${referencia}. Vuelve a estar disponible: ${cuanto}.`)
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      void queryClient.invalidateQueries({ queryKey: ['stock'] })
    },
  })
  return (
    <div className="grid gap-3">
      <p>
        <span className="font-medium">¿Cancelar la reserva de {referencia}?</span> Vuelve a estar
        disponible: {cuanto}.
      </p>
      {cancelar.isError && (
        <AvisoError
          error={cancelar.error}
          generico="No pudimos cancelar la reserva. Probá de nuevo en unos minutos."
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="destructive"
          disabled={cancelar.isPending}
          onClick={() => cancelar.mutate()}
        >
          {cancelar.isPending ? 'Cancelando…' : 'Sí, cancelarla'}
        </Button>
        <Button size="sm" variant="ghost" disabled={cancelar.isPending} onClick={onVolver}>
          Volver
        </Button>
      </div>
    </div>
  )
}

function Fila({
  reserva,
  conSucursal,
  conEnlace,
  puedeCancelar,
  onCancelada,
}: {
  reserva: Reserva
  conSucursal: boolean
  conEnlace: boolean
  puedeCancelar: boolean
  onCancelada: (texto: string) => void
}) {
  const formato = useFormato()
  const [abierto, setAbierto] = useState(false)
  const { producto, sucursal, cantidad, referencia, vencimiento, dias, estado } = reserva
  const nombre = conVariante(producto)
  return (
    <>
      <tr className="border-t align-top">
        <td className="py-3 pr-4 wrap-anywhere">
          <span className="font-medium">{referencia}</span>
          <span className="block text-xs text-muted-foreground">
            {reserva.creadaPor}, {formato.fecha(reserva.creadoEn, true)}
          </span>
        </td>
        <td className="py-3 pr-4 wrap-anywhere">
          {conEnlace ? (
            <Link to={`/productos/${producto.id}`} className="hover:underline">
              {nombre}
            </Link>
          ) : (
            nombre
          )}
          {conSucursal && <span className="block text-xs text-muted-foreground">{sucursal}</span>}
          {!reserva.alcanza && (
            <span className="block text-xs text-destructive">
              Ya no hay stock para todo lo reservado
            </span>
          )}
        </td>
        <td className="py-3 pr-4 text-right tabular-nums">
          {formatearCantidad(cantidad, producto.unidadMedida)}
        </td>
        <td className="py-3">
          {/* En el celular, el botón va debajo de la fecha. */}
          <div className="flex flex-col items-start gap-2 sm:flex-row sm:justify-between">
            <div>
              <span className="block tabular-nums">{formato.dia(vencimiento)}</span>
              <span
                className={`block text-xs ${estado === 'VIGENTE' && dias <= 1 ? 'font-medium text-amber-900' : 'text-muted-foreground'}`}
              >
                {estado === 'CANCELADA'
                  ? `Cancelada por ${reserva.canceladaPor}, ${formato.fecha(reserva.canceladaEn, true)}`
                  : textoDias(dias)}
              </span>
            </div>
            {puedeCancelar && estado === 'VIGENTE' && (
              <Button
                size="sm"
                variant="outline"
                aria-expanded={abierto}
                aria-label={`Cancelar la reserva de ${nombre} para ${referencia}`}
                onClick={() => setAbierto(!abierto)}
              >
                Cancelar
              </Button>
            )}
          </div>
        </td>
      </tr>
      {abierto && (
        <tr className="bg-muted/40">
          <td colSpan={COLUMNAS} className="p-3">
            <Cancelar
              reserva={reserva}
              onListo={onCancelada}
              onVolver={() => setAbierto(false)}
            />
          </td>
        </tr>
      )}
    </>
  )
}

// Lo que está apartado para clientes (HU-02-42). Se reserva desde Inventario o desde el
// detalle de cada producto.
export function ReservasPage() {
  const [params, setParams] = useSearchParams()
  const filtros = leerFiltrosReservas(params)
  const reservas = useReservas(filtros)
  const { data: activa } = useSucursalActiva()
  const { puede } = usePermisos()
  const dondeReservar = useDondeReservar()
  const [aviso, setAviso] = useState('')
  const cambiar = (cambio: Partial<FiltrosReservas>) => {
    setAviso('')
    setParams(aDireccionReservas({ ...filtros, pagina: 1, ...cambio }), { replace: true })
  }
  const lista = reservas.data
  const sinSucursal = activa?.disponibles.length === 0
  const variasSucursales = (activa?.disponibles.length ?? 0) > 1
  const filtrada = !!filtros.buscar || !!filtros.categoria
  // Cancelarla no depende del plan, pero en una sucursal en solo consulta no se opera.
  const puedeCancelar = ({ sucursalId }: Reserva) =>
    puede('stock.reservar') &&
    !!activa?.disponibles.some((s) => s.id === sucursalId && !s.soloConsulta)

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            to="/stock"
            className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden /> Inventario
          </Link>
          <h1 className="text-xl font-medium">Reservas</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Lo que está apartado para clientes
            {/* Con una sola sucursal no hace falta aclarar cuál es. */}
            {variasSucursales &&
              (activa?.sucursal ? ` en ${activa.sucursal.nombre}` : ' en todas las sucursales')}
            . Sigue en el stock, pero no está disponible.
          </p>
        </div>
        {lista?.hayReservas && dondeReservar.length > 0 && (
          <Button asChild>
            <Link to="/stock">
              <BookmarkPlus aria-hidden /> Reservar desde Inventario
            </Link>
          </Button>
        )}
      </div>

      <p role="status" className={aviso ? 'rounded-lg bg-muted p-3 text-sm' : 'sr-only'}>
        {aviso}
      </p>
      {reservas.isPending && <p>Cargando…</p>}
      {reservas.isError && (
        <AvisoError
          error={reservas.error}
          generico="No pudimos cargar las reservas. Probá de nuevo en unos minutos."
        />
      )}
      {lista && sinSucursal && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para ver sus reservas."
        />
      )}
      {lista && !sinSucursal && !lista.hayReservas && (
        <Vacio
          titulo="Todavía no hay reservas"
          detalle="Para apartar mercadería para un cliente, buscá el producto en Inventario y tocá Reservar."
        />
      )}
      {lista && !sinSucursal && lista.hayReservas && (
        <Card>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <Buscador
                buscar={filtros.buscar}
                onBuscar={(buscar) => cambiar({ buscar })}
                conReferencia
              />
              <FiltroCategoria
                categoria={filtros.categoria}
                onElegir={(categoria) => cambiar({ categoria })}
              />
              <div className="grid gap-2">
                <Label htmlFor="estado">Estado</Label>
                <select
                  id="estado"
                  className={ESTILO_SELECT}
                  value={filtros.estado}
                  onChange={(e) => cambiar({ estado: e.target.value as EstadoReserva })}
                >
                  {Object.entries(ESTADOS_RESERVA).map(([codigo, nombre]) => (
                    <option key={codigo} value={codigo}>
                      {nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {lista.total === 0 ? (
              <div role="status" className="grid justify-items-center gap-3 py-8 text-center">
                <p className="text-muted-foreground">
                  No hay reservas {ESTADOS_RESERVA[filtros.estado].toLowerCase()}
                  {filtrada && ' con estos filtros'}.
                </p>
                {filtrada && (
                  <Button variant="outline" onClick={() => cambiar({ buscar: '', categoria: '' })}>
                    Quitar filtros
                  </Button>
                )}
              </div>
            ) : (
              <>
                <table
                  aria-busy={reservas.isPlaceholderData}
                  className={`w-full text-sm transition-opacity ${reservas.isPlaceholderData ? 'opacity-60' : ''}`}
                >
                  <thead className="text-left align-bottom text-muted-foreground">
                    <tr>
                      <th className="py-2 font-normal">Cliente o referencia</th>
                      <th className="py-2 font-normal">Producto</th>
                      <th className="py-2 pr-4 text-right font-normal">Cantidad</th>
                      <th className="py-2 font-normal">Reservado hasta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lista.reservas.map((reserva) => (
                      <Fila
                        key={reserva.id}
                        reserva={reserva}
                        conSucursal={variasSucursales && !activa?.sucursal}
                        conEnlace={puede('productos.ver')}
                        puedeCancelar={puedeCancelar(reserva)}
                        onCancelada={setAviso}
                      />
                    ))}
                  </tbody>
                </table>
                <Paginas
                  lista={lista}
                  uno="reserva"
                  varios="reservas"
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
