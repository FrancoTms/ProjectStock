import { type ComponentProps, type ReactNode, useState } from 'react'
import { useController, type UseFormReturn, useWatch } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { CampoMarca } from '@/components/CampoMarca'
import { CodigosBarras } from '@/components/CodigosBarras'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { opcionesDe, useCategorias } from '@/lib/categorias'
import { ESTILO_SELECT } from '@/lib/estilos'
import { aTextoImporte, type ProductoForm } from '@/lib/formulario-producto'
import { leerImporte } from '@/lib/importes'
import { usePermisos } from '@/lib/permisos'
import {
  aTextoMargen,
  leerMargen,
  margenDe,
  porcentaje,
  precioConMargen,
} from '@/lib/precios'
import { useFormato } from '@/lib/preferencias'
import { ALICUOTAS_IVA, CODIGOS_UNIDAD, UNIDADES } from '@/lib/productos'

const GRUPOS = [...new Set(CODIGOS_UNIDAD.map((codigo) => UNIDADES[codigo].grupo))]

type Props = {
  form: UseFormReturn<ProductoForm>
  // Con variantes, los códigos de barras van en cada una.
  conVariantes: boolean
  ayudaSku: string
  // Por qué no se puede cambiar la unidad de medida, si no se puede.
  unidadFija?: string
  // Por qué no se puede cambiar el precio, si no se puede.
  precioFijo?: string
  // La que ya tenía: se muestra aunque no esté en la lista.
  categoriaActual?: { id: string; texto: string }
  // El editor de variantes va entre lo obligatorio y lo opcional.
  children?: ReactNode
}

