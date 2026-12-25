import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type ChangeEvent, Fragment, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import {
  type Permiso,
  type Rol,
  conRequeridos,
  noSuperaA,
  nombreDeRolRepetido,
  sinDependientes,
  useCatalogoPermisos,
  usePermisos,
} from '@/lib/permisos'

const rolSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá el nombre del rol')
    .max(50, 'El nombre no puede superar los 50 caracteres'),
  descripcion: z.string().trim().max(150, 'La descripción no puede superar los 150 caracteres'),
  permisos: z.array(z.string()).min(1, 'Elegí al menos un permiso'),
})

type RolForm = z.infer<typeof rolSchema>

const VACIO: RolForm = { nombre: '', descripcion: '', permisos: [] }

// Alta y edición. De un rol de sistema solo se cambian los permisos.
function FormRol({
  rol,
  catalogo,
  propios,
  onListo,
}: {
  rol?: Rol
  catalogo: Permiso[]
  propios: string[]
  onListo: (texto?: string) => void
}) {
  const queryClient = useQueryClient()
  const prefijo = `rol-${rol?.id ?? 'nuevo'}`
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors, isDirty, isSubmitted },
  } = useForm<RolForm>({
    resolver: zodResolver(rolSchema),
    defaultValues: rol
      ? { nombre: rol.nombre, descripcion: rol.descripcion ?? '', permisos: rol.permisos }
      : VACIO,
  })
  const guardar = useMutation({
    mutationFn: async (form: RolForm) => {
      // Uno guardado antes puede no tener los que necesitan los suyos.
      const datos = { ...form, permisos: conRequeridos(catalogo, form.permisos) }
      if (!rol) return (await api.post<Rol>('/roles', datos)).data
      const cambios = rol.esSistema ? { permisos: datos.permisos } : datos
      return (await api.patch<Rol>(`/roles/${rol.id}`, cambios)).data
    },
    onSuccess: (guardado) => {
      // Los usuarios y las invitaciones muestran el nombre del rol.
      for (const clave of ['roles', 'usuarios', 'invitaciones']) {
        void queryClient.invalidateQueries({ queryKey: [clave] })
      }
      onListo(
        rol
          ? `Guardamos los cambios del rol ${guardado.nombre}.`
          : `Creamos el rol ${guardado.nombre}. Ya podés asignarlo.`,
      )
    },
    onError: (error) => {
      if (nombreDeRolRepetido(error)) {
        setError('nombre', { message: 'Ya hay un rol con ese nombre' }, { shouldFocus: true })
      }
    },
  })
  const modulos = [...new Set(catalogo.map((p) => p.modulo))]
  const nombreDe = (codigo: string) => catalogo.find((p) => p.codigo === codigo)?.descripcion
  const alCambiar = (codigo: string, marcado: boolean) => {
    const elegidos = getValues('permisos')
    setValue(
      'permisos',
      marcado ? conRequeridos(catalogo, elegidos) : sinDependientes(catalogo, elegidos, codigo),
      { shouldDirty: true, shouldValidate: isSubmitted },
    )
  }

  return (
    <form
      noValidate
      aria-label={rol ? `Editar el rol ${rol.nombre}` : 'Rol nuevo'}
      className="grid gap-4 rounded-lg border p-4"
      onSubmit={handleSubmit((datos) => guardar.mutate(datos))}
    >
      {rol?.esSistema ? (
        <p className="font-medium">Permisos del rol {rol.nombre}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid content-start gap-1">
            <Label htmlFor={`${prefijo}-nombre`}>Nombre</Label>
            <Input
              id={`${prefijo}-nombre`}
              autoComplete="off"
              aria-invalid={!!errors.nombre}
              {...register('nombre')}
            />
            <MensajeCampo error={errors.nombre?.message} />
          </div>
          <div className="grid content-start gap-1">
            <Label htmlFor={`${prefijo}-descripcion`}>Descripción (opcional)</Label>
            <Input
              id={`${prefijo}-descripcion`}
              autoComplete="off"
              aria-invalid={!!errors.descripcion}
              {...register('descripcion')}
            />
            <MensajeCampo error={errors.descripcion?.message} />
          </div>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {modulos.map((modulo) => (
          <fieldset key={modulo} className="grid content-start gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">{modulo}</legend>
            {catalogo
              .filter((permiso) => permiso.modulo === modulo)
              .map(({ codigo, descripcion, requiere = [] }) => {
                // Nadie puede dar un permiso que no tiene.
                const ajeno = !propios.includes(codigo)
                const faltaOtro = requiere.some((r) => !propios.includes(r))
                return (
                  <label
                    key={codigo}
                    className={`flex items-start gap-2 text-sm ${ajeno || faltaOtro ? 'text-muted-foreground' : ''}`}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      value={codigo}
                      disabled={ajeno || faltaOtro}
                      {...register('permisos', {
                        onChange: (e: ChangeEvent<HTMLInputElement>) =>
                          alCambiar(e.target.value, e.target.checked),
                      })}
                    />
                    <span>
                      {descripcion}
                      {ajeno && ' (tu rol no lo tiene)'}
                      {requiere.length > 0 && (
                        <span className="block text-xs text-muted-foreground">
                          Necesita: {requiere.map(nombreDe).join(' y ')}
                        </span>
                      )}
                    </span>
                  </label>
                )
              })}
          </fieldset>
        ))}
      </div>
      <MensajeCampo error={errors.permisos?.message} />
      {!rol?.esSistema && (
        <p className="text-sm text-muted-foreground">
          Quien tenga este rol trabaja solo en las sucursales que le asignes.
        </p>
      )}
      {guardar.isError && !nombreDeRolRepetido(guardar.error) && (
        <AvisoError error={guardar.error} generico="No pudimos guardar el rol." />
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={guardar.isPending || (!!rol && !isDirty)}>
          {guardar.isPending ? 'Guardando…' : rol ? 'Guardar' : 'Crear rol'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => onListo()}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}

// Crear, editar y eliminar roles (HU-01-17). El backend vuelve a controlar todo.
export function GestionRoles({ roles }: { roles: Rol[] }) {
  const queryClient = useQueryClient()
  const { data: mios } = usePermisos()
  const catalogo = useCatalogoPermisos()
  // El id del rol que se edita, o 'nuevo'.
  const [abierto, setAbierto] = useState<string | null>(null)
  const [porEliminar, setPorEliminar] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const eliminar = useMutation({
    mutationFn: (rol: Rol) => api.delete(`/roles/${rol.id}`),
    onMutate: () => setAviso(null),
    onSuccess: (_, rol) => setAviso(`Eliminamos el rol ${rol.nombre}.`),
    onSettled: () => {
      setPorEliminar(null)
      void queryClient.invalidateQueries({ queryKey: ['invitaciones'] })
      return queryClient.invalidateQueries({ queryKey: ['roles'] })
    },
  })
  if (!mios || !catalogo.data) return null

  const funciones = mios.plan?.funciones ?? []
  const personalizados = funciones.includes('ROLES_PERSONALIZADOS')
  // En Intermedio se eligen los permisos de la cuenta de empleado.
  const editable = (rol: Rol) =>
    rol.clave !== 'DUENO' &&
    rol.id !== mios.rol?.id &&
    noSuperaA(mios.permisos)(rol) &&
    (personalizados || (rol.clave === 'EMPLEADO' && funciones.includes('PERMISOS_EMPLEADO')))

  const abrir = (que: string) => {
    setAbierto(que)
    setAviso(null)
    setPorEliminar(null)
    eliminar.reset()
  }
  const cerrar = (texto?: string) => {
    setAbierto(null)
    if (texto) setAviso(texto)
  }

  return (
    <div className="grid gap-4">
      {aviso && (
        <p role="status" className="text-muted-foreground">
          {aviso}
        </p>
      )}
      {eliminar.isError && (
        <AvisoError error={eliminar.error} generico="No pudimos eliminar el rol." />
      )}
      {!personalizados ? (
        <p className="text-muted-foreground">
          Tu plan{mios.plan ? ` ${mios.plan.nombre}` : ''} no incluye los roles personalizados.{' '}
          <Link to="/planes" className="underline">
            Ver planes
          </Link>
        </p>
      ) : abierto === 'nuevo' ? (
        <FormRol catalogo={catalogo.data} propios={mios.permisos} onListo={cerrar} />
      ) : (
        <Button className="justify-self-start" onClick={() => abrir('nuevo')}>
          Crear rol
        </Button>
      )}
      <ul>
        {roles.map((rol) => (
          <Fragment key={rol.id}>
            <li className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
              <div>
                <span className="font-medium">{rol.nombre}</span>
                <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  {rol.esSistema ? 'De sistema' : 'Personalizado'}
                </span>
                {rol.descripcion && (
                  <span className="block text-sm text-muted-foreground">{rol.descripcion}</span>
                )}
              </div>
              {editable(rol) &&
                (porEliminar === rol.id ? (
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={eliminar.isPending}
                      onClick={() => eliminar.mutate(rol)}
                    >
                      Sí, eliminar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setPorEliminar(null)}>
                      Cancelar
                    </Button>
                  </div>
                ) : (
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Editar el rol ${rol.nombre}`}
                      onClick={() => abrir(rol.id)}
                    >
                      {rol.esSistema ? 'Editar permisos' : 'Editar'}
                    </Button>
                    {!rol.esSistema && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Eliminar el rol ${rol.nombre}`}
                        onClick={() => {
                          setPorEliminar(rol.id)
                          eliminar.reset()
                        }}
                      >
                        Eliminar
                      </Button>
                    )}
                  </div>
                ))}
            </li>
            {abierto === rol.id && (
              <li className="pb-4">
                <FormRol
                  rol={rol}
                  catalogo={catalogo.data}
                  propios={mios.permisos}
                  onListo={cerrar}
                />
              </li>
            )}
          </Fragment>
        ))}
      </ul>
    </div>
  )
}
