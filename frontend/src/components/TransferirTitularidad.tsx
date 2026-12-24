import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { type UsuarioDeEmpresa, usePermisos, useUsuarios } from '@/lib/permisos'
import { useUsuarioActual } from '@/lib/usuario'

const nombreDe = (usuario: UsuarioDeEmpresa) =>
  [usuario.nombre, usuario.apellido].filter(Boolean).join(' ')

// El Dueño le pasa la empresa a otro usuario y queda como Administrador (HU-01-32).
export function TransferirTitularidad() {
  const { data: permisos } = usePermisos()
  // Al terminar deja de ser Dueño: el resultado se sigue mostrando igual.
  const [nuevoDueno, setNuevoDueno] = useState<string | null>(null)

  if (!nuevoDueno && permisos?.rol?.clave !== 'DUENO') return null
  const incluida = permisos?.plan?.funciones.includes('CUENTAS_INDIVIDUALES')

  return (
    <Card>
      <CardHeader>
        <CardTitle>Transferir titularidad</CardTitle>
        <CardDescription>
          Dejá la empresa a cargo de otra persona. No se pierde ningún dato.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {nuevoDueno ? (
          <p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">
            {nuevoDueno} ahora es Dueño de la empresa y tu cuenta quedó como Administrador. Les
            avisamos por correo a los dos.
          </p>
        ) : incluida ? (
          <Formulario onListo={setNuevoDueno} />
        ) : (
          <p className="text-muted-foreground">
            Para transferirla, la otra persona necesita una cuenta propia y tu plan
            {permisos?.plan ? ` ${permisos.plan.nombre}` : ''} no las incluye.{' '}
            <Link to="/planes" className="underline">
              Ver planes
            </Link>
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function Formulario({ onListo }: { onListo: (nuevoDueno: string) => void }) {
  const queryClient = useQueryClient()
  const yo = useUsuarioActual()
  const usuarios = useUsuarios()
  const [elegidoId, setElegidoId] = useState('')
  const [password, setPassword] = useState('')
  const candidatos = (usuarios.data ?? []).filter(
    (usuario) => usuario.activo && !usuario.esCompartida && usuario.id !== yo.data?.id,
  )
  const elegido = candidatos.find((usuario) => usuario.id === elegidoId)

  const transferir = useMutation({
    mutationFn: (usuario: UsuarioDeEmpresa) =>
      api.post(`/usuarios/${usuario.id}/titularidad`, { password }),
    onSuccess: (_, usuario) => {
      onListo(nombreDe(usuario))
      // Cambiaron los permisos propios: el menú y las pantallas se actualizan.
      void queryClient.invalidateQueries()
    },
  })
  const enviar = (evento: FormEvent) => {
    evento.preventDefault()
    if (elegido) transferir.mutate(elegido)
  }

  if (usuarios.isPending || yo.isPending) return <p>Cargando…</p>
  if (usuarios.isError || yo.isError) {
    return <p role="alert">No pudimos cargar los usuarios. Probá recargar la página.</p>
  }
  if (!candidatos.length) {
    return (
      <p className="text-muted-foreground">
        Todavía no hay otra persona activa en tu empresa.{' '}
        <Link to="/usuarios" className="underline">
          Sumar usuarios
        </Link>
      </p>
    )
  }

  return (
    <form noValidate className="grid gap-4" onSubmit={enviar}>
      <div className="grid gap-2">
        <Label htmlFor="titularidad-usuario">Nuevo Dueño</Label>
        <select
          id="titularidad-usuario"
          className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
          value={elegidoId}
          onChange={(evento) => {
            setElegidoId(evento.target.value)
            transferir.reset()
          }}
        >
          <option value="">Elegí a una persona</option>
          {candidatos.map((usuario) => (
            <option key={usuario.id} value={usuario.id}>
              {nombreDe(usuario)} ({usuario.email})
            </option>
          ))}
        </select>
      </div>
      {elegido && (
        <>
          <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
            {nombreDe(elegido)} va a tener todos los permisos, incluido el plan, y vos vas a quedar
            como Administrador. Después no vas a poder deshacerlo: solo {nombreDe(elegido)} puede
            devolverte la titularidad.
          </p>
          <div className="grid gap-2">
            <Label htmlFor="titularidad-password">Tu contraseña actual</Label>
            <Input
              id="titularidad-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(evento) => setPassword(evento.target.value)}
            />
          </div>
        </>
      )}
      {transferir.isError && (
        <AvisoError
          error={transferir.error}
          generico="No pudimos transferir la titularidad. Probá de nuevo en unos minutos."
        />
      )}
      <div>
        <Button
          type="submit"
          variant="destructive"
          disabled={!elegido || !password || transferir.isPending}
        >
          {transferir.isPending ? 'Transfiriendo…' : 'Transferir titularidad'}
        </Button>
      </div>
    </form>
  )
}
