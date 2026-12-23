import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AvisoError } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/api'
import { useFormato } from '@/lib/preferencias'
import { useUsuarioActual } from '@/lib/usuario'

type Sesion = {
  id: string
  // null = no se reconoció el navegador.
  dispositivo: string | null
  creadoEn: string
  ultimaActividad: string
  esActual: boolean
}

const nombreDe = ({ dispositivo }: Sesion) => dispositivo ?? 'Dispositivo desconocido'

function Lista({ sesiones }: { sesiones: Sesion[] }) {
  const queryClient = useQueryClient()
  const formato = useFormato()
  // Sin sesión: se cierran todas las demás.
  const cerrar = useMutation({
    mutationFn: (sesion: Sesion | null) =>
      api.delete(sesion ? `/auth/sesiones/${sesion.id}` : '/auth/sesiones'),
    // También si falla: pudo cerrarse desde otro lado mientras se miraba la lista.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['sesiones'] }),
  })
  const hayOtras = sesiones.some((sesion) => !sesion.esActual)

  return (
    <div className="grid gap-4">
      {cerrar.isSuccess && (
        <p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">
          {cerrar.variables
            ? `Cerramos la sesión de ${nombreDe(cerrar.variables)}.`
            : 'Cerramos todas las demás sesiones.'}
        </p>
      )}
      {cerrar.isError && (
        <AvisoError
          error={cerrar.error}
          generico="No pudimos cerrar la sesión. Probá de nuevo en unos minutos."
        />
      )}
      <ul className="divide-y">
        {sesiones.map((sesion) => (
          <li
            key={sesion.id}
            className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div className="grid gap-1">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {nombreDe(sesion)}
                {sesion.esActual && (
                  <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-800">
                    Sesión actual
                  </span>
                )}
              </p>
              <p className="text-muted-foreground">
                Última actividad: {formato.fecha(sesion.ultimaActividad, true)}
              </p>
              <p className="text-muted-foreground">
                Iniciada: {formato.fecha(sesion.creadoEn, true)}
              </p>
            </div>
            {!sesion.esActual && (
              <Button
                size="sm"
                variant="outline"
                aria-label={`Cerrar la sesión de ${nombreDe(sesion)} iniciada el ${formato.fecha(sesion.creadoEn, true)}`}
                disabled={cerrar.isPending}
                onClick={() => cerrar.mutate(sesion)}
              >
                Cerrar sesión
              </Button>
            )}
          </li>
        ))}
      </ul>
      {hayOtras ? (
        <Button
          variant="destructive"
          disabled={cerrar.isPending}
          onClick={() => cerrar.mutate(null)}
        >
          Cerrar todas las demás sesiones
        </Button>
      ) : (
        <p className="text-muted-foreground">No tenés la sesión abierta en ningún otro lado.</p>
      )}
    </div>
  )
}

// Dónde está abierta la cuenta, para cerrar lo que no se reconozca (HU-01-15).
export function SesionesPage() {
  const { data: usuario } = useUsuarioActual()
  const sesiones = useQuery({
    queryKey: ['sesiones'],
    queryFn: async () => (await api.get<Sesion[]>('/auth/sesiones')).data,
  })

  return (
    <div className="mx-auto grid max-w-lg gap-6 p-6">
      <h1 className="text-xl font-medium">Sesiones activas</h1>
      <Card>
        <CardHeader>
          <CardTitle>Dónde está abierta tu cuenta</CardTitle>
          <CardDescription>
            {usuario?.esCompartida
              ? 'Esta cuenta la comparte todo el personal: es normal ver varios dispositivos. Si cerrás una sesión, quien la esté usando va a tener que volver a ingresar.'
              : 'Si no reconocés alguna, cerrala y cambiá tu contraseña desde tu perfil.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {sesiones.isPending && <p>Cargando…</p>}
          {sesiones.isError && (
            <p role="alert">No pudimos cargar tus sesiones. Probá recargar la página.</p>
          )}
          {sesiones.data && <Lista sesiones={sesiones.data} />}
        </CardContent>
      </Card>
    </div>
  )
}
