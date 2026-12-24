import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { type ComponentProps, useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { EditorVariantes } from '@/components/EditorVariantes'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { opcionesDe, useCategorias } from '@/lib/categorias'
import { ESTILO_SELECT } from '@/lib/estilos'
import { leerImporte } from '@/lib/importes'
import { mensajeDeError, usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import {
  ALICUOTAS_IVA,
  campoRepetido,
  CODIGOS_UNIDAD,
  formatearCantidad,
  type NuevoProducto,
  type ProductoCreado,
  UNIDADES,
  useRutaListado,
} from '@/lib/productos'
import {
  aPedidoVariantes,
  atributoVacio,
  elegidasDe,
  erroresDe,
  type ErroresVariantes,
  nombreVariante,
  SIN_ERRORES,
  type Variantes,
} from '@/lib/variantes'
import { Aviso } from '@/pages/PerfilPage'

const IMPORTE_INVALIDO = 'Ingresá un importe desde 0, por ejemplo 1500 o 1500,50'
const esImporte = (texto: string) => leerImporte(texto) !== null

// Los importes se editan como texto, para aceptar la coma decimal.
const productoSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá el nombre del producto')
    .max(150, 'El nombre no puede superar los 150 caracteres'),
  unidadMedida: z.enum(CODIGOS_UNIDAD),
  precioVenta: z
    .string()
    .trim()
    .min(1, 'Ingresá el precio de venta')
    .refine((texto) => !texto || esImporte(texto), IMPORTE_INVALIDO),
  sku: z.string().trim().max(50, 'El SKU no puede superar los 50 caracteres'),
  codigoBarras: z
    .string()
    .trim()
    .max(50, 'El código de barras no puede superar los 50 caracteres')
    .regex(/^\S*$/, 'El código de barras no puede tener espacios'),
  descripcion: z.string().trim().max(1000, 'La descripción no puede superar los 1000 caracteres'),
  // "" = sin categoría.
  categoriaId: z.string(),
  precioCosto: z
    .string()
    .trim()
    .refine((texto) => !texto || esImporte(texto), IMPORTE_INVALIDO),
  // "" = sin indicar.
  alicuotaIva: z.enum(['', ...ALICUOTAS_IVA]),
})

type ProductoForm = z.infer<typeof productoSchema>

const VACIO: ProductoForm = {
  nombre: '',
  unidadMedida: 'UNIDAD',
  precioVenta: '',
  sku: '',
  codigoBarras: '',
  descripcion: '',
  categoriaId: '',
  precioCosto: '',
  alicuotaIva: '21',
}

const GRUPOS = [...new Set(CODIGOS_UNIDAD.map((codigo) => UNIDADES[codigo].grupo))]

const aPedido = (
  { precioVenta, precioCosto, alicuotaIva, codigoBarras, ...datos }: ProductoForm,
  variantes: Variantes | null,
): NuevoProducto => ({
  ...datos,
  // Con variantes, el código va en cada una.
  codigoBarras: variantes ? '' : codigoBarras,
  variantes: variantes && aPedidoVariantes(variantes),
  precioVenta: leerImporte(precioVenta) ?? 0,
  precioCosto: leerImporte(precioCosto),
  alicuotaIva: alicuotaIva ? Number(alicuotaIva) : null,
})

const textoVariantes = ({ variantes: { length } }: ProductoCreado) =>
  length ? `, con ${length} ${length === 1 ? 'variante' : 'variantes'}` : ''

