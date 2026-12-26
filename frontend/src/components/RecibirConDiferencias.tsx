import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LARGO_OBSERVACION } from '@/lib/ajustes'
import { api } from '@/lib/api'
import { ESTILO_SELECT } from '@/lib/estilos'
import { aTextoCantidad, formatearCantidad, leerCantidad, UNIDADES } from '@/lib/productos'
import { conVariante } from '@/lib/stock'
import {
  type DestinoDiferencia,
  loQueFalta,
  MOTIVOS_DIFERENCIA,
  type MotivoDiferencia,
  type ProductoTransferido,
  type TransferenciaDetallada,
} from '@/lib/transferencias'

type Linea = {
  // Lo que se escribió. Empieza con lo que se envió.
  texto: string
  motivo: MotivoDiferencia | ''
  destino: DestinoDiferencia | ''
}

function errorDe(recibida: number | null, { cantidad, unidadMedida }: ProductoTransferido) {
  if (recibida === null) return 'Ingresá un número, con hasta 3 decimales'
  if (unidadMedida === 'UNIDAD' && !Number.isInteger(recibida)) {
    return 'Va por unidad: tiene que ser un número entero'
  }
  if (recibida > Number(cantidad)) return 'No puede ser más de lo que se envió'
}

// Cuánto llegó de un producto. Si es menos, también por qué y qué hacer con lo que falta.
function Fila({
  producto,
  linea: { texto, motivo, destino },
  falta,
  error,
  revisar,
  deshabilitado,
  origen,
  puedeVolver,
  onCambiar,
}: {
  producto: ProductoTransferido
  linea: Linea
  // null = lo que se escribió no es válido.
  falta: number | null
  error?: string
  // Ya se intentó confirmar: se marca lo que falta elegir.
  revisar: boolean
  deshabilitado: boolean
  origen: string
  puedeVolver: boolean
  onCambiar: (cambio: Partial<Linea>) => void
}) {
  const id = useId()
  const nombre = conVariante(producto)
  return (
    <li className="grid gap-3 border-t py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-40 flex-1">
          <span className="font-medium wrap-anywhere">{nombre}</span>
          <span className="block text-xs wrap-anywhere text-muted-foreground">
            {producto.sku} · Se {Number(producto.cantidad) === 1 ? 'envió' : 'enviaron'}{' '}
            {formatearCantidad(producto.cantidad, producto.unidadMedida)}
          </span>
        </div>
        <div className="grid gap-1">
          <div className="flex items-center gap-2">
            <Label htmlFor={`${id}-llego`} className="font-normal text-muted-foreground">
              Llegó
            </Label>
            <Input
              id={`${id}-llego`}
              className="w-20"
              inputMode="decimal"
              autoComplete="off"
              aria-label={`Cuánto llegó de ${nombre}`}
              aria-invalid={!!error}
              disabled={deshabilitado}
              value={texto}
              onChange={(e) => onCambiar({ texto: e.target.value })}
            />
            <span className="w-12 text-muted-foreground">
              {UNIDADES[producto.unidadMedida].por}
            </span>
          </div>
          <MensajeCampo error={error} />
        </div>
      </div>
      {!!falta && (
        <div
          role="group"
          aria-label={`Lo que falta de ${nombre}`}
          className="flex flex-wrap items-start gap-3 rounded-lg bg-muted p-3"
        >
          <p className="w-full font-medium">
            {falta === 1 ? 'Falta' : 'Faltan'} {formatearCantidad(falta, producto.unidadMedida)}
          </p>
          <div className="grid gap-1">
            <Label htmlFor={`${id}-motivo`}>Motivo</Label>
            <select
              id={`${id}-motivo`}
              className={ESTILO_SELECT}
              disabled={deshabilitado}
              aria-invalid={revisar && !motivo}
              value={motivo}
              onChange={(e) => onCambiar({ motivo: e.target.value as Linea['motivo'] })}
            >
              <option value="">Elegí un motivo</option>
              {Object.entries(MOTIVOS_DIFERENCIA).map(([codigo, texto]) => (
                <option key={codigo} value={codigo}>
                  {texto}
                </option>
              ))}
            </select>
            <MensajeCampo error={revisar && !motivo ? 'Elegí por qué llegó menos' : undefined} />
          </div>
          <div className="grid min-w-0 gap-1">
            <Label htmlFor={`${id}-destino`}>Qué hacer con lo que falta</Label>
            <select
              id={`${id}-destino`}
              className={`${ESTILO_SELECT} max-w-full`}
              disabled={deshabilitado}
              aria-invalid={revisar && !destino}
              value={destino}
              onChange={(e) => onCambiar({ destino: e.target.value as Linea['destino'] })}
            >
              <option value="">Elegí una opción</option>
              <option value="MERMA">Registrar como merma de {origen}</option>
              {puedeVolver && <option value="ORIGEN">Devolver al stock de {origen}</option>}
            </select>
            <MensajeCampo
              error={revisar && !destino ? 'Elegí qué hacer con lo que falta' : undefined}
            />
          </div>
        </div>
      )}
    </li>
  )
}

