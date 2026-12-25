import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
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
import { listaDeCodigos, SIN_CODIGOS } from '@/lib/codigos-barras'
import {
  aAlicuota,
  aDatos,
  PRODUCTO_VACIO,
  type ProductoForm,
  productoSchema,
} from '@/lib/formulario-producto'
import { leerImporte } from '@/lib/importes'
import { subirImagen } from '@/lib/imagenes'
import { mensajeDeError } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import {
  campoRechazado,
  formatearCantidad,
  type NuevoProducto,
  precioBajoCosto,
  type ProductoCreado,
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

// Alta de productos (HU-02-01, HU-02-08, HU-02-11, HU-02-17). Al guardar queda lista para
// cargar otro.
export function NuevoProductoPage() {
  const queryClient = useQueryClient()
  const formato = useFormato()
  const listado = useRutaListado()
  const { state } = useLocation()
  // Viene de escanear uno que no existe (HU-02-20).
  const [params, setParams] = useSearchParams()
  const form = useForm<ProductoForm>({
    resolver: zodResolver(productoSchema),
    defaultValues: {
      ...PRODUCTO_VACIO,
      codigosBarras: { lista: [], texto: params.get('codigo')?.trim() ?? '' },
    },
  })
  const { control, handleSubmit, reset, resetField, setError, setFocus } = form
  const [importe, costo] = useWatch({ control, name: ['precioVenta', 'precioCosto'] }).map(
    leerImporte,
  )
  // null = producto simple.
  const [variantes, setVariantes] = useState<Variantes | null>(null)
  const [erroresVariantes, setErroresVariantes] = useState<ErroresVariantes>(SIN_ERRORES)
  const cambiarVariantes = (nuevas: Variantes | null) => {
    setVariantes(nuevas)
    setErroresVariantes(SIN_ERRORES)
    // Deja de verse: no tiene que frenar el alta si quedó mal escrito.
    if (nuevas) resetField('codigosBarras', { defaultValue: SIN_CODIGOS })
  }

  const [imagen, setImagen] = useState<File | null>(null)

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
    onSuccess: (_, { unidadMedida, categoriaId, marca, alicuotaIva }) => {
      // La unidad, la categoría, la marca y el IVA suelen repetirse de un producto al siguiente.
      reset({
        ...PRODUCTO_VACIO,
        unidadMedida,
        categoriaId,
        marca,
        alicuotaIva: aAlicuota(alicuotaIva),
      })
      setImagen(null)
      // Los atributos también; los valores se vuelven a elegir.
      cambiarVariantes(
        variantes && {
          atributos: variantes.atributos.map((a) => atributoVacio(a.nombre)),
          datos: {},
        },
      )
      // El código ya se usó: al recargar no tiene que volver.
      if (params.has('codigo')) setParams({}, { replace: true, state })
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
          <CardTitle>Nuevo producto</CardTitle>
          <CardDescription>
            Queda disponible en toda la empresa, con el mismo precio. El stock se lleva por sucursal
            y arranca en 0.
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
    </div>
  )
}
