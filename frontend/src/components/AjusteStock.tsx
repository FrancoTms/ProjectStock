import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useId, useState } from 'react'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { ElegirLote } from '@/components/ElegirLote'
import { ElegirPresentacion } from '@/components/ElegirPresentacion'
import type { ProductoElegido } from '@/components/LimitesStock'
import { LotesEntrada } from '@/components/LotesEntrada'
import { MotivoAjuste } from '@/components/MotivoAjuste'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { calcularAjuste, CODIGOS_OPERACION, type Operacion, OPERACIONES } from '@/lib/ajustes'
import { api } from '@/lib/api'
import { useEmpresaActual } from '@/lib/empresa'
import { LOTE_VACIO, leerLotes, redondear, sentidoDe, useLotes } from '@/lib/lotes'
import { mensajeDeError } from '@/lib/permisos'
import { aBulto, presentacionCambiada, usePresentaciones } from '@/lib/presentaciones'
import { formatearCantidad } from '@/lib/productos'
import { conVariante, type MotivoDeAjuste } from '@/lib/stock'

// Corrige el stock de un producto en una sucursal, con su motivo (HU-02-25).
export function AjusteStock({
  producto,
  sucursal,
  cantidad: stock,
  onGuardado,
  onCancelar,
}: {
  producto: ProductoElegido
  sucursal: { id: string; nombre: string }
  // Lo que hay ahora en esa sucursal.
  cantidad: string
  onGuardado: (resultado: { stock: string; enNegativo: boolean }) => void
  onCancelar: () => void
}) {
  const id = useId()
  const queryClient = useQueryClient()
  const { data: empresa } = useEmpresaActual()
  const [operacion, setOperacion] = useState<Operacion>('SUMAR')
  const [texto, setTexto] = useState('')
  const { data: presentaciones = [] } = usePresentaciones(producto.id)
  // null = en la unidad del producto.
  const [presentacionId, setPresentacionId] = useState<string | null>(null)
  const presentacion = presentaciones.find((p) => p.id === presentacionId) ?? null
  const [motivo, setMotivo] = useState<MotivoDeAjuste | ''>('')
  const [observacion, setObservacion] = useState('')
  // Con control de vencimiento (HU-02-39): de qué lotes es lo que entra, o de cuál sale.
  const { data: actuales } = useLotes(producto.id, sucursal.id)
  const [lotes, setLotes] = useState([LOTE_VACIO])
  const [loteId, setLoteId] = useState('')
  const [errores, setErrores] = useState<{ cantidad?: string; motivo?: string; lotes?: string }>(
    {},
  )
  const { unidadMedida } = producto
  const actual = Number(stock)

  const { escrita, cantidad, queda, error, enNegativo } = calcularAjuste(
    operacion,
    texto,
    actual,
    unidadMedida,
    presentacion,
  )
  const sentido = actuales?.controlaVencimiento ? sentidoDe(operacion, actual, queda) : null
  const mueve = queda === null ? null : Math.abs(redondear(queda - actual))
  const seRechaza = enNegativo && empresa?.stockNegativo === 'NO_PERMITIR'

  const guardar = useMutation({
    mutationFn: async () =>
      (
        await api.post<{ stock: string; enNegativo: boolean }>('/stock/ajustes', {
          sucursalId: sucursal.id,
          productoId: producto.id,
          operacion,
          cantidad: escrita,
          bulto: aBulto(presentacion),
          lotes: sentido === 'entra' ? leerLotes(lotes, mueve ?? 0, unidadMedida).lotes : undefined,
          loteId: sentido === 'sale' ? loteId : undefined,
          // Si ya no es el que se ve, el backend lo rechaza y se vuelve a confirmar.
          stockActual: actual,
          motivo,
          observacion,
        })
      ).data,
    onSuccess: async (resultado) => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
      onGuardado(resultado)
    },
    onError: async (error) => {
      if (!isAxiosError<{ codigo?: string }>(error)) return
      const codigo = error.response?.data?.codigo
      // Con otra equivalencia, lo que se escribió sería otra cantidad.
      if (presentacionCambiada(error)) {
        setTexto('')
        setPresentacionId(null)
        await queryClient.invalidateQueries({ queryKey: ['stock'] })
      }
      if (codigo === 'STOCK_CAMBIO' || codigo?.startsWith('LOTE_')) {
        await queryClient.invalidateQueries({ queryKey: ['stock'] })
      }
      // Cambiaron la regla mientras tanto.
      if (codigo === 'STOCK_INSUFICIENTE') {
        await queryClient.invalidateQueries({ queryKey: ['empresa'] })
      }
    },
  })

  const cambiar = () => {
    setErrores({})
    guardar.reset()
  }

  const enviar = () => {
    const nuevos: typeof errores = {}
    if (error) nuevos.cantidad = error
    if (!motivo) nuevos.motivo = 'Elegí el motivo'
    if (sentido === 'entra' && mueve) {
      const { error: enLotes } = leerLotes(lotes, mueve, unidadMedida)
      if (enLotes) nuevos.lotes = enLotes
    }
    setErrores(nuevos)
    if (!Object.keys(nuevos).length && !seRechaza) guardar.mutate()
  }

  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        enviar()
      }}
    >
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
        <legend className="mb-1 text-sm font-medium wrap-anywhere">
          Ajustar el stock de {conVariante(producto)}
        </legend>
        {CODIGOS_OPERACION.map((codigo) => (
          <label key={codigo} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={`${id}-operacion`}
              checked={operacion === codigo}
              onChange={() => {
                setOperacion(codigo)
                cambiar()
              }}
            />
            {OPERACIONES[codigo].nombre}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-3">
        <div className={`grid content-start gap-1 ${presentaciones.length ? 'w-64' : 'w-52'}`}>
          <Label htmlFor={`${id}-cantidad`}>
            {OPERACIONES[operacion].campo}
          </Label>
          <div className="flex items-center gap-2 text-sm">
            <Input
              id={`${id}-cantidad`}
              className="min-w-16"
              inputMode="decimal"
              autoComplete="off"
              // Al abrirlo se escribe directo.
              autoFocus
              aria-invalid={!!errores.cantidad || seRechaza}
              aria-describedby={`${id}-resultado`}
              value={texto}
              onChange={(e) => {
                setTexto(e.target.value)
                cambiar()
              }}
            />
            <ElegirPresentacion
              presentaciones={presentaciones}
              elegida={presentacion}
              unidad={unidadMedida}
              de={conVariante(producto)}
              onElegir={(elegida) => {
                setPresentacionId(elegida?.id ?? null)
                cambiar()
              }}
            />
          </div>
          <MensajeCampo error={errores.cantidad} />
        </div>
        <MotivoAjuste
          id={id}
          motivo={motivo}
          observacion={observacion}
          error={errores.motivo}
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
      {sentido === 'entra' && (
        <LotesEntrada
          lotes={lotes}
          unidad={unidadMedida}
          de={conVariante(producto)}
          error={errores.lotes}
          onCambiar={(nuevos) => {
            setLotes(nuevos)
            cambiar()
          }}
        />
      )}
      {sentido === 'sale' && (
        <ElegirLote
          productoId={producto.id}
          sucursalId={sucursal.id}
          unidad={unidadMedida}
          sale={mueve}
          elegido={loteId}
          onElegir={(nuevo) => {
            setLoteId(nuevo)
            cambiar()
          }}
        />
      )}
      <div id={`${id}-resultado`} role="status" className="text-sm">
        <p>
          {presentacion && cantidad !== null && !error && (
            <>Son {formatearCantidad(cantidad, unidadMedida)}. </>
          )}
          Hay {formatearCantidad(actual, unidadMedida)}
          {queda !== null && (
            <>
              {' → va a haber '}
              <strong className="font-medium">{formatearCantidad(queda, unidadMedida)}</strong>
            </>
          )}
        </p>
        {seRechaza && (
          <p className="text-destructive">
            No alcanza: tu empresa no permite que el stock quede en negativo.
          </p>
        )}
        {enNegativo && !seRechaza && (
          <p className="text-amber-900">
            Sale más de lo que hay: el producto va a quedar marcado en negativo.
          </p>
        )}
      </div>
      {guardar.isError && (
        <p role="alert" className="text-sm text-destructive">
          {mensajeDeError(
            guardar.error,
            'No pudimos guardar el ajuste. Probá de nuevo en unos minutos.',
          )}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={guardar.isPending || seRechaza}>
          {guardar.isPending ? 'Guardando…' : 'Confirmar ajuste'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={guardar.isPending}
          onClick={onCancelar}
        >
          Cancelar
        </Button>
      </div>
    </form>
  )
}
