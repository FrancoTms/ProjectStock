import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { BajarPlan } from '@/components/BajarPlan'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/api'
import { type MiPlan, useMiPlan } from '@/lib/mi-plan'
import { mensajeDeError, useUsuarios } from '@/lib/permisos'
import { formatearPrecio, type Plan, usePlanes } from '@/lib/planes'
import { useFormato } from '@/lib/preferencias'
import { cn } from '@/lib/utils'

type Aviso = { tipo: 'ok' | 'error'; texto: string }

const ESTADOS: Record<MiPlan['estado'], string> = {
  ACTIVA: 'Activo',
  SUSPENDIDA: 'Suspendido',
  VENCIDA: 'Vencido',
}

const USOS = [
  { clave: 'usuarios', titulo: 'Usuarios' },
  { clave: 'administradores', titulo: 'Administradores' },
  { clave: 'sucursales', titulo: 'Sucursales' },
] as const

function BarraDeUso({
  titulo,
  usados,
  maximo,
}: {
  titulo: string
  usados: number
  maximo: number | null
}) {
  const porcentaje = maximo ? Math.min(100, Math.round((usados / maximo) * 100)) : 0
  const lleno = maximo !== null && usados >= maximo
  return (
    <div className="grid gap-1">
      <div className="flex justify-between text-sm">
        <span>{titulo}</span>
        <span className={lleno ? 'font-medium' : 'text-muted-foreground'}>
          {maximo === null ? `${usados} · sin límite` : `${usados} de ${maximo}`}
        </span>
      </div>
      {maximo !== null && (
        <div
          role="meter"
          aria-label={titulo}
          aria-valuenow={usados}
          aria-valuemin={0}
          aria-valuemax={maximo}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={`h-full rounded-full ${lleno ? 'bg-destructive' : 'bg-primary'}`}
            style={{ width: `${porcentaje}%` }}
          />
        </div>
      )}
    </div>
  )
}

