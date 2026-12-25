import type { ComponentProps, ReactNode } from 'react'
import { type UseFormReturn, useWatch } from 'react-hook-form'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { opcionesDe, useCategorias } from '@/lib/categorias'
import { ESTILO_SELECT } from '@/lib/estilos'
import type { ProductoForm } from '@/lib/formulario-producto'
import { leerImporte } from '@/lib/importes'
import { usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import { ALICUOTAS_IVA, CODIGOS_UNIDAD, UNIDADES } from '@/lib/productos'

const GRUPOS = [...new Set(CODIGOS_UNIDAD.map((codigo) => UNIDADES[codigo].grupo))]

type Props = {
  form: UseFormReturn<ProductoForm>
  // Con variantes, el código de barras va en cada una.
  conVariantes: boolean
  ayudaSku: string
  // Por qué no se puede cambiar la unidad de medida, si no se puede.
  unidadFija?: string
  // La que ya tenía: se muestra aunque no esté en la lista.
  categoriaActual?: { id: string; texto: string }
  // El editor de variantes va entre lo obligatorio y lo opcional.
  children?: ReactNode
}

// Los datos de un producto, en el alta y en la edición (HU-02-01, HU-02-04, HU-02-08).
export function CamposProducto({
  form: {
    control,
    register,
    formState: { errors },
  },
  conVariantes,
  ayudaSku,
  unidadFija,
  categoriaActual,
  children,
}: Props) {
  const formato = useFormato()
  const { puede } = usePermisos()
  const categorias = useCategorias()
  const [unidad, precio] = useWatch({ control, name: ['unidadMedida', 'precioVenta'] })
  const { por } = UNIDADES[unidad]
  const importe = leerImporte(precio)
  const opciones = opcionesDe(categorias.data)
  if (categoriaActual && !opciones.some(({ id }) => id === categoriaActual.id)) {
    opciones.push(categoriaActual)
  }

  const campo = (
    nombre: Exclude<
      keyof ProductoForm,
      'unidadMedida' | 'categoriaId' | 'alicuotaIva' | 'descripcion'
    >,
    label: string,
    { ayuda, ...props }: ComponentProps<'input'> & { ayuda?: string } = {},
  ) => (
    <div className="grid content-start gap-2">
      <Label htmlFor={nombre}>{label}</Label>
      <Input
        id={nombre}
        autoComplete="off"
        aria-invalid={!!errors[nombre]}
        {...props}
        {...register(nombre)}
      />
      <MensajeCampo error={errors[nombre]?.message} ayuda={ayuda} />
    </div>
  )

  return (
    <>
      {campo('nombre', 'Nombre', { autoFocus: true })}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid content-start gap-2">
          <Label htmlFor="unidadMedida">Unidad de medida</Label>
          {unidadFija ? (
            <Input
              id="unidadMedida"
              readOnly
              className="bg-muted"
              value={UNIDADES[unidad].nombre}
            />
          ) : (
            <select
              id="unidadMedida"
              className={ESTILO_SELECT}
              aria-invalid={!!errors.unidadMedida}
              {...register('unidadMedida')}
            >
              {GRUPOS.map((grupo) => (
                <optgroup key={grupo} label={grupo}>
                  {CODIGOS_UNIDAD.filter((codigo) => UNIDADES[codigo].grupo === grupo).map(
                    (codigo) => (
                      <option key={codigo} value={codigo}>
                        {UNIDADES[codigo].nombre}
                      </option>
                    ),
                  )}
                </optgroup>
              ))}
            </select>
          )}
          <MensajeCampo
            error={errors.unidadMedida?.message}
            ayuda={
              unidadFija ??
              (unidad === 'UNIDAD'
                ? 'Las cantidades van a ser enteras.'
                : 'Las cantidades van a aceptar hasta 3 decimales.')
            }
          />
        </div>
        {campo('precioVenta', `Precio de venta por ${por}`, {
          inputMode: 'decimal',
          ayuda:
            importe === null
              ? 'Precio final, con IVA incluido.'
              : `${formato.importe(importe)} por ${por}, con IVA incluido.`,
        })}
      </div>

      {children}

      <fieldset className="grid gap-4 border-t pt-4">
        <legend className="sr-only">Datos opcionales</legend>
        <p aria-hidden className="font-medium">
          Datos opcionales
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid content-start gap-2">
            <Label htmlFor="categoriaId">Categoría</Label>
            <select id="categoriaId" className={ESTILO_SELECT} {...register('categoriaId')}>
              <option value="">Sin categoría</option>
              {opciones.map(({ id, texto }) => (
                <option key={id} value={id}>
                  {texto}
                </option>
              ))}
            </select>
            <MensajeCampo
              error={categorias.isError ? 'No pudimos cargar las categorías.' : undefined}
              ayuda={
                categorias.data?.length === 0
                  ? puede('categorias.gestionar')
                    ? 'Todavía no hay ninguna: se crean desde Stock → Categorías.'
                    : 'Todavía no hay ninguna: las crea un administrador.'
                  : undefined
              }
            />
          </div>
          {campo('sku', 'SKU', {
            ayuda: ayudaSku,
          })}
          {!conVariantes &&
            campo('codigoBarras', 'Código de barras', {
              ayuda: 'Escribilo o escanealo con un lector.',
              // El lector termina con Enter: no tiene que guardar el producto.
              onKeyDown: (e) => {
                if (e.key === 'Enter') e.preventDefault()
              },
            })}
          {puede('costos.ver') &&
            campo('precioCosto', `Costo por ${por}`, {
              inputMode: 'decimal',
              ayuda: 'Solo lo ve quien tiene permiso para ver costos.',
            })}
          <div className="grid content-start gap-2">
            <Label htmlFor="alicuotaIva">Alícuota de IVA</Label>
            <select id="alicuotaIva" className={ESTILO_SELECT} {...register('alicuotaIva')}>
              <option value="">Sin indicar</option>
              {ALICUOTAS_IVA.map((alicuota) => (
                <option key={alicuota} value={alicuota}>
                  {alicuota.replace('.', ',')} %
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="descripcion">Descripción</Label>
          <textarea
            id="descripcion"
            rows={3}
            aria-invalid={!!errors.descripcion}
            className="rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm"
            {...register('descripcion')}
          />
          <MensajeCampo error={errors.descripcion?.message} />
        </div>
      </fieldset>
    </>
  )
}
