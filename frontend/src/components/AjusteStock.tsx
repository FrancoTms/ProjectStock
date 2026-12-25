import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useId, useState } from 'react'
import { MensajeCampo } from '@/components/AvisosFormulario'
import type { ProductoElegido } from '@/components/LimitesStock'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { useEmpresaActual } from '@/lib/empresa'
import { ESTILO_SELECT } from '@/lib/estilos'
import { mensajeDeError } from '@/lib/permisos'
import { formatearCantidad, leerCantidad, UNIDADES } from '@/lib/productos'
import { conVariante, type Motivo, MOTIVOS } from '@/lib/stock'

const OPERACIONES = {
  SUMAR: { nombre: 'Sumar', campo: 'Cantidad que entra' },
  RESTAR: { nombre: 'Restar', campo: 'Cantidad que sale' },
  FIJAR: { nombre: 'Fijar', campo: 'Cantidad que hay' },
} as const

type Operacion = keyof typeof OPERACIONES

// El mismo que el backend (ajustar-stock.dto.ts).
const LARGO_OBSERVACION = 300

function resultadoDe(operacion: Operacion, actual: number, cantidad: number) {
  if (operacion === 'FIJAR') return cantidad
  const queda = operacion === 'SUMAR' ? actual + cantidad : actual - cantidad
  // Sin los errores de redondeo de 0,1 + 0,2.
  return Number(queda.toFixed(3))
}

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
  const [motivo, setMotivo] = useState<Motivo | ''>('')
  const [observacion, setObservacion] = useState('')
  const [errores, setErrores] = useState<{ cantidad?: string; motivo?: string }>({})
  const { unidadMedida } = producto
  const actual = Number(stock)

  const cantidad = leerCantidad(texto)
  const noEntera =
    unidadMedida === 'UNIDAD' && cantidad !== null && !Number.isInteger(cantidad)
  const queda =
    cantidad === null || noEntera ? null : resultadoDe(operacion, actual, cantidad)
  // Reponer un negativo siempre se puede, aunque no alcance a salir.
  const enNegativo = queda !== null && queda < 0 && queda < actual
  const seRechaza = enNegativo && empresa?.stockNegativo === 'NO_PERMITIR'

  const guardar = useMutation({
    mutationFn: async () =>
      (
        await api.post<{ stock: string; enNegativo: boolean }>('/stock/ajustes', {
          sucursalId: sucursal.id,
          productoId: producto.id,
          operacion,
          cantidad,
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
      if (codigo === 'STOCK_CAMBIO') {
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
    if (cantidad === null) nuevos.cantidad = 'Ingresá un número, con hasta 3 decimales'
    else if (noEntera) nuevos.cantidad = 'Va por unidad: tiene que ser un número entero'
    else if (queda === actual) {
      nuevos.cantidad =
        operacion === 'FIJAR' ? 'El stock ya es esa cantidad' : 'Tiene que ser mayor que 0'
    }
    if (!motivo) nuevos.motivo = 'Elegí el motivo'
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
        {(Object.keys(OPERACIONES) as Operacion[]).map((codigo) => (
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
        <div className="grid w-52 content-start gap-1">
          <Label htmlFor={`${id}-cantidad`}>
            {OPERACIONES[operacion].campo} ({UNIDADES[unidadMedida].por})
          </Label>
          <Input
            id={`${id}-cantidad`}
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
          <MensajeCampo error={errores.cantidad} />
        </div>
        <div className="grid content-start gap-1">
          <Label htmlFor={`${id}-motivo`}>Motivo</Label>
          <select
            id={`${id}-motivo`}
            className={ESTILO_SELECT}
            aria-invalid={!!errores.motivo}
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value as Motivo | '')
              cambiar()
            }}
          >
            <option value="">Elegí un motivo</option>
            {Object.entries(MOTIVOS).map(([codigo, nombre]) => (
              <option key={codigo} value={codigo}>
                {nombre}
              </option>
            ))}
          </select>
          <MensajeCampo error={errores.motivo} />
        </div>
        <div className="grid min-w-52 flex-1 content-start gap-1">
          <Label htmlFor={`${id}-observacion`}>Observación (opcional)</Label>
          <Input
            id={`${id}-observacion`}
            autoComplete="off"
            maxLength={LARGO_OBSERVACION}
            value={observacion}
            onChange={(e) => {
              setObservacion(e.target.value)
              cambiar()
            }}
          />
        </div>
      </div>
      <div id={`${id}-resultado`} role="status" className="text-sm">
        <p>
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
