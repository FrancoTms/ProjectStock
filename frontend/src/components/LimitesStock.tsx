import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { mensajeDeError } from '@/lib/permisos'
import { aTextoCantidad, leerCantidad, UNIDADES } from '@/lib/productos'
import type { ProductoEnStock } from '@/lib/stock'

export type ProductoElegido = Pick<
  ProductoEnStock,
  'id' | 'nombre' | 'variante' | 'unidadMedida'
>

type Limites = { minimo: string | null; maximo: string | null }

type Pedido = {
  productoIds: string[]
  sucursalIds: string[]
  // Sin el campo, queda como está; null lo quita.
  minimo?: number | null
  maximo?: number | null
}

// Stock mínimo y máximo (HU-02-35). Con `actuales` edita los de un producto en una
// sucursal: vaciar un campo lo quita. Sin ellos aplica los mismos valores a todos los
// elegidos, y lo que queda vacío no cambia.
export function LimitesStock({
  productos,
  sucursales,
  elegidasAlAbrir = sucursales.map((s) => s.id),
  actuales,
  onGuardado,
  onCancelar,
}: {
  productos: ProductoElegido[]
  // En las que puede operar. Con una sola no se pregunta.
  sucursales: { id: string; nombre: string }[]
  elegidasAlAbrir?: string[]
  actuales?: Limites
  onGuardado: () => void
  onCancelar: () => void
}) {
  const id = useId()
  const queryClient = useQueryClient()
  const [minimo, setMinimo] = useState(aTextoCantidad(actuales?.minimo))
  const [maximo, setMaximo] = useState(aTextoCantidad(actuales?.maximo))
  const [elegidas, setElegidas] = useState(elegidasAlAbrir)
  const [errores, setErrores] = useState<{
    minimo?: string
    maximo?: string
    sucursales?: string
  }>({})
  const unidades = [...new Set(productos.map((p) => p.unidadMedida))]
  const unidad = unidades.length === 1 ? ` (${UNIDADES[unidades[0]].por})` : ''

  const guardar = useMutation({
    mutationFn: (pedido: Pedido) => api.put('/stock/limites', pedido),
    onSuccess: async () => {
      // El listado de productos se filtra por estos niveles.
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
      onGuardado()
    },
  })

  const enviar = () => {
    const nuevos: typeof errores = {}
    const leer = (campo: 'minimo' | 'maximo', texto: string) => {
      if (!texto.trim()) return actuales ? null : undefined
      const cantidad = leerCantidad(texto)
      if (cantidad === null) {
        nuevos[campo] = 'Ingresá un número desde 0, con hasta 3 decimales'
      } else if (unidades.includes('UNIDAD') && !Number.isInteger(cantidad)) {
        nuevos[campo] =
          unidades.length > 1
            ? 'Elegiste productos que van por unidad: tiene que ser un número entero'
            : 'Va por unidad: tiene que ser un número entero'
      }
      return cantidad
    }
    const pedido = {
      productoIds: productos.map((p) => p.id),
      sucursalIds: elegidas,
      minimo: leer('minimo', minimo),
      maximo: leer('maximo', maximo),
    }
    if (pedido.minimo === undefined && pedido.maximo === undefined) {
      nuevos.minimo = 'Ingresá el mínimo, el máximo o los dos'
    } else if (
      typeof pedido.minimo === 'number' &&
      typeof pedido.maximo === 'number' &&
      pedido.maximo < pedido.minimo
    ) {
      nuevos.maximo ??= 'No puede ser menor que el mínimo'
    }
    if (!elegidas.length) nuevos.sucursales = 'Elegí al menos una sucursal'
    setErrores(nuevos)
    if (!Object.keys(nuevos).length) guardar.mutate(pedido)
  }

  const campo = (
    nombre: 'minimo' | 'maximo',
    etiqueta: string,
    valor: string,
    onCambiar: (texto: string) => void,
  ) => (
    <div className="grid w-40 content-start gap-1">
      <Label htmlFor={`${id}-${nombre}`}>
        {etiqueta}
        {unidad}
      </Label>
      <Input
        id={`${id}-${nombre}`}
        inputMode="decimal"
        autoComplete="off"
        // Al abrirlo se escribe directo.
        autoFocus={nombre === 'minimo'}
        placeholder={actuales ? 'Sin definir' : 'No cambia'}
        aria-invalid={!!errores[nombre]}
        value={valor}
        onChange={(e) => {
          onCambiar(e.target.value)
          setErrores({})
        }}
      />
      <MensajeCampo error={errores[nombre]} />
    </div>
  )

  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        enviar()
      }}
    >
      <div className="flex flex-wrap gap-3">
        {campo('minimo', 'Mínimo', minimo, setMinimo)}
        {campo('maximo', 'Máximo', maximo, setMaximo)}
      </div>
      {!actuales && (
        <p className="text-sm text-muted-foreground">
          Lo que dejes vacío no cambia.
          {unidades.length > 1 && ' Cada producto lo toma en su propia unidad de medida.'}
        </p>
      )}
      {!actuales && sucursales.length > 1 && (
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
          <legend className="mb-1 text-sm font-medium">Sucursales</legend>
          {sucursales.map((sucursal) => (
            <label key={sucursal.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={elegidas.includes(sucursal.id)}
                onChange={(e) =>
                  setElegidas(
                    e.target.checked
                      ? [...elegidas, sucursal.id]
                      : elegidas.filter((elegida) => elegida !== sucursal.id),
                  )
                }
              />
              {sucursal.nombre}
            </label>
          ))}
          <div className="w-full">
            <MensajeCampo error={errores.sucursales} />
          </div>
        </fieldset>
      )}
      {guardar.isError && (
        <p role="alert" className="text-sm text-destructive">
          {mensajeDeError(
            guardar.error,
            'No pudimos guardar los cambios. Probá de nuevo en unos minutos.',
          )}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={guardar.isPending}>
          {guardar.isPending ? 'Guardando…' : actuales ? 'Guardar' : 'Aplicar'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}