// Alta de productos (HU-02-01, HU-02-08, HU-02-17). Al guardar queda lista para cargar otro.
export function NuevoProductoPage() {
  const queryClient = useQueryClient()
  const formato = useFormato()
  const listado = useRutaListado()
  const { puede } = usePermisos()
  const categorias = useCategorias()
  const {
    control,
    register,
    handleSubmit,
    reset,
    resetField,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<ProductoForm>({ resolver: zodResolver(productoSchema), defaultValues: VACIO })
  const [unidad, precio] = useWatch({ control, name: ['unidadMedida', 'precioVenta'] })
  const { por } = UNIDADES[unidad]
  const importe = leerImporte(precio)
  // null = producto simple.
  const [variantes, setVariantes] = useState<Variantes | null>(null)
  const [erroresVariantes, setErroresVariantes] = useState<ErroresVariantes>(SIN_ERRORES)
  const cambiarVariantes = (nuevas: Variantes | null) => {
    setVariantes(nuevas)
    setErroresVariantes(SIN_ERRORES)
    // Deja de verse: no tiene que frenar el alta si quedó mal escrito.
    if (nuevas) resetField('codigoBarras')
  }

  const crear = useMutation({
    mutationFn: async (datos: NuevoProducto) =>
      (await api.post<ProductoCreado>('/productos', datos)).data,
    onSuccess: (_, { unidadMedida, categoriaId, alicuotaIva }) => {
      // La unidad, la categoría y el IVA suelen repetirse de un producto al siguiente.
      reset({
        ...VACIO,
        unidadMedida,
        categoriaId,
        alicuotaIva: ALICUOTAS_IVA.find((alicuota) => Number(alicuota) === alicuotaIva) ?? '',
      })
      // Los atributos también; los valores se vuelven a elegir.
      cambiarVariantes(
        variantes && {
          atributos: variantes.atributos.map((a) => atributoVacio(a.nombre)),
          datos: {},
        },
      )
      window.scrollTo({ top: 0 })
      // Con el primer producto se completa un paso y la moneda queda fija.
      void queryClient.invalidateQueries({ queryKey: ['empresa'] })
    },
    onError: (error) => {
      // Puede que la categoría elegida se haya eliminado mientras tanto.
      void queryClient.invalidateQueries({ queryKey: ['categorias'] })
      const repetido = campoRepetido(error)
      if (!repetido) return
      const { campo, combinacion } = repetido
      const message = mensajeDeError(error, 'Ya lo usa otro producto')
      if (variantes && combinacion !== undefined) {
        const fila = nombreVariante(elegidasDe(variantes)[combinacion])
        setErroresVariantes({ filas: { [fila]: { [campo]: message } } })
        return
      }
      setError(campo, { message }, { shouldFocus: true })
    },
  })
  const creado = crear.data
  // Después de reset(), los campos se vuelven a registrar recién al dibujarse.
  useEffect(() => {
    if (creado) setFocus('nombre')
  }, [creado, setFocus])

  const guardar = (datos: ProductoForm) => {
    const errores = variantes && erroresDe(variantes)
    if (errores) setErroresVariantes(errores)
    else crear.mutate(aPedido(datos, variantes))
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
    <div className="mx-auto grid max-w-3xl gap-6 p-6">
      <Link
        to={listado}
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Productos
      </Link>
      {creado && (
        <Aviso>
          {`Creamos ${creado.nombre} (SKU ${creado.sku})${textoVariantes(creado)}. Arranca con ${formatearCantidad(0, creado.unidadMedida)} en stock. Ya podés cargar otro.`}
        </Aviso>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Nuevo producto</CardTitle>
          <CardDescription>
            Queda disponible en toda la empresa, con el mismo precio. El stock se lleva por sucursal
            y arranca en 0.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form noValidate className="grid gap-6" onSubmit={handleSubmit(guardar)}>
            {campo('nombre', 'Nombre', { autoFocus: true })}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid content-start gap-2">
                <Label htmlFor="unidadMedida">Unidad de medida</Label>
                <select id="unidadMedida" className={ESTILO_SELECT} {...register('unidadMedida')}>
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
                <MensajeCampo
                  ayuda={
                    unidad === 'UNIDAD'
                      ? 'Las cantidades van a ser enteras.'
                      : 'Las cantidades van a aceptar hasta 3 decimales.'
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

            <EditorVariantes
              variantes={variantes}
              errores={erroresVariantes}
              precio={importe === null ? undefined : formato.importe(importe)}
              onChange={cambiarVariantes}
            />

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
                    {opcionesDe(categorias.data).map(({ id, texto }) => (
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
                  ayuda: 'Tu código interno. Si lo dejás vacío, generamos uno.',
                })}
                {!variantes &&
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

            {crear.isError && !campoRepetido(crear.error) && (
              <AvisoError
                error={crear.error}
                generico="No pudimos crear el producto. Probá de nuevo en unos minutos."
              />
            )}
            <div className="flex gap-2">
              <Button type="submit" size="lg" disabled={crear.isPending}>
                {crear.isPending ? 'Creando…' : 'Crear producto'}
              </Button>
              <Button variant="ghost" size="lg" asChild>
                <Link to={listado}>Cancelar</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
