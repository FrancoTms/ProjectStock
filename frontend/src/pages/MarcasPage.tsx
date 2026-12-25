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
import { type Marca, type MarcaForm, marcaSchema, useMarcas } from '@/lib/marcas'
import { mensajeDeError } from '@/lib/permisos'

type Aviso = { tipo: 'ok' | 'error'; texto: string }

const textoProductos = (cantidad: number) =>
  `${cantidad} ${cantidad === 1 ? 'producto' : 'productos'}`

const rutaProductos = (id: string) => `/productos?marca=${id}&estado=todos`

function FormNombre({
  marca: { id, nombre },
  ocupado,
  onGuardar,
  onCancelar,
}: {
  marca: Marca
  ocupado: boolean
  onGuardar: (datos: MarcaForm) => void
  onCancelar: () => void
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<MarcaForm>({ resolver: zodResolver(marcaSchema), defaultValues: { nombre } })
  const campo = `nombre-${id}`
  return (
    <form
      noValidate
      className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start"
      onSubmit={handleSubmit(onGuardar)}
    >
      <div className="grid gap-1">
        <Label htmlFor={campo}>Nombre</Label>
        <Input
          id={campo}
          autoFocus
          autoComplete="off"
          aria-invalid={!!errors.nombre}
          {...register('nombre')}
        />
        <MensajeCampo error={errors.nombre?.message} />
      </div>
      <div className="flex gap-2 sm:pt-5">
        <Button type="submit" disabled={ocupado}>
          {ocupado ? 'Guardando…' : 'Guardar'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}

// Con productos no se puede: primero hay que cambiarles la marca.
function Eliminar({
  marca: { id, nombre, productos },
  ocupado,
  onEliminar,
  onCancelar,
}: {
  marca: Marca
  ocupado: boolean
  onEliminar: () => void
  onCancelar: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted p-3 text-sm">
      {productos ? (
        <p>
          {nombre} tiene {textoProductos(productos)}. Antes de eliminarla,{' '}
          <Link to={rutaProductos(id)} className="underline underline-offset-4">
            {productos === 1 ? 'cambiale la marca' : 'cambiales la marca'}
          </Link>
          .
        </p>
      ) : (
        <p>¿Eliminar {nombre}? No tiene productos.</p>
      )}
      <div className="flex gap-1">
        {!productos && (
          <Button size="sm" variant="destructive" disabled={ocupado} onClick={onEliminar}>
            Sí, eliminar
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onCancelar}>
          {productos ? 'Entendido' : 'Cancelar'}
        </Button>
      </div>
    </div>
  )
}

// Marcas de productos (HU-02-07). Se crean al cargar o editar un producto; acá se
// corrigen y se eliminan.
export function MarcasPage() {
  const queryClient = useQueryClient()
  const marcas = useMarcas()
  const [aviso, setAviso] = useState<Aviso | null>(null)
  // La fila abierta: una sola a la vez.
  const [abierta, setAbierta] = useState<{ id: string; para: 'editar' | 'eliminar' } | null>(null)
  const abrir = (id: string, para: 'editar' | 'eliminar') => {
    setAviso(null)
    setAbierta(abierta?.id === id && abierta.para === para ? null : { id, para })
  }

  const refrescar = () => {
    // El listado y el detalle de los productos muestran el nombre.
    void queryClient.invalidateQueries({ queryKey: ['productos'] })
    void queryClient.invalidateQueries({ queryKey: ['stock', 'detalle'] })
    return queryClient.invalidateQueries({ queryKey: ['marcas'] })
  }
  const error = (e: unknown, generico: string) =>
    setAviso({ tipo: 'error', texto: mensajeDeError(e, generico) })

  const editar = useMutation({
    mutationFn: async ({ id, datos }: { id: string; datos: MarcaForm }) =>
      (await api.patch<{ nombre: string }>(`/marcas/${id}`, datos)).data,
    onMutate: () => setAviso(null),
    onSuccess: ({ nombre }) => {
      setAbierta(null)
      setAviso({ tipo: 'ok', texto: `Guardamos los cambios de ${nombre}.` })
    },
    onError: (e) => error(e, 'No pudimos guardar los cambios. Probá de nuevo en unos minutos.'),
    onSettled: refrescar,
  })
  const eliminar = useMutation({
    mutationFn: ({ id }: Marca) => api.delete(`/marcas/${id}`),
    onMutate: () => setAviso(null),
    onSuccess: (_, { nombre }) => {
      setAbierta(null)
      setAviso({ tipo: 'ok', texto: `Eliminamos ${nombre}.` })
    },
    onError: (e) => error(e, 'No pudimos eliminar la marca. Probá de nuevo en unos minutos.'),
    onSettled: refrescar,
  })

  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-6">
      <h1 className="text-xl font-medium">Marcas</h1>
      {marcas.isPending && <p>Cargando…</p>}
      {marcas.isError && (
        <p role="alert" className="text-destructive">
          {mensajeDeError(marcas.error, 'No pudimos cargar las marcas.')}
        </p>
      )}
      {marcas.data && (
        <Card>
          <CardHeader>
            <CardTitle>Marcas de tus productos</CardTitle>
            <CardDescription>
              Se crean solas al escribirlas en un producto. Acá podés corregir el nombre, que cambia
              en todos sus productos, o eliminar las que ya no uses.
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
            {marcas.data.length === 0 ? (
              <p className="border-t pt-4 text-muted-foreground">
                Todavía no hay marcas. Escribí la primera al{' '}
                <Link to="/productos/nuevo" className="underline underline-offset-4">
                  cargar un producto
                </Link>
                .
              </p>
            ) : (
              <ul>
                {marcas.data.map((marca) => {
                  const { id, nombre, productos } = marca
                  const para = abierta?.id === id ? abierta.para : null
                  return (
                    <li key={id} className="grid gap-2 border-t py-2">
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                        <p className="min-w-0 flex-1 basis-24">
                          <span className="font-medium wrap-anywhere">{nombre}</span>{' '}
                          {productos > 0 ? (
                            <Link
                              to={rutaProductos(id)}
                              className="text-sm whitespace-nowrap text-muted-foreground underline-offset-4 hover:underline"
                            >
                              {textoProductos(productos)}
                            </Link>
                          ) : (
                            <span className="text-sm whitespace-nowrap text-muted-foreground">
                              Sin productos
                            </span>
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
                        <FormNombre
                          marca={marca}
                          ocupado={editar.isPending}
                          onGuardar={(datos) => editar.mutate({ id, datos })}
                          onCancelar={() => setAbierta(null)}
                        />
                      )}
                      {para === 'eliminar' && (
                        <Eliminar
                          marca={marca}
                          ocupado={eliminar.isPending}
                          onEliminar={() => eliminar.mutate(marca)}
                          onCancelar={() => setAbierta(null)}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