// Recibir una transferencia de la que llegó menos (HU-02-32).
export function RecibirConDiferencias({
  transferencia: { id, origen, destino, productos, puedeVolver },
  onVolver,
  onRechazo,
}: {
  transferencia: TransferenciaDetallada
  onVolver: () => void
  // Si otra persona la cerró antes, esta pantalla desaparece: el motivo se muestra afuera.
  onRechazo: (error: unknown) => void
}) {
  const idObservacion = useId()
  const queryClient = useQueryClient()
  const [lineas, setLineas] = useState<Record<string, Linea>>({})
  const [observacion, setObservacion] = useState('')
  const [revisar, setRevisar] = useState(false)

  const filas = productos.map((producto) => {
    const linea = lineas[producto.productoId] ?? {
      texto: aTextoCantidad(producto.cantidad),
      motivo: '',
      destino: '',
    }
    const recibida = leerCantidad(linea.texto)
    const error = errorDe(recibida, producto)
    const falta = error || recibida === null ? null : loQueFalta(producto.cantidad, recibida)
    return { producto, linea, recibida, error, falta }
  })
  const conError = filas.some((f) => f.error)
  const diferencias = filas.filter((f) => f.falta)
  const sinElegir = diferencias.some((f) => !f.linea.motivo || !f.linea.destino)

  const recibir = useMutation({
    mutationFn: () =>
      api.post(`/stock/transferencias/${id}/recepcion`, {
        diferencias: diferencias.map(({ producto, recibida, linea }) => ({
          productoId: producto.productoId,
          recibida,
          motivo: linea.motivo,
          destino: linea.destino,
        })),
        observacion,
      }),
    onError: onRechazo,
    // También si se rechazó: otra persona la pudo haber cerrado antes.
    onSettled: async () => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
    },
  })

  return (
    <section aria-label="Recepción con diferencias" className="grid gap-4 text-sm">
      <div className="grid gap-1">
        <h2 className="text-base font-medium">¿Cuánto llegó?</h2>
        <p className="text-muted-foreground">
          Cambiá la cantidad de los productos que llegaron incompletos. Al stock de {destino.nombre}{' '}
          se suma solo lo que llegó, y {origen.nombre} va a ver la diferencia.
        </p>
      </div>
      <ul>
        {filas.map(({ producto, linea, error, falta }) => (
          <Fila
            key={producto.productoId}
            producto={producto}
            linea={linea}
            falta={falta}
            error={error}
            revisar={revisar}
            deshabilitado={recibir.isPending}
            origen={origen.nombre}
            puedeVolver={puedeVolver}
            onCambiar={(cambio) => {
              recibir.reset()
              setLineas((antes) => ({
                ...antes,
                [producto.productoId]: { ...linea, ...cambio },
              }))
            }}
          />
        ))}
      </ul>
      <div className="grid gap-1">
        <Label htmlFor={idObservacion}>Observación (opcional)</Label>
        <Input
          id={idObservacion}
          autoComplete="off"
          disabled={recibir.isPending}
          maxLength={LARGO_OBSERVACION}
          value={observacion}
          onChange={(e) => setObservacion(e.target.value)}
        />
      </div>
      {recibir.isError && (
        <AvisoError
          error={recibir.error}
          generico="No pudimos guardar la recepción. Probá de nuevo en unos minutos."
        />
      )}
      <p className="text-muted-foreground">
        {diferencias.length || conError
          ? 'Revisá las cantidades antes de confirmar: no se puede deshacer.'
          : 'Todavía no indicaste ninguna diferencia. Si llegó todo, volvé y confirmalo.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={recibir.isPending || conError || !diferencias.length}
          onClick={() => {
            setRevisar(true)
            if (!sinElegir) recibir.mutate()
          }}
        >
          {recibir.isPending ? 'Guardando…' : 'Confirmar lo que llegó'}
        </Button>
        <Button variant="ghost" disabled={recibir.isPending} onClick={onVolver}>
          Volver
        </Button>
      </div>
    </section>
  )
}
