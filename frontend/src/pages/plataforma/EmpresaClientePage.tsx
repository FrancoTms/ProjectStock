import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { type FormEvent, type ReactNode, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatearFecha } from '@/lib/fechas'
import { crearFormato } from '@/lib/formato'
import { mensajeDeError } from '@/lib/permisos'
import { formatearPrecio } from '@/lib/planes'
import { usePlanesPlataforma } from '@/lib/planes-plataforma'
import {
  apiPlataforma,
  CORREO_NO_ENVIADO,
  type DetalleEmpresa,
  type EmpresaInvitada,
  type EventoEmpresa,
  useEmpresaCliente,
} from '@/lib/plataforma'
import { EstadoEmpresa, VencimientoEmpresa } from '@/pages/plataforma/EmpresasClientesPage'

type Aviso = { tipo: 'ok' | 'error'; texto: string }

const SELECT = 'h-9 rounded-md border border-input bg-background px-2 text-sm'

// Una acción del panel sobre la empresa: al terminar refresca el detalle y el listado.
function useAccion<T>(
  id: string,
  hacer: (datos: T) => Promise<unknown>,
  textos: { ok: string; error: string },
  onAviso: (aviso: Aviso) => void,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (datos: T) => (await hacer(datos)) as { data: DetalleEmpresa },
    onSuccess: ({ data }) => {
      queryClient.setQueryData(['plataforma', 'empresa', id], data)
      void queryClient.invalidateQueries({ queryKey: ['plataforma', 'empresas'] })
      onAviso({ tipo: 'ok', texto: textos.ok })
    },
    onError: (error) => onAviso({ tipo: 'error', texto: mensajeDeError(error, textos.error) }),
  })
}

