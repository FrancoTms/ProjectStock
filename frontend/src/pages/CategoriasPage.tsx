import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import {
  type Categoria,
  type CategoriaForm,
  categoriaSchema,
  opcionesDe,
  type Subcategoria,
  useCategorias,
} from '@/lib/categorias'
import { ESTILO_SELECT } from '@/lib/estilos'
import { mensajeDeError } from '@/lib/permisos'

type Aviso = { tipo: 'ok' | 'error'; texto: string }

const cuantos = (cantidad: number, singular: string, plural: string) =>
  `${cantidad} ${cantidad === 1 ? singular : plural}`

const textoProductos = (cantidad: number) => cuantos(cantidad, 'producto', 'productos')

// Alta y edición usan el mismo formulario.
function FormCategoria({
  inicial,
  principales,
  prefijo,
  textoBoton,
  ocupado,
  tieneSubcategorias = false,
  onGuardar,
  onCancelar,
}: {
  inicial: CategoriaForm
  // Dentro de cuáles puede ir.
  principales: Categoria[]
  prefijo: string
  textoBoton: string
  ocupado: boolean
  tieneSubcategorias?: boolean
  onGuardar: (datos: CategoriaForm, limpiarNombre: () => void) => void
  onCancelar?: () => void
}) {
  const {
    register,
    handleSubmit,
    resetField,
    setFocus,
    formState: { errors },
  } = useForm<CategoriaForm>({ resolver: zodResolver(categoriaSchema), defaultValues: inicial })
  // La categoría principal queda elegida, para cargar varias seguidas.
  const limpiarNombre = () => {
    resetField('nombre')
    setFocus('nombre')
  }

  return (
    <form
      noValidate
      className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-start"
      onSubmit={handleSubmit((datos) => onGuardar(datos, limpiarNombre))}
    >
      <div className="grid gap-1">
        <Label htmlFor={`${prefijo}-nombre`}>Nombre</Label>
        <Input
          id={`${prefijo}-nombre`}
          autoComplete="off"
          aria-invalid={!!errors.nombre}
          {...register('nombre')}
        />
        <MensajeCampo error={errors.nombre?.message} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`${prefijo}-padre`}>Dentro de</Label>
        {tieneSubcategorias ? (
          <p id={`${prefijo}-padre`} className="text-sm text-muted-foreground">
            Tiene subcategorías: para ponerla dentro de otra, primero reasignalas.
          </p>
        ) : (
          <select
            id={`${prefijo}-padre`}
            className={ESTILO_SELECT}
            {...register('categoriaPadreId')}
          >
            <option value="">Ninguna: es principal</option>
            {principales.map(({ id, nombre }) => (
              <option key={id} value={id}>
                {nombre}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="flex gap-2 sm:pt-5">
        <Button type="submit" disabled={ocupado}>
          {ocupado ? 'Guardando…' : textoBoton}
        </Button>
        {onCancelar && (
          <Button type="button" variant="ghost" onClick={onCancelar}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
  )
}

// Con productos, primero hay que elegir a qué categoría pasan. Con subcategorías
// no se puede: se reasignan una por una, desde Editar.
function Eliminar({
  categoria,
  subcategorias,
  categorias,
  ocupado,
  onEliminar,
  onCancelar,
}: {
  categoria: Subcategoria
  subcategorias: number
  categorias: Categoria[]
  ocupado: boolean
  onEliminar: (destinoId?: string) => void
  onCancelar: () => void
}) {
  const [destino, setDestino] = useState('')
  const { id, nombre, productos } = categoria
  const opciones = opcionesDe(categorias).filter((opcion) => opcion.id !== id)
  const idSelect = `destino-${id}`

  if (subcategorias) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted p-3 text-sm">
        <p>
          {nombre} tiene {cuantos(subcategorias, 'subcategoría', 'subcategorías')}. Antes de
          eliminarla, pasalas a otra categoría desde Editar o eliminalas.
        </p>
        <Button size="sm" variant="ghost" onClick={onCancelar}>
          Entendido
        </Button>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg bg-muted p-3 text-sm">
      {!productos && <p className="self-center">¿Eliminar {nombre}? No tiene productos.</p>}
      {productos > 0 && !opciones.length && (
        <p>
          {nombre} tiene {textoProductos(productos)}. Creá otra categoría para pasarlos ahí antes de
          eliminarla.
        </p>
      )}
      {productos > 0 && opciones.length > 0 && (
        <div className="grid gap-2">
          <Label htmlFor={idSelect}>
            {nombre} tiene {textoProductos(productos)}. ¿A qué categoría{' '}
            {productos === 1 ? 'pasa' : 'pasan'}?
          </Label>
          <select
            id={idSelect}
            className={ESTILO_SELECT}
            value={destino}
            onChange={(e) => setDestino(e.target.value)}
          >
            <option value="">Elegí una categoría</option>
            {opciones.map((opcion) => (
              <option key={opcion.id} value={opcion.id}>
                {opcion.texto}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="flex gap-1">
        {(!productos || opciones.length > 0) && (
          <Button
            size="sm"
            variant="destructive"
            disabled={ocupado || (productos > 0 && !destino)}
            onClick={() => onEliminar(destino || undefined)}
          >
            {productos ? 'Pasar y eliminar' : 'Sí, eliminar'}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </div>
  )
}

// Categorías y subcategorías de productos (HU-02-06).
export function CategoriasPage() {
  const queryClient = useQueryClient()
  const lista = useCategorias()
  const [aviso, setAviso] = useState<Aviso | null>(null)
  // La fila abierta: una sola a la vez.
  const [abierta, setAbierta] = useState<{ id: string; para: 'editar' | 'eliminar' } | null>(null)
  const abrir = (id: string, para: 'editar' | 'eliminar') => {
    setAviso(null)
    setAbierta(abierta?.id === id && abierta.para === para ? null : { id, para })
  }

  const refrescar = () => {
    // El listado de productos muestra el nombre y se filtra por categoría.
    void queryClient.invalidateQueries({ queryKey: ['productos'] })
    return queryClient.invalidateQueries({ queryKey: ['categorias'] })
  }
  const error = (e: unknown, generico: string) =>
    setAviso({ tipo: 'error', texto: mensajeDeError(e, generico) })

  const crear = useMutation({
    mutationFn: async (datos: CategoriaForm) =>
      (await api.post<{ nombre: string }>('/categorias', datos)).data,
    onMutate: () => setAviso(null),
    onError: (e) => error(e, 'No pudimos crear la categoría. Probá de nuevo en unos minutos.'),
    onSettled: refrescar,
  })
  const editar = useMutation({
    mutationFn: async ({ id, datos }: { id: string; datos: CategoriaForm }) =>
      (await api.patch<{ nombre: string }>(`/categorias/${id}`, datos)).data,
    onMutate: () => setAviso(null),
    onSuccess: ({ nombre }) => {
      setAbierta(null)
      setAviso({ tipo: 'ok', texto: `Guardamos los cambios de ${nombre}.` })
    },
    onError: (e) => error(e, 'No pudimos guardar los cambios. Probá de nuevo en unos minutos.'),
    onSettled: refrescar,
  })
  const eliminar = useMutation({
    mutationFn: async ({ id, destinoId }: { id: string; nombre: string; destinoId?: string }) => {
      const movidos = destinoId
        ? (
            await api.post<{ movidos: number }>(`/categorias/${id}/mover-productos`, {
              destinoId,
            })
          ).data.movidos
        : 0
      await api.delete(`/categorias/${id}`)
      return movidos
    },
    onMutate: () => setAviso(null),
    onSuccess: (movidos, { nombre }) => {
      setAbierta(null)
      const pasaron = movidos
        ? ` ${textoProductos(movidos)} ${movidos === 1 ? 'pasó' : 'pasaron'} a la que elegiste.`
        : ''
      setAviso({ tipo: 'ok', texto: `Eliminamos ${nombre}.${pasaron}` })
    },
    onError: (e) => error(e, 'No pudimos eliminar la categoría. Probá de nuevo en unos minutos.'),
    onSettled: refrescar,
  })

  const categorias = lista.data ?? []

  const fila = (categoria: Subcategoria, padreId = '', subcategorias = 0) => {
    const { id, nombre, productos } = categoria
    const para = abierta?.id === id ? abierta.para : null
    return (
      <div className={`grid gap-2 border-t py-2 ${padreId ? 'ml-5' : ''}`}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="min-w-0 flex-1 basis-24">
            <span className={`wrap-anywhere ${padreId ? '' : 'font-medium'}`}>{nombre}</span>{' '}
            {productos > 0 ? (
              <Link
                to={`/productos?categoria=${id}&estado=todos`}
                className="text-sm whitespace-nowrap text-muted-foreground underline-offset-4 hover:underline"
              >
                {textoProductos(productos)}
              </Link>
            ) : (
              <span className="text-sm whitespace-nowrap text-muted-foreground">Sin productos</span>
            )}
          </p>
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Editar ${nombre}`}
              aria-expanded={para === 'editar'}
              onClick={() => abrir(id, 'editar')}
            >
              Editar
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-label={`Eliminar ${nombre}`}
              aria-expanded={para === 'eliminar'}
              onClick={() => abrir(id, 'eliminar')}
            >
              Eliminar
            </Button>
          </div>
        </div>
        {para === 'editar' && (
          <FormCategoria
            inicial={{ nombre, categoriaPadreId: padreId }}
            principales={categorias.filter((c) => c.id !== id)}
            prefijo={`editar-${id}`}
            textoBoton="Guardar"
            ocupado={editar.isPending}
            tieneSubcategorias={subcategorias > 0}
            onGuardar={(datos) => editar.mutate({ id, datos })}
            onCancelar={() => setAbierta(null)}
          />
        )}
        {para === 'eliminar' && (
          <Eliminar
            categoria={categoria}
            subcategorias={subcategorias}
            categorias={categorias}
            ocupado={eliminar.isPending}
            onEliminar={(destinoId) => eliminar.mutate({ id, nombre, destinoId })}
            onCancelar={() => setAbierta(null)}
          />
        )}
      </div>
    )
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-6">
      <h1 className="text-xl font-medium">Categorías</h1>
      {lista.isPending && <p>Cargando…</p>}
      {lista.isError && (
        <p role="alert" className="text-destructive">
          {mensajeDeError(lista.error, 'No pudimos cargar las categorías.')}
        </p>
      )}
      {lista.data && (
        <Card>
          <CardHeader>
            <CardTitle>Grupos de productos</CardTitle>
            <CardDescription>
              Sirven para encontrar y analizar los productos por grupo. Cada categoría puede tener
              subcategorías: por ejemplo, Remeras dentro de Ropa.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {aviso && (
              <p
                role={aviso.tipo === 'ok' ? 'status' : 'alert'}
                className={aviso.tipo === 'ok' ? 'text-muted-foreground' : 'text-destructive'}
              >
                {aviso.texto}
              </p>
            )}
            <FormCategoria
              inicial={{ nombre: '', categoriaPadreId: '' }}
              principales={categorias}
              prefijo="nueva"
              textoBoton="Crear categoría"
              ocupado={crear.isPending}
              onGuardar={(datos, limpiarNombre) =>
                crear.mutate(datos, {
                  onSuccess: ({ nombre }) => {
                    limpiarNombre()
                    setAviso({ tipo: 'ok', texto: `Creamos ${nombre}.` })
                  },
                })
              }
            />
            {categorias.length === 0 ? (
              <p className="border-t pt-4 text-muted-foreground">
                Todavía no hay categorías. Creá la primera para empezar a agrupar tus productos.
              </p>
            ) : (
              <ul>
                {categorias.map((categoria) => (
                  <li key={categoria.id}>
                    {fila(categoria, '', categoria.subcategorias.length)}
                    {categoria.subcategorias.length > 0 && (
                      <ul aria-label={`Subcategorías de ${categoria.nombre}`}>
                        {categoria.subcategorias.map((sub) => (
                          <li key={sub.id}>{fila(sub, categoria.id)}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
