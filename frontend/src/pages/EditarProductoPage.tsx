import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { CamposProducto } from '@/components/CamposProducto'
import { EdicionVariantes } from '@/components/EditorVariantes'
import { EditarImagen } from '@/components/ImagenProducto'
import { PierdeLotes } from '@/components/PierdeLotes'
import { PrecioBajoCosto } from '@/components/PrecioBajoCosto'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/api'
import { nombreCompleto, useCategorias } from '@/lib/categorias'
import { aCodigosEditados, listaDeCodigos } from '@/lib/codigos-barras'
import {
  aDatos,
  aFormulario,
  aTextoImporte,
  type ProductoForm,
  productoSchema,
} from '@/lib/formulario-producto'
import { leerImporte } from '@/lib/importes'
import { mensajeDeError, usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import {
  buscarProducto,
  campoRechazado,
  type EstadoListado,
  precioBajoCosto,
  type ProductoEditable,
  UNIDADES,
  useVueltaDeEdicion,
} from '@/lib/productos'
import {
  erroresDeFila,
  type ErroresVariantes,
  type FilaVariante,
  SIN_ERRORES,
} from '@/lib/variantes'

type DatosVariantes = Record<string, FilaVariante>

const aDatosVariantes = ({ variantes }: ProductoEditable): DatosVariantes =>
  Object.fromEntries(
    variantes.map((v) => [
      v.id,
      {
        precioVenta: v.precioPropio ? aTextoImporte(v.precioVenta) : '',
        sku: v.sku,
        codigosBarras: aCodigosEditados(v.codigosBarras),
      },
    ]),
  )

const codigoDe = (error: unknown) =>
  isAxiosError<{ codigo?: string }>(error) ? error.response?.data?.codigo : undefined

type Importe = (valor: string | number) => string

// Lo que se compara para contar qué cambió la otra persona.
const enTextos = (p: ProductoEditable, importe: Importe): [string, string][] => [
  ['Nombre', p.nombre],
  ['Unidad de medida', UNIDADES[p.unidadMedida].nombre],
  ['Precio de venta', importe(p.precioVenta)],
  ['Categoría', p.categoria ? nombreCompleto(p.categoria) : ''],
  ['Marca', p.marca?.nombre ?? ''],
  ['SKU', p.sku],
  ['Códigos de barras', p.codigosBarras.join(', ')],
  ['Costo', p.precioCosto ? importe(p.precioCosto) : ''],
  ['Alícuota de IVA', p.alicuotaIva === null ? '' : `${p.alicuotaIva.replace('.', ',')} %`],
  ['Lotes y vencimiento', p.controlaVencimiento ? 'Los controla' : 'No los controla'],
  ['Descripción', p.descripcion ?? ''],
  ['Estado', p.activo ? 'Activo' : 'Inactivo'],
  ...p.variantes.flatMap((v): [string, string][] => [
    [`Precio de ${v.variante}`, v.precioPropio ? importe(v.precioVenta) : 'el del producto'],
    [`SKU de ${v.variante}`, v.sku],
    [`Códigos de barras de ${v.variante}`, v.codigosBarras.join(', ')],
  ]),
]

function CambioDeOtro({
  abierto,
  actual,
  guardando,
  onGuardar,
  onDescartar,
}: {
  abierto: ProductoEditable
  actual: ProductoEditable
  guardando: boolean
  onGuardar: () => void
  onDescartar: () => void
}) {
  const formato = useFormato()
  const antes = new Map(enTextos(abierto, formato.importe))
  const cambios = enTextos(actual, formato.importe).filter(
    ([campo, valor]) => antes.get(campo) !== valor,
  )
  return (
    <div role="alert" className="grid gap-3 rounded-lg border border-destructive/40 p-4 text-sm">
      <p className="font-medium">
        Otra persona modificó este producto mientras lo editabas. Todavía no guardamos lo tuyo.
      </p>
      {cambios.length > 0 && (
        <div className="grid gap-1">
          <p>Lo que cambió:</p>
          <ul className="list-disc pl-5 wrap-anywhere">
            {cambios.map(([campo, valor]) => (
              <li key={campo}>
                {campo}: {antes.get(campo) || 'sin cargar'} → {valor || 'sin cargar'}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-muted-foreground">
        Si guardás lo tuyo, el producto queda como lo ves en este formulario.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={guardando} onClick={onDescartar}>
          Descartar lo mío y ver el actual
        </Button>
        <Button type="button" variant="destructive" disabled={guardando} onClick={onGuardar}>
          {guardando ? 'Guardando…' : 'Guardar lo mío igual'}
        </Button>
      </div>
    </div>
  )
}

function Formulario({
  producto,
  onVerActual,
}: {
  producto: ProductoEditable
  onVerActual: (actual: ProductoEditable) => void
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const formato = useFormato()
  const vuelta = useVueltaDeEdicion(producto.id)
  const form = useForm<ProductoForm>({
    resolver: zodResolver(productoSchema),
    defaultValues: aFormulario(producto),
  })
  const { control, handleSubmit, setError, setFocus, setValue } = form
  const { puede } = usePermisos()
  const [importe, costo] = useWatch({ control, name: ['precioVenta', 'precioCosto'] }).map(
    leerImporte,
  )
  const [variantes, setVariantes] = useState(() => aDatosVariantes(producto))
  const [erroresVariantes, setErroresVariantes] = useState<ErroresVariantes>(SIN_ERRORES)
  // Cómo quedó después de que lo cambió otra persona.
  const [actual, setActual] = useState<ProductoEditable | null>(null)

  const guardar = useMutation({
    mutationFn: async ({
      datos,
      ...confirmado
    }: {
      datos: ProductoForm
      // Ya se confirmó (HU-02-11).
      aunqueBajoCosto?: boolean
      // Ya se confirmó (HU-02-39).
      aunquePierdaLotes?: boolean
    }) =>
      (
        await api.patch<ProductoEditable>(`/productos/${producto.id}`, {
          ...aDatos(datos),
          // Sin cambios no se manda: si le cambiaron el nombre a la marca, no se crea otra.
          marca: datos.marca === ((actual ?? producto).marca?.nombre ?? '') ? undefined : datos.marca,
          // Sin permiso para verlo no se manda: queda como estaba.
          ...(producto.precioCosto !== undefined && {
            precioCosto: leerImporte(datos.precioCosto),
          }),
          ...(producto.conVariantes
            ? {
                variantes: producto.variantes.map(({ id }) => ({
                  id,
                  ...variantes[id],
                  precioVenta: leerImporte(variantes[id].precioVenta),
                  codigosBarras: listaDeCodigos(variantes[id].codigosBarras),
                })),
              }
            : { codigosBarras: listaDeCodigos(datos.codigosBarras) }),
          actualizadoEn: (actual ?? producto).actualizadoEn,
          ...confirmado,
        })
      ).data,
    onSuccess: ({ nombre }) => {
      void queryClient.invalidateQueries({ queryKey: ['stock'] })
      // Cuántos productos tiene cada una.
      void queryClient.invalidateQueries({ queryKey: ['categorias'] })
      void queryClient.invalidateQueries({ queryKey: ['marcas'] })
      // Al volver, que no muestre por un momento los datos anteriores.
      queryClient.removeQueries({ queryKey: ['productos'] })
      queryClient.removeQueries({ queryKey: ['stock', 'detalle', producto.id] })
      void navigate(vuelta.ruta, {
        state: { ...vuelta.state, guardado: nombre } satisfies EstadoListado,
      })
    },
    onError: async (error) => {
      const codigo = codigoDe(error)
      if (codigo === 'PRODUCTO_CAMBIO') {
        // Si no se puede traer, queda el mensaje del rechazo.
        setActual(await buscarProducto(producto.id).catch(() => null))
        return
      }
      if (codigo?.startsWith('UNIDAD_')) {
        const message = mensajeDeError(error, 'No se puede cambiar la unidad de medida')
        setError('unidadMedida', { message }, { shouldFocus: true })
        return
      }
      // Puede que la categoría elegida se haya eliminado mientras tanto.
      void queryClient.invalidateQueries({ queryKey: ['categorias'] })
      const rechazado = campoRechazado(error)
      if (!rechazado) return
      const { campo, combinacion } = rechazado
      const message = mensajeDeError(error, 'Ya lo usa otro producto')
      if (combinacion === undefined) setError(campo, { message }, { shouldFocus: true })
      else
        setErroresVariantes({
          filas: { [producto.variantes[combinacion].id]: { [campo]: message } },
        })
    },
  })

  const enviar = handleSubmit((datos) => {
    const filas = Object.fromEntries(
      Object.entries(variantes).flatMap(([id, fila]) => {
        const errores = erroresDeFila(fila)
        return errores ? [[id, errores]] : []
      }),
    )
    setErroresVariantes({ filas })
    if (!Object.keys(filas).length) guardar.mutate({ datos })
  })
  const codigoError = codigoDe(guardar.error)
  const bajoCosto = precioBajoCosto(guardar.error)
  const pierdeLotes = codigoError === 'PRODUCTO_CON_LOTES'
  // La confirmación vale para lo que se advirtió: si cambia algo, se controla de nuevo.
  const descartarAviso = () => {
    if (bajoCosto || pierdeLotes) guardar.reset()
  }
  // Los que ya se muestran en su campo o con lo que cambió la otra persona.
  const yaSeMuestra =
    campoRechazado(guardar.error) ||
    bajoCosto ||
    pierdeLotes ||
    codigoError?.startsWith('UNIDAD_') ||
    (codigoError === 'PRODUCTO_CAMBIO' && actual)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="wrap-anywhere">Editar {producto.nombre}</CardTitle>
        <CardDescription>
          Los cambios valen para todas las sucursales. El stock se corrige desde Inventario.
          {!producto.activo && ' Este producto está inactivo.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        <EditarImagen producto={producto} />
        <form
          noValidate
          className="grid gap-6"
          onSubmit={enviar}
          onChange={descartarAviso}
        >
          <CamposProducto
            form={form}
            conVariantes={producto.conVariantes}
            ayudaSku="Tu código interno. Si lo dejás vacío, generamos uno nuevo."
            unidadFija={
              producto.tieneMovimientos
                ? 'No se puede cambiar: el producto ya tiene movimientos de stock.'
                : undefined
            }
            precioFijo={
              puede('precios.editar') ? undefined : 'No tenés permiso para cambiar precios.'
            }
            categoriaActual={
              producto.categoria
                ? { id: producto.categoria.id, texto: nombreCompleto(producto.categoria) }
                : undefined
            }
          >
            {producto.conVariantes && (
              <EdicionVariantes
                variantes={producto.variantes}
                datos={variantes}
                errores={erroresVariantes}
                precio={importe === null ? undefined : formato.importe(importe)}
                costo={costo}
                precioFijo={!puede('precios.editar')}
                onChange={(datos) => {
                  setVariantes(datos)
                  setErroresVariantes(SIN_ERRORES)
                }}
              />
            )}
          </CamposProducto>

          {guardar.isError && !yaSeMuestra && (
            <AvisoError
              error={guardar.error}
              generico="No pudimos guardar los cambios. Probá de nuevo en unos minutos."
            />
          )}
          {bajoCosto ? (
            <PrecioBajoCosto
              variantes={bajoCosto.variantes}
              guardando={guardar.isPending}
              onGuardar={() =>
                guardar.variables && guardar.mutate({ ...guardar.variables, aunqueBajoCosto: true })
              }
              onRevisar={() => {
                guardar.reset()
                setFocus('precioVenta')
              }}
            />
          ) : pierdeLotes ? (
            <PierdeLotes
              mensaje={mensajeDeError(guardar.error, 'El producto tiene lotes con stock')}
              guardando={guardar.isPending}
              onGuardar={() =>
                guardar.variables &&
                guardar.mutate({ ...guardar.variables, aunquePierdaLotes: true })
              }
              onVolver={() => {
                guardar.reset()
                setValue('controlaVencimiento', true)
              }}
            />
          ) : actual ? (
            <CambioDeOtro
              abierto={producto}
              actual={actual}
              guardando={guardar.isPending}
              onGuardar={() => void enviar()}
              onDescartar={() => onVerActual(actual)}
            />
          ) : (
            <div className="flex gap-2">
              <Button type="submit" size="lg" disabled={guardar.isPending}>
                {guardar.isPending ? 'Guardando…' : 'Guardar cambios'}
              </Button>
              <Button variant="ghost" size="lg" asChild>
                <Link to={vuelta.ruta} state={vuelta.state}>
                  Cancelar
                </Link>
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  )
}

// Edición de un producto y de sus variantes (HU-02-04).
export function EditarProductoPage() {
  const { id = '' } = useParams()
  const vuelta = useVueltaDeEdicion(id)
  // Sin esperar la lista, el select no puede mostrar la categoría que ya tiene.
  const categorias = useCategorias()
  const producto = useQuery({
    queryKey: ['producto', id],
    queryFn: () => buscarProducto(id),
    // Siempre el último, y sin cambiarlo mientras se edita: la versión que se abrió es
    // la que permite avisar si lo tocó otra persona.
    gcTime: 0,
    staleTime: Infinity,
  })
  const [actual, setActual] = useState<ProductoEditable | null>(null)
  const abierto = actual?.id === id ? actual : producto.data

  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-6">
      <Link
        to={vuelta.ruta}
        state={vuelta.state}
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> {vuelta.titulo}
      </Link>
      {producto.isError && (
        <p role="alert" className="text-destructive">
          {isAxiosError(producto.error) && producto.error.response?.status === 404
            ? 'No encontramos ese producto.'
            : mensajeDeError(
                producto.error,
                'No pudimos cargar el producto. Probá de nuevo en unos minutos.',
              )}
        </p>
      )}
      {(producto.isPending || categorias.isPending) && !producto.isError && <p>Cargando…</p>}
      {abierto && !categorias.isPending && (
        <Formulario
          key={`${abierto.id} ${abierto.actualizadoEn}`}
          producto={abierto}
          onVerActual={(nuevo) => {
            setActual(nuevo)
            window.scrollTo({ top: 0 })
          }}
        />
      )}
    </div>
  )
}