function Dato({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{titulo}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function textoEvento(evento: EventoEmpresa, zonaHoraria: string) {
  switch (evento.tipo) {
    case 'ALTA':
      return `Alta con el plan ${evento.planNuevo?.nombre ?? '—'}`
    case 'INVITACION':
      return `Invitación reenviada a ${evento.motivo}`
    case 'ACTIVACION':
      return 'Activada: el dueño aceptó la invitación'
    case 'SUSPENSION':
      return `Suspendida: ${evento.motivo}`
    case 'REACTIVACION':
      return 'Reactivada'
    case 'BAJA':
      return 'Dada de baja por el dueño'
    case 'BAJA_REVERTIDA':
      return 'Baja revertida'
    case 'CAMBIO_PLAN':
      return `Plan: ${evento.planAnterior?.nombre ?? '—'} → ${evento.planNuevo?.nombre ?? '—'}`
    case 'PAGO': {
      const hasta = crearFormato({ zonaHoraria }).fecha(evento.venceEn)
      return `Pago registrado hasta el ${hasta}${evento.motivo ? `: ${evento.motivo}` : ''}`
    }
  }
}

const yaPaso = (fecha: string) => new Date(fecha) <= new Date()

// La empresa ya está creada y espera que el Dueño acepte (HU-01-37).
function InvitacionAlDueno({
  empresa,
  onAviso,
}: {
  empresa: DetalleEmpresa
  onAviso: (a: Aviso) => void
}) {
  const queryClient = useQueryClient()
  const invitacion = empresa.invitacionDueno
  const [email, setEmail] = useState(invitacion?.email ?? '')
  const reenviar = useMutation({
    mutationFn: async () =>
      (
        await apiPlataforma.post<EmpresaInvitada>(`/empresas/${empresa.id}/invitacion-dueno`, {
          email: email.trim(),
        })
      ).data,
    onSuccess: ({ correoEnviado, ...detalle }) => {
      queryClient.setQueryData(['plataforma', 'empresa', empresa.id], detalle)
      onAviso(
        correoEnviado
          ? { tipo: 'ok', texto: 'Invitación enviada. El enlace anterior ya no funciona.' }
          : { tipo: 'error', texto: CORREO_NO_ENVIADO },
      )
    },
    onError: (error) => {
      // Si la aceptó mientras tanto, la pantalla se actualiza.
      void queryClient.invalidateQueries({ queryKey: ['plataforma', 'empresa', empresa.id] })
      onAviso({
        tipo: 'error',
        texto: mensajeDeError(
          error,
          'No pudimos reenviar la invitación. Probá de nuevo en unos minutos.',
        ),
      })
    },
  })

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    reenviar.mutate()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Invitación al dueño</CardTitle>
        <CardDescription>
          La empresa se activa cuando el dueño acepta.
          {invitacion &&
            ` Se envió a ${invitacion.email} el ${formatearFecha(invitacion.enviadaEn, true)} (${
              yaPaso(invitacion.expiraEn) ? 'venció' : 'vence'
            } el ${formatearFecha(invitacion.expiraEn, true)}).`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate className="grid gap-3" onSubmit={enviar}>
          <div className="grid gap-2">
            <Label htmlFor="correo-dueno">Correo del dueño</Label>
            <Input
              id="correo-dueno"
              type="email"
              maxLength={191}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <p className="text-sm text-muted-foreground">
              Si lo cargaste mal, corregilo antes de reenviar.
            </p>
          </div>
          <div>
            <Button type="submit" disabled={reenviar.isPending || !email.trim()}>
              {reenviar.isPending ? 'Enviando…' : 'Reenviar invitación'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function CambioDePlan({ empresa, onAviso }: { empresa: DetalleEmpresa; onAviso: (a: Aviso) => void }) {
  const planes = usePlanesPlataforma()
  const [elegido, setElegido] = useState(
    empresa.planSolicitado?.codigo ?? empresa.plan?.codigo ?? '',
  )
  const cambiar = useAccion(
    empresa.id,
    (plan: string) => apiPlataforma.put(`/empresas/${empresa.id}/plan`, { plan }),
    {
      ok: 'Plan actualizado. Los límites nuevos ya rigen para la empresa.',
      error: 'No pudimos cambiar el plan. Probá de nuevo en unos minutos.',
    },
    onAviso,
  )
  const solicitado = empresa.planSolicitado
  // Uno que ya no se ofrece solo aparece si es el que tiene o el que pidió.
  const opciones = planes.data?.planes.filter(
    ({ codigo, activo }) =>
      activo || codigo === empresa.plan?.codigo || codigo === solicitado?.codigo,
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Plan</CardTitle>
        <CardDescription>
          Plan actual: {empresa.plan?.nombre ?? 'sin plan'}.
          {solicitado &&
            ` Solicitó ${solicitado.nombre} el ${formatearFecha(empresa.solicitadoEn)}.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {solicitado && (
          <div>
            <Button disabled={cambiar.isPending} onClick={() => cambiar.mutate(solicitado.codigo)}>
              Activar {solicitado.nombre}
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-2">
            <Label htmlFor="plan">Cambiar a</Label>
            <select
              id="plan"
              className={SELECT}
              value={elegido}
              onChange={(e) => setElegido(e.target.value)}
            >
              {opciones?.map((plan) => (
                <option key={plan.codigo} value={plan.codigo}>
                  {plan.nombre}
                </option>
              ))}
            </select>
          </div>
          <Button
            variant="outline"
            disabled={cambiar.isPending || !elegido || elegido === empresa.plan?.codigo}
            onClick={() => cambiar.mutate(elegido)}
          >
            Cambiar plan
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Hoy usa {empresa.usuarios} {empresa.usuarios === 1 ? 'usuario' : 'usuarios'} y{' '}
          {empresa.sucursales} {empresa.sucursales === 1 ? 'sucursal' : 'sucursales'}. Si el plan
          nuevo permite menos, no se desactiva nada, pero no va a poder sumar más.
        </p>
      </CardContent>
    </Card>
  )
}

// El cobro es por fuera del sistema: acá queda hasta cuándo pagó (HU-01-43).
function Pago({ empresa, onAviso }: { empresa: DetalleEmpresa; onAviso: (a: Aviso) => void }) {
  const [hasta, setHasta] = useState(empresa.proximoVencimiento)
  const [detalle, setDetalle] = useState('')
  const registrar = useAccion(
    empresa.id,
    (datos: { hasta: string; detalle: string }) =>
      apiPlataforma.post(`/empresas/${empresa.id}/pagos`, datos),
    {
      ok: 'Pago registrado. La empresa ya tiene el servicio completo hasta esa fecha.',
      error: 'No pudimos registrar el pago. Probá de nuevo en unos minutos.',
    },
    onAviso,
  )

  if (empresa.estado === 'BAJA') return null

  const precioNuevo = empresa.plan?.precioMensual ?? null

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    if (!hasta) {
      onAviso({ tipo: 'error', texto: 'Indicá hasta qué fecha queda pago el plan' })
      return
    }
    registrar.mutate({ hasta, detalle: detalle.trim() })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Registrar pago</CardTitle>
        <CardDescription>
          {empresa.vencimiento.venceEn
            ? 'El plan rige hasta el final del día que elijas. Si te equivocaste, registralo de nuevo con la fecha correcta.'
            : 'Todavía no tiene vencimiento: con el primer pago empieza a tenerlo.'}
          {empresa.estado === 'SUSPENDIDO' &&
            ' La empresa está suspendida: además del pago, hay que reactivarla.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <p className="text-sm">
          Al renovar paga <strong className="font-medium">{formatearPrecio(precioNuevo)}</strong>.
          {precioNuevo !== empresa.precioMensual &&
            ` Es el precio nuevo del plan: hasta ahora, ${formatearPrecio(empresa.precioMensual).toLowerCase()}.`}
        </p>
        <form noValidate className="grid gap-3" onSubmit={enviar}>
          <div className="grid gap-2">
            <Label htmlFor="hasta">Pago hasta</Label>
            <Input
              id="hasta"
              type="date"
              className="w-44"
              value={hasta}
              onChange={(e) => setHasta(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="detalle">Detalle (opcional)</Label>
            <Input
              id="detalle"
              maxLength={300}
              placeholder="Por ejemplo: transferencia del 24/12"
              value={detalle}
              onChange={(e) => setDetalle(e.target.value)}
            />
          </div>
          <div>
            <Button type="submit" disabled={registrar.isPending}>
              Registrar pago
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function Suspension({ empresa, onAviso }: { empresa: DetalleEmpresa; onAviso: (a: Aviso) => void }) {
  const [motivo, setMotivo] = useState('')
  const suspender = useAccion(
    empresa.id,
    (texto: string) => apiPlataforma.post(`/empresas/${empresa.id}/suspension`, { motivo: texto }),
    {
      ok: 'Empresa suspendida. Su personal ya no puede operar.',
      error: 'No pudimos suspender la empresa. Probá de nuevo en unos minutos.',
    },
    onAviso,
  )
  const reactivar = useAccion(
    empresa.id,
    () => apiPlataforma.delete(`/empresas/${empresa.id}/suspension`),
    {
      ok: 'Empresa reactivada. Su personal ya puede volver a usar StockAI.',
      error: 'No pudimos reactivar la empresa. Probá de nuevo en unos minutos.',
    },
    onAviso,
  )

  if (empresa.estado === 'BAJA' || empresa.estado === 'PENDIENTE') return null

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    if (motivo.trim().length < 3) {
      onAviso({ tipo: 'error', texto: 'Indicá el motivo de la suspensión' })
      return
    }
    suspender.mutate(motivo.trim(), { onSuccess: () => setMotivo('') })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{empresa.estado === 'SUSPENDIDO' ? 'Empresa suspendida' : 'Suspender'}</CardTitle>
        <CardDescription>
          {empresa.estado === 'SUSPENDIDO'
            ? 'Al reactivarla, su personal recupera el acceso con todos sus datos.'
            : 'Su personal no va a poder operar y va a ver un aviso para contactar a StockAI.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {empresa.estado === 'SUSPENDIDO' ? (
          <Button disabled={reactivar.isPending} onClick={() => reactivar.mutate(undefined)}>
            Reactivar empresa
          </Button>
        ) : (
          <form className="grid gap-3" onSubmit={enviar}>
            <div className="grid gap-2">
              <Label htmlFor="motivo">Motivo</Label>
              <Input
                id="motivo"
                maxLength={300}
                placeholder="Por ejemplo: falta de pago"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
            </div>
            <div>
              <Button type="submit" variant="destructive" disabled={suspender.isPending}>
                Suspender empresa
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  )
}

// La pidió el Dueño; StockAI la puede volver atrás por unos días (HU-01-33).
function Baja({
  empresa,
  baja,
  onAviso,
}: {
  empresa: DetalleEmpresa
  baja: NonNullable<DetalleEmpresa['baja']>
  onAviso: (a: Aviso) => void
}) {
  const revertir = useAccion(
    empresa.id,
    () => apiPlataforma.delete(`/empresas/${empresa.id}/baja`),
    {
      ok: 'Baja revertida. Su personal ya puede volver a ingresar.',
      error: 'No pudimos revertir la baja. Probá de nuevo en unos minutos.',
    },
    onAviso,
  )
  const formato = crearFormato({ zonaHoraria: empresa.zonaHoraria })
  const hasta = formato.dia(baja.reversibleHasta)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Empresa dada de baja</CardTitle>
        <CardDescription>
          El dueño la dio de baja el {formato.fecha(baja.desde)}.{' '}
          {baja.sePuedeRevertir
            ? `Si lo pide, se puede revertir hasta el ${hasta}: su personal recupera el acceso con todos sus datos.`
            : `El plazo para revertirla terminó el ${hasta}.`}
        </CardDescription>
      </CardHeader>
      {baja.sePuedeRevertir && (
        <CardContent>
          <Button disabled={revertir.isPending} onClick={() => revertir.mutate(undefined)}>
            Revertir baja
          </Button>
        </CardContent>
      )}
    </Card>
  )
}

// Detalle de una empresa cliente con las acciones del equipo de StockAI (HU-01-36).
export function EmpresaClientePage() {
  const { id = '' } = useParams()
  const empresa = useEmpresaCliente(id)
  // Al terminar el alta asistida se llega acá con el resultado.
  const avisoInicial = (useLocation().state as { aviso?: Aviso } | null)?.aviso
  const [aviso, setAviso] = useState<Aviso | null>(avisoInicial ?? null)

  return (
    <>
      <Link
        to="/plataforma"
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Empresas
      </Link>
      {empresa.isPending && <p>Cargando…</p>}
      {empresa.isError && (
        <p role="alert" className="text-destructive">
          {mensajeDeError(empresa.error, 'No pudimos cargar la empresa. Probá de nuevo en unos minutos.')}
        </p>
      )}
      {empresa.data && (
        <>
          <div>
            <h1 className="text-xl font-medium">{empresa.data.nombre}</h1>
            <p className="text-sm">
              <EstadoEmpresa estado={empresa.data.estado} />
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
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Datos</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <Dato titulo="Razón social">{empresa.data.razonSocial ?? '—'}</Dato>
                  <Dato titulo="CUIT">{empresa.data.cuit ?? '—'}</Dato>
                  <Dato titulo="Dueño">
                    {empresa.data.dueno ? (
                      <>
                        {empresa.data.dueno.nombre}
                        <span className="block text-muted-foreground">{empresa.data.dueno.email}</span>
                      </>
                    ) : empresa.data.estado === 'PENDIENTE' ? (
                      'Todavía no aceptó'
                    ) : (
                      '—'
                    )}
                  </Dato>
                  <Dato titulo="Contacto">
                    {[empresa.data.email, empresa.data.telefono].filter(Boolean).join(' · ') || '—'}
                  </Dato>
                  <Dato titulo="Alta">{formatearFecha(empresa.data.creadoEn)}</Dato>
                  <Dato titulo="Último acceso">
                    {formatearFecha(empresa.data.ultimoAcceso, true)}
                  </Dato>
                  <Dato titulo="Vencimiento">
                    <VencimientoEmpresa empresa={empresa.data} />
                  </Dato>
                  <Dato titulo="Usuarios activos">{empresa.data.usuarios}</Dato>
                  <Dato titulo="Sucursales activas">{empresa.data.sucursales}</Dato>
                </dl>
              </CardContent>
            </Card>
            <div className="grid content-start gap-6">
              {empresa.data.estado === 'PENDIENTE' && (
                <InvitacionAlDueno empresa={empresa.data} onAviso={setAviso} />
              )}
              {empresa.data.baja && (
                <Baja empresa={empresa.data} baja={empresa.data.baja} onAviso={setAviso} />
              )}
              <CambioDePlan key={empresa.data.plan?.codigo} empresa={empresa.data} onAviso={setAviso} />
              {/* Al registrar un pago cambia la fecha sugerida y se limpia el detalle. */}
              <Pago
                key={empresa.data.vencimiento.venceEn}
                empresa={empresa.data}
                onAviso={setAviso}
              />
              <Suspension empresa={empresa.data} onAviso={setAviso} />
            </div>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Historial</CardTitle>
              <CardDescription>
                Alta, pagos, cambios de plan, suspensiones, reactivaciones y bajas.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {empresa.data.historial.length === 0 ? (
                <p className="text-muted-foreground">Todavía no hay cambios registrados.</p>
              ) : (
                <ul className="grid gap-2 text-sm">
                  {empresa.data.historial.map((evento) => (
                    <li key={evento.id} className="flex flex-wrap gap-x-3 border-t pt-2">
                      <span className="text-muted-foreground">
                        {formatearFecha(evento.creadoEn, true)}
                      </span>
                      <span className="flex-1">{textoEvento(evento, empresa.data.zonaHoraria)}</span>
                      <span className="text-muted-foreground">{evento.responsable}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </>
  )
}
