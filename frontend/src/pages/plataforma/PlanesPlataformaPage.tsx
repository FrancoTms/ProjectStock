import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { formatearFecha } from '@/lib/fechas'
import { mensajeDeError } from '@/lib/permisos'
import { formatearPrecio } from '@/lib/planes'
import {
  cantidadDeEmpresas,
  type EventoPlan,
  type Funcion,
  type PlanPlataforma,
  textoDeCambio,
  useCambiarPlanes,
  useHistorialPlanes,
  usePlanesPlataforma,
} from '@/lib/planes-plataforma'
import { apiPlataforma } from '@/lib/plataforma'

type Aviso = { tipo: 'ok' | 'error'; texto: string }
type Accion = 'dejar' | 'ofrecer' | 'eliminar'

const limite = (maximo: number | null) => maximo ?? 'Sin límite'

const HECHO: Record<Accion, (nombre: string) => string> = {
  dejar: (nombre) => `El plan ${nombre} ya no se ofrece.`,
  ofrecer: (nombre) => `El plan ${nombre} vuelve a ofrecerse.`,
  eliminar: (nombre) => `Plan ${nombre} eliminado.`,
}

function TarjetaPlan({ plan, onAviso }: { plan: PlanPlataforma; onAviso: (a: Aviso) => void }) {
  // La acción que falta confirmar.
  const [pendiente, setPendiente] = useState<Accion | null>(null)
  const cambiar = useCambiarPlanes((accion: Accion) =>
    accion === 'eliminar'
      ? apiPlataforma.delete(`/planes/${plan.codigo}`)
      : apiPlataforma.put(`/planes/${plan.codigo}/oferta`, { activo: accion === 'ofrecer' }),
  )
  const hacer = (accion: Accion) =>
    cambiar.mutate(accion, {
      onSuccess: () => onAviso({ tipo: 'ok', texto: HECHO[accion](plan.nombre) }),
      onError: (error) =>
        onAviso({
          tipo: 'error',
          texto: mensajeDeError(
            error,
            'No pudimos guardar el cambio. Probá de nuevo en unos minutos.',
          ),
        }),
      onSettled: () => setPendiente(null),
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle>{plan.nombre}</CardTitle>
        <CardDescription>
          {formatearPrecio(plan.precioMensual)}
          {!plan.activo && (
            <span className="block font-medium text-destructive">No se ofrece</span>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-muted-foreground">Empresas</dt>
            <dd>{plan.empresas}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Usuarios</dt>
            <dd>{limite(plan.maxUsuarios)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Administradores</dt>
            <dd>{limite(plan.maxAdministradores)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Sucursales</dt>
            <dd>{limite(plan.maxSucursales)}</dd>
          </div>
        </dl>
        {pendiente ? (
          <div role="group" aria-label="Confirmar" className="mt-auto grid gap-3 text-sm">
            <p>
              {pendiente === 'eliminar'
                ? `¿Eliminar el plan ${plan.nombre}? No se puede deshacer.`
                : `¿Dejar de ofrecer el plan ${plan.nombre}? Nadie más va a poder elegirlo. ${
                    plan.empresas === 0
                      ? 'Hoy no lo tiene ninguna empresa.'
                      : `${plan.empresas === 1 ? 'La empresa que lo tiene lo conserva' : `Las ${plan.empresas} empresas que lo tienen lo conservan`}.`
                  }`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="destructive"
                disabled={cambiar.isPending}
                onClick={() => hacer(pendiente)}
              >
                {pendiente === 'eliminar' ? 'Eliminar' : 'Dejar de ofrecer'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPendiente(null)}>
                Cancelar
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-auto flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link to={`/plataforma/planes/${plan.codigo}`}>Editar</Link>
            </Button>
            {plan.sePuedeDejarDeOfrecer && (
              <Button size="sm" variant="outline" onClick={() => setPendiente('dejar')}>
                Dejar de ofrecer
              </Button>
            )}
            {!plan.activo && (
              <Button
                size="sm"
                variant="outline"
                disabled={cambiar.isPending}
                onClick={() => hacer('ofrecer')}
              >
                Volver a ofrecer
              </Button>
            )}
            {plan.sePuedeEliminar && (
              <Button size="sm" variant="ghost" onClick={() => setPendiente('eliminar')}>
                Eliminar
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

const TITULOS: Record<EventoPlan['tipo'], string> = {
  EDICION: 'Cambios en el plan',
  FIN_OFERTA: 'Se dejó de ofrecer',
  VUELTA_OFERTA: 'Se volvió a ofrecer',
  ELIMINACION: 'Eliminado',
}

function Historial({ funciones }: { funciones: Funcion[] }) {
  const historial = useHistorialPlanes()
  return (
    <Card>
      <CardHeader>
        <CardTitle>Historial</CardTitle>
        <CardDescription>Los últimos cambios en los planes, con fecha y responsable.</CardDescription>
      </CardHeader>
      <CardContent>
        {historial.isPending && <p>Cargando…</p>}
        {historial.isError && (
          <p role="alert" className="text-destructive">
            No pudimos cargar el historial. Probá de nuevo en unos minutos.
          </p>
        )}
        {historial.data?.length === 0 && (
          <p className="text-muted-foreground">Todavía no hay cambios registrados.</p>
        )}
        <ul className="grid gap-2 text-sm">
          {historial.data?.map((evento) => (
            <li key={evento.id} className="flex flex-wrap gap-x-3 border-t pt-2">
              <span className="text-muted-foreground">{formatearFecha(evento.creadoEn, true)}</span>
              <div className="min-w-60 flex-1">
                <p>
                  <span className="font-medium">{evento.plan.nombre}</span> · {TITULOS[evento.tipo]}
                  <span className="text-muted-foreground">
                    {' '}
                    ({cantidadDeEmpresas(evento.empresas)} con el plan)
                  </span>
                </p>
                {evento.cambios.length > 0 && (
                  <ul className="list-disc pl-5">
                    {evento.cambios.map((cambio) => (
                      <li key={`${cambio.campo}-${cambio.nombre}`}>
                        {textoDeCambio(cambio, funciones)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <span className="text-muted-foreground">{evento.responsable}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

// Planes y precios que ofrece StockAI (HU-01-45).
export function PlanesPlataformaPage() {
  const configuracion = usePlanesPlataforma()
  const [aviso, setAviso] = useState<Aviso | null>(null)

  if (configuracion.isPending) return <p>Cargando…</p>
  if (configuracion.isError) {
    return (
      <p role="alert" className="text-destructive">
        No pudimos cargar los planes. Probá de nuevo en unos minutos.
      </p>
    )
  }
  const { planes, funciones } = configuracion.data

  return (
    <>
      <div>
        <h1 className="text-xl font-medium">Planes y precios</h1>
        <p className="text-sm text-muted-foreground">
          Un precio nuevo rige para los clientes nuevos desde que lo guardás y para los actuales
          desde su próxima renovación. Los límites y las funciones cambian para todos en el momento.
        </p>
      </div>
      {aviso && (
        <p
          role={aviso.tipo === 'error' ? 'alert' : 'status'}
          className={aviso.tipo === 'error' ? 'text-destructive' : 'text-primary'}
        >
          {aviso.texto}
        </p>
      )}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {planes.map((plan) => (
          <TarjetaPlan key={plan.codigo} plan={plan} onAviso={setAviso} />
        ))}
      </div>
      <Historial funciones={funciones} />
    </>
  )
}