// Plan de la empresa, lo que usa y el pedido de un plan superior (HU-01-40 y
// HU-01-41). El pedido lo activa StockAI.
export function MiPlanPage() {
  const queryClient = useQueryClient()
  const miPlan = useMiPlan()
  const planes = usePlanes()
  const usuarios = useUsuarios()
  const formato = useFormato()
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [bajandoA, setBajandoA] = useState<string | null>(null)

  const alTerminar = (datos: MiPlan, texto: string) => {
    queryClient.setQueryData(['mi-plan'], datos)
    // El panel y la barra también muestran el pedido.
    void queryClient.invalidateQueries({ queryKey: ['empresa'] })
    setAviso({ tipo: 'ok', texto })
  }
  const pedir = useMutation({
    mutationFn: async (plan: Plan) =>
      (await api.put<MiPlan>('/plan/solicitud', { plan: plan.codigo })).data,
    onSuccess: (datos, plan) =>
      alTerminar(
        datos,
        `Pediste el plan ${plan.nombre}. StockAI te lo va a activar a la brevedad.`,
      ),
    onError: (error) =>
      setAviso({
        tipo: 'error',
        texto: mensajeDeError(
          error,
          'No pudimos enviar el pedido. Probá de nuevo en unos minutos.',
        ),
      }),
  })
  const cancelarBaja = useMutation({
    mutationFn: async () => (await api.delete<MiPlan>('/plan/baja')).data,
    onSuccess: (datos) =>
      alTerminar(datos, 'Cancelaste el cambio de plan. Seguís con tu plan actual.'),
    onError: (error) =>
      setAviso({
        tipo: 'error',
        texto: mensajeDeError(
          error,
          'No pudimos cancelar el cambio. Probá de nuevo en unos minutos.',
        ),
      }),
  })
  const cancelar = useMutation({
    mutationFn: async () => (await api.delete<MiPlan>('/plan/solicitud')).data,
    onSuccess: (datos) => alTerminar(datos, 'Cancelaste el pedido de cambio de plan.'),
    onError: (error) =>
      setAviso({
        tipo: 'error',
        texto: mensajeDeError(
          error,
          'No pudimos cancelar el pedido. Probá de nuevo en unos minutos.',
        ),
      }),
  })

  if (miPlan.isPending) return <p>Cargando…</p>
  if (miPlan.isError) {
    return (
      <p role="alert" className="text-destructive">
        {mensajeDeError(miPlan.error, 'No pudimos cargar tu plan. Probá de nuevo en unos minutos.')}
      </p>
    )
  }

  const { plan, precioMensual, solicitud, baja, uso, estado, iniciaEn, venceEn, vencimiento } =
    miPlan.data
  const enGracia = vencimiento.situacion === 'EN_GRACIA'
  const lista = planes.data ?? []
  const tieneCompartida = usuarios.data?.some((u) => u.esCompartida && u.activo)
  const ocupado = pedir.isPending || cancelar.isPending || cancelarBaja.isPending

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <h1 className="text-xl font-medium">Mi plan</h1>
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
            <CardTitle>Plan {plan.nombre}</CardTitle>
            <CardDescription>
              {formatearPrecio(precioMensual)}
              {plan.precioMensual !== precioMensual && !baja && (
                <span className="block">
                  Desde tu próxima renovación: {formatearPrecio(plan.precioMensual)}
                </span>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Estado</dt>
                <dd className={cn((enGracia || estado === 'VENCIDA') && 'font-medium text-destructive')}>
                  {enGracia ? 'Vencido, en período de gracia' : ESTADOS[estado]}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Desde</dt>
                <dd>{formato.fecha(iniciaEn)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  {enGracia || estado === 'VENCIDA' ? 'Venció el' : 'Próximo vencimiento'}
                </dt>
                <dd>{venceEn ? formato.fecha(venceEn) : 'Sin vencimiento'}</dd>
              </div>
              {enGracia && (
                <div>
                  <dt className="text-muted-foreground">Servicio completo hasta</dt>
                  <dd>{formato.fecha(vencimiento.graciaHasta)}</dd>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Uso</CardTitle>
            <CardDescription>Lo que usa tu empresa sobre lo que incluye el plan.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {USOS.map(({ clave, titulo }) => (
              <BarraDeUso key={clave} titulo={titulo} {...uso[clave]} />
            ))}
          </CardContent>
        </Card>
      </div>

      {solicitud && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4"
        >
          <p>
            Pediste el plan <strong>{solicitud.plan.nombre}</strong> el{' '}
            {formato.fecha(solicitud.solicitadoEn)}. Mientras StockAI lo activa, tu empresa sigue
            con el plan {plan.nombre}. Cuando lo active, vas a tener todo lo nuevo sin volver a
            iniciar sesión y sin perder datos.
          </p>
          <Button variant="outline" disabled={ocupado} onClick={() => cancelar.mutate()}>
            Cancelar pedido
          </Button>
        </div>
      )}

      {baja && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4"
        >
          <p>
            Programaste el paso al plan <strong>{baja.plan.nombre}</strong>. Se aplica el{' '}
            {formato.fecha(baja.aplicaEn)}: hasta entonces seguís con el plan {plan.nombre}.
          </p>
          <Button variant="outline" disabled={ocupado} onClick={() => cancelarBaja.mutate()}>
            Cancelar el cambio
          </Button>
        </div>
      )}

      {bajandoA && (
        <BajarPlan
          plan={bajandoA}
          onCerrar={() => setBajandoA(null)}
          onListo={(datos, texto) => {
            setBajandoA(null)
            alTerminar(datos, texto)
          }}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Comparar planes</CardTitle>
          <CardDescription>
            Pedí un plan superior para sumar usuarios y funciones, o pasá a uno más económico.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-3">
            {lista.map((opcion) => {
              const esActual = opcion.codigo === plan.codigo
              const esPedido = solicitud?.plan.codigo === opcion.codigo
              const superior = opcion.orden > plan.orden
              return (
                <div
                  key={opcion.codigo}
                  className={`grid content-start gap-3 rounded-lg border p-4 ${esActual ? 'border-primary' : ''}`}
                >
                  <div>
                    <p className="font-medium">{opcion.nombre}</p>
                    <p className="text-sm text-muted-foreground">
                      {formatearPrecio(opcion.precioMensual)}
                    </p>
                    <p className="text-sm">{opcion.usuariosDescripcion}</p>
                  </div>
                  <ul className="grid gap-1 text-sm">
                    {opcion.caracteristicas.map(({ titulo, valor }) => (
                      <li key={titulo}>
                        <span className="text-muted-foreground">{titulo}:</span> {valor}
                      </li>
                    ))}
                  </ul>
                  {esActual && <p className="text-sm font-medium text-primary">Tu plan actual</p>}
                  {esPedido && <p className="text-sm font-medium">Pedido pendiente</p>}
                  {superior && !esPedido && (
                    <Button disabled={ocupado} onClick={() => pedir.mutate(opcion)}>
                      Pedir {opcion.nombre}
                    </Button>
                  )}
                  {superior && opcion.codigo === 'COMPLETO' && tieneCompartida && (
                    <p className="text-xs text-muted-foreground">
                      La cuenta compartida del personal se mantiene. Después podés crear cuentas
                      propias y desactivarla cuando quieras.
                    </p>
                  )}
                  {!superior && !esActual && baja?.plan.codigo === opcion.codigo && (
                    <p className="text-sm font-medium">Cambio programado</p>
                  )}
                  {!superior && !esActual && baja?.plan.codigo !== opcion.codigo && (
                    <Button
                      variant="outline"
                      disabled={ocupado}
                      onClick={() => setBajandoA(opcion.codigo)}
                    >
                      Pasar a {opcion.nombre}
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
