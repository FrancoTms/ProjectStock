import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { ArrowLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { CamposProducto } from '@/components/CamposProducto'
import { EditorVariantes } from '@/components/EditorVariantes'
import { ImagenNueva } from '@/components/ImagenProducto'
import { PrecioBajoCosto } from '@/components/PrecioBajoCosto'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/api'
import { nombreCompleto, useCategorias } from '@/lib/categorias'
import { listaDeCodigos, SIN_CODIGOS } from '@/lib/codigos-barras'
import {
  aAlicuota,
  aDatos,
  aDuplicado,
  aVariantesDuplicadas,
  PRODUCTO_VACIO,
  type ProductoForm,
  productoSchema,
} from '@/lib/formulario-producto'
import { leerImporte } from '@/lib/importes'
import { bajarImagen, subirImagen } from '@/lib/imagenes'
import { mensajeDeError, usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import {
  buscarProducto,
  campoRechazado,
  formatearCantidad,
  type NuevoProducto,
  precioBajoCosto,
  type ProductoCreado,
  type ProductoEditable,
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

const aPedido = (datos: ProductoForm, variantes: Variantes | null): NuevoProducto => ({
  ...aDatos(datos),
  precioCosto: leerImporte(datos.precioCosto),
  // Con variantes, los códigos van en cada una.
  codigosBarras: variantes ? [] : listaDeCodigos(datos.codigosBarras),
  variantes: variantes && aPedidoVariantes(variantes),
})

const textoVariantes = ({ variantes: { length } }: ProductoCreado) =>
  length ? `, con ${length} ${length === 1 ? 'variante' : 'variantes'}` : ''

// El producto que se duplica. imagen: null = no tiene o no se pudo traer.
type Original = { producto: ProductoEditable; imagen: File | null }

// Alta de productos (HU-02-01, HU-02-08, HU-02-11, HU-02-17). Al guardar queda lista para
// cargar otro.
function Formulario({ original }: { original?: Original }) {
  const queryClient = useQueryClient()
  const formato = useFormato()
  const listado = useRutaListado()
  const { state } = useLocation()
  // Viene de escanear uno que no existe (HU-02-20).
  const [params, setParams] = useSearchParams()
  const { data: mios } = usePermisos()
  const form = useForm<ProductoForm>({
    resolver: zodResolver(productoSchema),
    defaultValues: original
      ? {
          ...aDuplicado(original.producto),
          // Si el plan ya no lo incluye, no se podría guardar.
          controlaVencimiento:
            original.producto.controlaVencimiento &&
            !!mios?.plan?.funciones.includes('CONTROL_INVENTARIO'),
        }
      : {
          ...PRODUCTO_VACIO,
          codigosBarras: { lista: [], texto: params.get('codigo')?.trim() ?? '' },
        },
  })
  const { control, handleSubmit, reset, resetField, setError, setFocus } = form
  const [importe, costo] = useWatch({ control, name: ['precioVenta', 'precioCosto'] }).map(
    leerImporte,
  )
  // null = producto simple.
  const [variantes, setVariantes] = useState<Variantes | null>(() =>
    // Si el plan ya no las incluye, no se podrían guardar.
    original && mios?.plan?.funciones.includes('PRODUCTOS_AVANZADOS')
      ? aVariantesDuplicadas(original.producto)
      : null,
  )
  const [erroresVariantes, setErroresVariantes] = useState<ErroresVariantes>(SIN_ERRORES)
  const cambiarVariantes = (nuevas: Variantes | null) => {
    setVariantes(nuevas)
    setErroresVariantes(SIN_ERRORES)
    // Deja de verse: no tiene que frenar el alta si quedó mal escrito.
    if (nuevas) resetField('codigosBarras', { defaultValue: SIN_CODIGOS })
  }

  const [imagen, setImagen] = useState<File | null>(original?.imagen ?? null)

  const crear = useMutation({
    mutationFn: async (datos: NuevoProducto) => {
      const { data } = await api.post<ProductoCreado>('/productos', datos)
      // Si falla la imagen, el producto ya está creado: se avisa aparte.
      const errorImagen = imagen
        ? await subirImagen(data.id, imagen).then(
            () => null,
            (error: unknown) =>
              mensajeDeError(error, 'No pudimos guardar la imagen'),
          )
        : null
      return { ...data, errorImagen }
    },
    onSuccess: (_, { unidadMedida, categoriaId, marca, alicuotaIva, controlaVencimiento }) => {
      // La unidad, la categoría, la marca, el IVA y el control de vencimiento suelen repetirse de un producto al siguiente.
      reset({
        ...PRODUCTO_VACIO,
        unidadMedida,
        categoriaId,
        marca,
        alicuotaIva: aAlicuota(alicuotaIva),
        controlaVencimiento,
      })
      setImagen(null)
      // Los atributos también; los valores se vuelven a elegir.
      cambiarVariantes(
        variantes && {
          atributos: variantes.atributos.map((a) => atributoVacio(a.nombre)),
          datos: {},
        },
      )
      // El código o el duplicado ya se usó: al recargar no tiene que volver.
      if (params.size) setParams({}, { replace: true, state })
      window.scrollTo({ top: 0 })
      // Con el primer producto se completa un paso y la moneda queda fija.
      void queryClient.invalidateQueries({ queryKey: ['empresa'] })
      // Puede haber creado una.
      void queryClient.invalidateQueries({ queryKey: ['marcas'] })
    },
    onError: (error) => {
      // Puede que la categoría elegida se haya eliminado mientras tanto.
      void queryClient.invalidateQueries({ queryKey: ['categorias'] })
      const rechazado = campoRechazado(error)
      if (!rechazado) return
      const { campo, combinacion } = rechazado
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
  const duplicado = creado ? undefined : original?.producto
  const bajoCosto = precioBajoCosto(crear.error)
  // La confirmación vale para lo que se advirtió: si cambia algo, se controla de nuevo.
  const descartarAviso = () => {
    if (bajoCosto) crear.reset()
  }
  // Después de reset(), los campos se vuelven a registrar recién al dibujarse.
  useEffect(() => {
    if (creado) setFocus('nombre')
  }, [creado, setFocus])

  const guardar = (datos: ProductoForm) => {
    const errores = variantes && erroresDe(variantes)
    if (errores) setErroresVariantes(errores)
    else crear.mutate(aPedido(datos, variantes))
  }

  return (
    <>
      {creado && (
        <Aviso>
          {`Creamos ${creado.nombre} (SKU ${creado.sku})${textoVariantes(creado)}. Arranca con ${formatearCantidad(0, creado.unidadMedida)} en stock. Ya podés cargar otro.`}
        </Aviso>
      )}
      {creado?.errorImagen && (
        <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900">
          Quedó sin imagen: {creado.errorImagen}.{' '}
          <Link to={`/productos/${creado.id}/editar`} className="underline">
            Agregarla desde la edición
          </Link>
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="wrap-anywhere">
            {duplicado ? `Duplicar ${duplicado.nombre}` : 'Nuevo producto'}
          </CardTitle>
          <CardDescription>
            {duplicado
              ? 'Copiamos sus datos, sin el SKU, los códigos de barras ni el stock. Cambiá lo que haga falta: el producto nuevo se crea cuando guardás.'
              : 'Queda disponible en toda la empresa, con el mismo precio. El stock se lleva por sucursal y arranca en 0.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            noValidate
            className="grid gap-6"
            onSubmit={handleSubmit(guardar)}
            onChange={descartarAviso}
          >
            <CamposProducto
              form={form}
              conVariantes={!!variantes}
              ayudaSku="Tu código interno. Si lo dejás vacío, generamos uno."
              categoriaActual={
                duplicado?.categoria
                  ? { id: duplicado.categoria.id, texto: nombreCompleto(duplicado.categoria) }
                  : undefined
              }
            >
              <EditorVariantes
                variantes={variantes}
                errores={erroresVariantes}
                precio={importe === null ? undefined : formato.importe(importe)}
                costo={costo}
                onChange={(nuevas) => {
                  cambiarVariantes(nuevas)
                  descartarAviso()
                }}
              />
            </CamposProducto>
            <ImagenNueva archivo={imagen} onCambiar={setImagen} />

            {crear.isError && !campoRechazado(crear.error) && !bajoCosto && (
              <AvisoError
                error={crear.error}
                generico="No pudimos crear el producto. Probá de nuevo en unos minutos."
              />
            )}
            {bajoCosto ? (
              <PrecioBajoCosto
                variantes={bajoCosto.variantes}
                guardando={crear.isPending}
                onGuardar={() =>
                  crear.variables && crear.mutate({ ...crear.variables, aunqueBajoCosto: true })
                }
                onRevisar={() => {
                  crear.reset()
                  setFocus('precioVenta')
                }}
              />
            ) : (
              <div className="flex gap-2">
                <Button type="submit" size="lg" disabled={crear.isPending}>
                  {crear.isPending ? 'Creando…' : 'Crear producto'}
                </Button>
                <Button variant="ghost" size="lg" asChild>
                  <Link to={listado}>Cancelar</Link>
                </Button>
              </div>
            )}
          </form>
        </CardContent>
      </Card>
    </>
  )
}

// Duplicar (HU-02-14): el alta, con los datos de otro. No se guarda nada hasta crearlo.
function Duplicar({ id }: { id: string }) {
  // Sin esperarlas, los select y las variantes no pueden arrancar con lo copiado.
  const categorias = useCategorias()
  const permisos = usePermisos()
  const original = useQuery({
    queryKey: ['producto', id, 'duplicar'],
    queryFn: async (): Promise<Original> => {
      const producto = await buscarProducto(id)
      return {
        producto,
        // Sin la imagen se puede duplicar igual.
        imagen: producto.imagen ? await bajarImagen(id).catch(() => null) : null,
      }
    },
    // Siempre lo último, y sin cambiarlo mientras se completa el alta.
    gcTime: 0,
    staleTime: Infinity,
  })
  if (original.isError) {
    return (
      <p role="alert" className="text-destructive">
        {isAxiosError(original.error) && original.error.response?.status === 404
          ? 'No encontramos el producto que querés duplicar.'
          : mensajeDeError(
              original.error,
              'No pudimos cargar el producto. Probá de nuevo en unos minutos.',
            )}
      </p>
    )
  }
  if (!original.data || categorias.isPending || permisos.isPending) return <p>Cargando…</p>
  return <Formulario original={original.data} />
}

export function NuevoProductoPage() {
  const listado = useRutaListado()
  const [params] = useSearchParams()
  const pedido = params.get('duplicar')
  // Al crearlo sale de la dirección, pero la pantalla sigue siendo la misma.
  const [duplicar, setDuplicar] = useState(pedido)
  if (pedido && pedido !== duplicar) setDuplicar(pedido)

  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-6">
      <Link
        to={listado}
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Productos
      </Link>
      {duplicar ? <Duplicar key={duplicar} id={duplicar} /> : <Formulario />}
    </div>
  )
}
