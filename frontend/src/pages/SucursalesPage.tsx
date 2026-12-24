import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { esRechazoDelPlan, mensajeDeError } from '@/lib/permisos'
import { type Sucursal, type SucursalConEstado, useSucursales } from '@/lib/sucursales'

const sucursalSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá el nombre de la sucursal')
    .max(100, 'El nombre no puede superar los 100 caracteres'),
  direccion: z.string().trim().max(200, 'La dirección no puede superar los 200 caracteres'),
  telefono: z
    .string()
    .trim()
    .refine(
      (telefono) => !telefono || /^\+?[\d\s()-]{6,30}$/.test(telefono),
      'El teléfono solo puede tener números, espacios, +, - y paréntesis',
    ),
})

type SucursalForm = z.infer<typeof sucursalSchema>

type Aviso = { tipo: 'ok' | 'error'; texto: string; plan?: boolean; usuarios?: boolean }

const VACIO: SucursalForm = { nombre: '', direccion: '', telefono: '' }

const aFormulario = (sucursal: Sucursal): SucursalForm => ({
  nombre: sucursal.nombre,
  direccion: sucursal.direccion ?? '',
  telefono: sucursal.telefono ?? '',
})

// Alta y edición usan el mismo formulario. Lo vacío se manda vacío: se borra.
function FormSucursal({
  inicial,
  prefijo,
  textoBoton,
  ocupado,
  onGuardar,
  onCancelar,
}: {
  inicial: SucursalForm
  prefijo: string
  textoBoton: string
  ocupado: boolean
  onGuardar: (datos: SucursalForm, reset: () => void) => void
  onCancelar?: () => void
}) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<SucursalForm>({ resolver: zodResolver(sucursalSchema), defaultValues: inicial })

  const campo = (nombre: keyof SucursalForm, label: string, extra = {}) => (
    <div className="grid gap-1">
      <Label htmlFor={`${prefijo}-${nombre}`}>{label}</Label>
      <Input
        id={`${prefijo}-${nombre}`}
        aria-invalid={!!errors[nombre]}
        {...extra}
        {...register(nombre)}
      />
      {errors[nombre] && <p className="text-sm text-destructive">{errors[nombre].message}</p>}
    </div>
  )

  return (
    <form
      noValidate
      className="grid gap-3 sm:grid-cols-[1fr_1fr_12rem_auto] sm:items-start"
      onSubmit={handleSubmit((datos) => onGuardar(datos, () => reset(VACIO)))}
    >
      {campo('nombre', 'Nombre')}
      {campo('direccion', 'Dirección (opcional)', { autoComplete: 'street-address' })}
      {campo('telefono', 'Teléfono (opcional)', { type: 'tel' })}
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

export function SucursalesPage() {
  const queryClient = useQueryClient()
  const lista = useSucursales()
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [editando, setEditando] = useState<string | null>(null)
  const [porDesactivar, setPorDesactivar] = useState<string | null>(null)

  // También refresca el selector de la barra superior.
  const refrescar = () => queryClient.invalidateQueries({ queryKey: ['sucursales'] })

  const error = (e: unknown, generico: string) =>
    setAviso({ tipo: 'error', texto: mensajeDeError(e, generico), plan: esRechazoDelPlan(e) })

  const crear = useMutation({
    mutationFn: async (datos: SucursalForm) => (await api.post<Sucursal>('/sucursales', datos)).data,
    onMutate: () => setAviso(null),
    onError: (e) => error(e, 'No pudimos crear la sucursal. Probá de nuevo en unos minutos.'),
  })
  const editar = useMutation({
    mutationFn: async ({ id, datos }: { id: string; datos: SucursalForm }) =>
      (await api.patch<Sucursal>(`/sucursales/${id}`, datos)).data,
    onMutate: () => setAviso(null),
    onSuccess: (sucursal) => {
      setEditando(null)
      setAviso({ tipo: 'ok', texto: `Guardamos los cambios de ${sucursal.nombre}.` })
      void queryClient.invalidateQueries({ queryKey: ['sucursales'] })
    },
    onError: (e) => error(e, 'No pudimos guardar los cambios. Probá de nuevo en unos minutos.'),
  })

  const cambiarEstado = useMutation({
    mutationFn: async ({ id, activa }: Sucursal) =>
      (await api.patch<SucursalConEstado>(`/sucursales/${id}/estado`, { activa: !activa })).data,
    onMutate: () => setAviso(null),
    onSuccess: ({ nombre, activa, soloConsulta, usuariosSinSucursal: sin }) => {
      if (activa) {
        setAviso({
          tipo: 'ok',
          texto: soloConsulta
            ? `Reactivamos ${nombre}, solo para consulta: tu plan no la incluye.`
            : `Reactivamos ${nombre}.`,
        })
      } else {
        const quedan =
          sin === 1
            ? ' 1 usuario trabajaba solo ahí y quedó sin sucursal: asignale otra.'
            : ` ${sin} usuarios trabajaban solo ahí y quedaron sin sucursal: asignales otra.`
        setAviso({
          tipo: 'ok',
          texto: `Desactivamos ${nombre}. Su historial sigue disponible.${sin ? quedan : ''}`,
          usuarios: sin > 0,
        })
      }
      void queryClient.invalidateQueries({ queryKey: ['usuarios'] })
    },
    onError: (e) => error(e, 'No pudimos cambiar el estado. Probá de nuevo en unos minutos.'),
    onSettled: () => {
      setPorDesactivar(null)
      return refrescar()
    },
  })
  const hacerPrincipal = useMutation({
    mutationFn: async ({ id }: Sucursal) =>
      (await api.put<Sucursal>(`/sucursales/${id}/principal`)).data,
    onMutate: () => setAviso(null),
    onSuccess: ({ nombre }) =>
      setAviso({ tipo: 'ok', texto: `${nombre} es ahora la sucursal principal.` }),
    onError: (e) => error(e, 'No pudimos cambiar la principal. Probá de nuevo en unos minutos.'),
    onSettled: refrescar,
  })
  const ocupado = cambiarEstado.isPending || hacerPrincipal.isPending

  const datos = lista.data
  const activas = datos?.sucursales.filter((s) => s.activa).length ?? 0
  const llegoAlMaximo = datos?.maximo != null && activas >= datos.maximo

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <h1 className="text-xl font-medium">Sucursales</h1>
      {lista.isPending && <p>Cargando…</p>}
      {lista.isError && (
        <p role="alert">{mensajeDeError(lista.error, 'No pudimos cargar las sucursales.')}</p>
      )}
      {datos && (
        <Card>
          <CardHeader>
            <CardTitle>Locales de tu empresa</CardTitle>
            <CardDescription>
              Cada sucursal tiene su propio stock y sus operaciones. Cambiar sus datos no afecta el
              historial. Para desactivar la principal, primero elegí otra como principal.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {aviso && (
              <p
                role={aviso.tipo === 'ok' ? 'status' : 'alert'}
                className={aviso.tipo === 'ok' ? 'text-muted-foreground' : 'text-destructive'}
              >
                {aviso.texto}
                {aviso.plan && (
                  <>
                    {' '}
                    <Link to="/planes" className="underline">
                      Ver planes
                    </Link>
                  </>
                )}
                {aviso.usuarios && (
                  <>
                    {' '}
                    <Link to="/usuarios" className="underline">
                      Ir a Usuarios
                    </Link>
                  </>
                )}
              </p>
            )}
            {llegoAlMaximo ? (
              <p className="text-muted-foreground">
                Tu plan {datos.plan} incluye{' '}
                {datos.maximo === 1 ? 'solo la sucursal principal' : `hasta ${datos.maximo} sucursales`}
                . Para sumar otras hace falta un plan superior.{' '}
                <Link to="/planes" className="underline">
                  Ver planes
                </Link>
              </p>
            ) : (
              <FormSucursal
                inicial={VACIO}
                prefijo="nueva"
                textoBoton="Crear sucursal"
                ocupado={crear.isPending}
                onGuardar={(form, limpiar) =>
                  crear.mutate(form, {
                    onSuccess: (sucursal) => {
                      limpiar()
                      setAviso({ tipo: 'ok', texto: `Creamos la sucursal ${sucursal.nombre}.` })
                      void queryClient.invalidateQueries({ queryKey: ['sucursales'] })
                    },
                  })
                }
              />
            )}
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-2 font-normal">Nombre</th>
                  <th className="py-2 font-normal">Dirección</th>
                  <th className="py-2 font-normal">Teléfono</th>
                  <th className="py-2 font-normal">Estado</th>
                  <th className="py-2 font-normal">Usuarios</th>
                  <th className="py-2 font-normal">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {datos.sucursales.map((sucursal) => (
                  <Fragment key={sucursal.id}>
                    <tr className="border-t">
                      <td className="py-2">
                        {sucursal.nombre}
                        {sucursal.esPrincipal && (
                          <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                            Principal
                          </span>
                        )}
                      </td>
                      <td className="py-2">{sucursal.direccion ?? '—'}</td>
                      <td className="py-2">{sucursal.telefono ?? '—'}</td>
                      <td className="py-2">
                        {!sucursal.activa
                          ? 'Inactiva'
                          : sucursal.soloConsulta
                            ? 'Solo consulta (fuera del plan)'
                            : 'Activa'}
                      </td>
                      <td className="py-2">{sucursal.usuarios}</td>
                      <td className="py-2 text-right">
                        <div className="flex flex-wrap justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Editar ${sucursal.nombre}`}
                            onClick={() =>
                              setEditando(editando === sucursal.id ? null : sucursal.id)
                            }
                          >
                            Editar
                          </Button>
                          {sucursal.activa && !sucursal.soloConsulta && !sucursal.esPrincipal && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Hacer principal ${sucursal.nombre}`}
                              disabled={ocupado}
                              onClick={() => hacerPrincipal.mutate(sucursal)}
                            >
                              Hacer principal
                            </Button>
                          )}
                          {!sucursal.esPrincipal && (
                            <Button
                              size="sm"
                              variant="outline"
                              aria-label={`${sucursal.activa ? 'Desactivar' : 'Reactivar'} ${sucursal.nombre}`}
                              disabled={ocupado}
                              onClick={() =>
                                sucursal.activa
                                  ? setPorDesactivar(sucursal.id)
                                  : cambiarEstado.mutate(sucursal)
                              }
                            >
                              {sucursal.activa ? 'Desactivar' : 'Reactivar'}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {porDesactivar === sucursal.id && (
                      <tr>
                        <td colSpan={6} className="pb-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted p-3">
                            <p>
                              ¿Desactivar {sucursal.nombre}? Nadie va a poder operar ahí, pero se
                              conserva el historial y la podés reactivar.
                            </p>
                            <div className="flex gap-1">
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={ocupado}
                                onClick={() => cambiarEstado.mutate(sucursal)}
                              >
                                Sí, desactivar
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setPorDesactivar(null)}
                              >
                                Cancelar
                              </Button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                    {editando === sucursal.id && (
                      <tr>
                        <td colSpan={6} className="pb-4">
                          <FormSucursal
                            inicial={aFormulario(sucursal)}
                            prefijo={`editar-${sucursal.id}`}
                            textoBoton="Guardar"
                            ocupado={editar.isPending}
                            onGuardar={(form) => editar.mutate({ id: sucursal.id, datos: form })}
                            onCancelar={() => setEditando(null)}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