// Los datos de un producto, en el alta y en la edición (HU-02-01, HU-02-04, HU-02-07,
// HU-02-08, HU-02-11, HU-02-19).
export function CamposProducto({
  form: {
    control,
    register,
    getValues,
    setValue,
    formState: { errors, isSubmitted },
  },
  conVariantes,
  ayudaSku,
  unidadFija,
  precioFijo,
  categoriaActual,
  children,
}: Props) {
  const formato = useFormato()
  const { puede, data: mios } = usePermisos()
  const categorias = useCategorias()
  const [unidad, precio, textoCosto, alicuota, marca, controlaVencimiento] = useWatch({
    control,
    name: [
      'unidadMedida',
      'precioVenta',
      'precioCosto',
      'alicuotaIva',
      'marca',
      'controlaVencimiento',
    ],
  })
  const { field: codigos, fieldState: estadoCodigos } = useController({
    control,
    name: 'codigosBarras',
  })
  const { por } = UNIDADES[unidad]
  const importe = leerImporte(precio)
  const costo = leerImporte(textoCosto)
  const verCostos = puede('costos.ver')
  const conControl = mios?.plan?.funciones.includes('CONTROL_INVENTARIO') ?? false
  const conIva = `con IVA incluido${alicuota && ` (${porcentaje(alicuota)})`}`

  // Lo último que se escribió manda: al cambiar el costo, se recalcula lo otro.
  const [mandaElMargen, setMandaElMargen] = useState(false)
  const recalcular = (cambio: 'precioCosto' | 'margen' | 'precioVenta') => {
    if (cambio !== 'precioCosto') setMandaElMargen(cambio === 'margen')
    const actual = getValues()
    const base = leerImporte(actual.precioCosto)
    const margen = leerMargen(actual.margen)
    const calculado = { shouldDirty: true, shouldValidate: isSubmitted }
    if (cambio === 'margen' || (cambio === 'precioCosto' && mandaElMargen && margen !== null)) {
      // Mientras falte uno de los dos, queda el precio que estaba.
      if (!base || margen === null) return
      setValue('precioVenta', aTextoImporte(String(precioConMargen(base, margen))), calculado)
      return
    }
    const venta = leerImporte(actual.precioVenta)
    setValue('margen', aTextoMargen(venta === null ? null : margenDe(venta, base)), calculado)
  }
  const opciones = opcionesDe(categorias.data)
  if (categoriaActual && !opciones.some(({ id }) => id === categoriaActual.id)) {
    opciones.push(categoriaActual)
  }

  const campo = (
    nombre: Exclude<
      keyof ProductoForm,
      | 'unidadMedida'
      | 'categoriaId'
      | 'marca'
      | 'alicuotaIva'
      | 'descripcion'
      | 'codigosBarras'
      | 'controlaVencimiento'
    >,
    label: string,
    {
      ayuda,
      alCambiar,
      ...props
    }: ComponentProps<'input'> & { ayuda?: string; alCambiar?: () => void } = {},
  ) => (
    <div className="grid content-start gap-2">
      <Label htmlFor={nombre}>{label}</Label>
      <Input
        id={nombre}
        autoComplete="off"
        aria-invalid={!!errors[nombre]}
        {...props}
        {...register(nombre, { onChange: alCambiar })}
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
      </div>

      <fieldset className="grid gap-4 border-t pt-4">
        <legend className="sr-only">Precio</legend>
        <p aria-hidden className="font-medium">
          Precio por {por}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {verCostos && (
            <>
              {campo('precioCosto', 'Costo (opcional)', {
                inputMode: 'decimal',
                alCambiar: () => recalcular('precioCosto'),
                ayuda: 'Lo que pagás, con IVA incluido. Solo lo ve quien tiene permiso.',
              })}
              {campo('margen', 'Margen sobre el costo (%)', {
                inputMode: 'text',
                readOnly: !!precioFijo,
                className: precioFijo && 'bg-muted',
                alCambiar: () => recalcular('margen'),
                ayuda: costo
                  ? precioFijo
                    ? undefined
                    : 'Si lo cambiás, calculamos el precio de venta.'
                  : 'Se calcula cuando cargás el costo.',
              })}
            </>
          )}
          <div className="grid content-start gap-2">
            {campo('precioVenta', 'Precio de venta', {
              inputMode: 'decimal',
              readOnly: !!precioFijo,
              className: precioFijo && 'bg-muted',
              alCambiar: () => recalcular('precioVenta'),
              ayuda: [
                importe === null
                  ? `Precio final, ${conIva}.`
                  : `${formato.importe(importe)} por ${por}, ${conIva}.`,
                precioFijo,
              ]
                .filter(Boolean)
                .join(' '),
            })}
            {verCostos && importe !== null && costo !== null && importe < costo && (
              <p role="status" className="text-sm text-amber-900">
                Queda por debajo del costo.
              </p>
            )}
          </div>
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
      </fieldset>

      {children}

      {mios && (
        <div className="grid gap-1 border-t pt-4">
          <label className="flex w-fit items-center gap-2 font-medium">
            <input
              type="checkbox"
              // Si ya lo lleva, se puede dejar de llevar con cualquier plan.
              disabled={!conControl && !controlaVencimiento}
              {...register('controlaVencimiento')}
            />
            Controlar lotes y vencimiento
          </label>
          <p className="text-sm text-muted-foreground">
            {conControl ? (
              'Al ingresar stock te pedimos el lote y la fecha de vencimiento, y al sacar sale primero el que vence antes.'
            ) : (
              <>
                Tu plan{mios.plan ? ` ${mios.plan.nombre}` : ''} no incluye el control de
                vencimientos.{' '}
                {mios.rol?.esAdministrador && (
                  <Link to="/planes" className="underline">
                    Ver planes
                  </Link>
                )}
              </>
            )}
          </p>
        </div>
      )}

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
          <CampoMarca
            valor={marca}
            error={errors.marca?.message}
            registro={register('marca')}
          />
          {campo('sku', 'SKU', {
            ayuda: ayudaSku,
          })}
          {!conVariantes && (
            <div className="grid content-start gap-2">
              <Label htmlFor="codigosBarras">Códigos de barras</Label>
              <CodigosBarras
                id="codigosBarras"
                ref={codigos.ref}
                codigos={codigos.value}
                error={estadoCodigos.error?.message}
                ayuda="Escribilo o escanealo con un lector. Para cargar más de uno, apretá Enter después de cada uno."
                onCambiar={codigos.onChange}
              />
            </div>
          )}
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
