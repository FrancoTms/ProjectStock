import { AvisoError } from '@/components/AvisosFormulario'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  type PreferenciaAviso,
  useGuardarPreferenciaAviso,
  usePreferenciasAvisos,
} from '@/lib/avisos'
import { useUsuarioActual } from '@/lib/usuario'

const CANALES = [
  { canal: 'sistema', texto: 'En el sistema' },
  { canal: 'correo', texto: 'Por correo' },
] as const

// Cada casilla se guarda al tocarla.
function Fila({ preferencia }: { preferencia: PreferenciaAviso }) {
  const guardar = useGuardarPreferenciaAviso()
  // Mientras se guarda se muestra lo elegido; si falla, vuelve lo anterior.
  const actual = guardar.isPending ? guardar.variables : preferencia
  const { tipo, nombre, descripcion, obligatorio } = preferencia

  return (
    <li className="grid gap-2 py-4 first:pt-0 last:pb-0">
      <fieldset
        className="grid gap-2"
        aria-describedby={`${tipo}-texto`}
        disabled={obligatorio || guardar.isPending}
      >
        <legend className="font-medium">{nombre}</legend>
        <p id={`${tipo}-texto`} className="text-muted-foreground">
          {descripcion}
          {obligatorio && ' Te llegan siempre: no se pueden desactivar.'}
        </p>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {CANALES.map(({ canal, texto }) => (
            <label key={canal} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={actual[canal]}
                onChange={(evento) =>
                  guardar.mutate({ ...preferencia, [canal]: evento.target.checked })
                }
              />
              {texto}
            </label>
          ))}
        </div>
      </fieldset>
      {guardar.isSuccess && (
        <p role="status" className="text-green-800">
          Guardado. Vale para los próximos avisos.
        </p>
      )}
      {guardar.isError && (
        <AvisoError
          error={guardar.error}
          generico="No pudimos guardar el cambio. Probá de nuevo en unos minutos."
        />
      )}
    </li>
  )
}

// Qué avisos recibe el usuario y por qué canal (HU-01-30).
export function PreferenciasAvisosPage() {
  const { data: usuario } = useUsuarioActual()
  const preferencias = usePreferenciasAvisos()

  return (
    <div className="mx-auto grid max-w-lg gap-6 p-6">
      <h1 className="text-xl font-medium">Preferencias de avisos</h1>
      <Card>
        <CardHeader>
          <CardTitle>Qué avisos recibís</CardTitle>
          <CardDescription>
            Los del sistema aparecen en la campana.
            {usuario && ` Los correos llegan a ${usuario.email}`}
            {usuario && (usuario.emailVerificado ? '.' : ' cuando lo verifiques.')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {preferencias.isPending && <p>Cargando…</p>}
          {preferencias.isError && (
            <p role="alert">No pudimos cargar tus preferencias. Probá recargar la página.</p>
          )}
          {preferencias.data && (
            <ul className="divide-y">
              {preferencias.data.map((preferencia) => (
                <Fila key={preferencia.tipo} preferencia={preferencia} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
