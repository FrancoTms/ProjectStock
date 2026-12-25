import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/api'
import { type MiPlan, useVistaPreviaBaja } from '@/lib/mi-plan'
import { mensajeDeError } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'

type Props = {
  plan: string
  onCerrar: () => void
  onListo: (datos: MiPlan, texto: string) => void
}

// Baja a un plan inferior (HU-01-42): muestra lo que se pierde, deja elegir qué
// cuentas y sucursales siguen, y la programa para el fin del período.
export function BajarPlan({ plan, onCerrar, onListo }: Props) {
  const queryClient = useQueryClient()
  const formato = useFormato()
  const vista = useVistaPreviaBaja(plan)
  const [usuarios, setUsuarios] = useState<string[]>([])
  const [sucursales, setSucursales] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  const programar = useMutation({
    mutationFn: async () =>
      (await api.put<MiPlan>('/plan/baja', { plan, usuarios, sucursales })).data,
    onSuccess: (datos) => {
      void queryClient.invalidateQueries({ queryKey: ['empresa'] })
      onListo(
        datos,
        datos.baja
          ? `Programaste el paso al plan ${datos.baja.plan.nombre}. Se aplica el ${formato.fecha(datos.baja.aplicaEn)}.`
          : `Tu empresa ya tiene el plan ${datos.plan.nombre}.`,
      )
    },
    onError: (e) =>
      setError(
        mensajeDeError(e, 'No pudimos programar el cambio. Probá de nuevo en unos minutos.'),
      ),
  })

  if (vista.isPending) return <p>Cargando…</p>
  if (vista.isError) {
    return (
      <p role="alert" className="text-destructive">
        {mensajeDeError(vista.error, 'No pudimos preparar el cambio de plan.')}
      </p>
    )
  }

  const datos = vista.data
  const lugar = datos.usuarios.lugar
  const lugarAdmins = datos.usuarios.lugarAdministradores
  const adminsElegidos = datos.usuarios.lista.filter(
    (u) => u.rol?.esAdministrador && usuarios.includes(u.id),
  ).length
  const alternar = (lista: string[], id: string) =>
    lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id]
  const puedeSumarUsuario = (esAdmin: boolean) =>
    (lugar === null || usuarios.length < lugar) &&
    (!esAdmin || lugarAdmins === null || adminsElegidos < lugarAdmins)
  const lugarSucursales = datos.sucursales.lugar
  const seDesactivan = datos.usuarios.lista.length - usuarios.length
  const quedanEnConsulta = datos.sucursales.otras.length - sucursales.length

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle>Pasar al plan {datos.plan.nombre}</CardTitle>
        <CardDescription>
          {datos.aplicaEn
            ? `El cambio se aplica el ${formato.fecha(datos.aplicaEn)}, al terminar el período. Hasta entonces seguís con todo lo de tu plan actual y lo podés cancelar.`
            : 'Tu período pagado ya terminó: el cambio se aplica apenas lo confirmes.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {datos.funcionesQuePierde.length > 0 && (
          <div className="grid gap-1">
            <p className="font-medium">Vas a dejar de tener:</p>
            <ul className="list-disc pl-5 text-sm">
              {datos.funcionesQuePierde.map((funcion) => (
                <li key={funcion}>{funcion}</li>
              ))}
            </ul>
          </div>
        )}
        {datos.transferenciasEnTransito > 0 && (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            {datos.transferenciasEnTransito === 1
              ? 'Tenés una transferencia en tránsito: recibila o cancelala'
              : `Tenés ${datos.transferenciasEnTransito} transferencias en tránsito: recibilas o cancelalas`}{' '}
            antes del cambio. Después, no vas a poder hacerlo en las sucursales que queden solo para
            consulta.
          </p>
        )}

        {datos.usuarios.lista.length > 0 && (
          <fieldset className="grid gap-2">
            <legend className="font-medium">
              {lugar === 0
                ? 'Este plan incluye solo tu cuenta: estas cuentas se van a desactivar'
                : `Elegí qué cuentas conservás además de la tuya${lugar === null ? '' : ` (hasta ${lugar})`}`}
            </legend>
            {datos.usuarios.lista.map((u) => {
              const elegido = usuarios.includes(u.id)
              const esAdmin = u.rol?.esAdministrador ?? false
              const deshabilitado = lugar === 0 || (!elegido && !puedeSumarUsuario(esAdmin))
              return (
                <label key={u.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={elegido}
                    disabled={deshabilitado}
                    onChange={() => setUsuarios(alternar(usuarios, u.id))}
                  />
                  <span>
                    {[u.nombre, u.apellido].filter(Boolean).join(' ')} ·{' '}
                    {u.rol?.nombre ?? 'Sin rol'}
                    <span className="text-muted-foreground"> · {u.email}</span>
                  </span>
                </label>
              )
            })}
            {lugarAdmins === 0 && datos.usuarios.lista.some((u) => u.rol?.esAdministrador) && (
              <p className="text-xs text-muted-foreground">
                En este plan el único administrador sos vos.
              </p>
            )}
            {datos.cuentaCompartida && lugar !== 0 && (
              <p className="text-xs text-muted-foreground">
                La cuenta que conserves pasa a ser la cuenta compartida del personal: su contraseña
                la manejás vos.
              </p>
            )}
            {seDesactivan > 0 && (
              <p className="text-sm">
                {seDesactivan === 1
                  ? 'Una cuenta se va a desactivar.'
                  : `${seDesactivan} cuentas se van a desactivar.`}{' '}
                No se borran: si volvés a un plan superior, se reactivan.
              </p>
            )}
          </fieldset>
        )}

        {datos.sucursales.otras.length > 0 && (
          <fieldset className="grid gap-2">
            <legend className="font-medium">
              {lugarSucursales === 0
                ? `Este plan incluye solo la sucursal principal (${datos.sucursales.principal?.nombre ?? ''})`
                : 'Elegí qué sucursales seguís operando además de la principal'}
            </legend>
            {lugarSucursales !== 0 &&
              datos.sucursales.otras.map((s) => {
                const elegida = sucursales.includes(s.id)
                const lleno = lugarSucursales !== null && sucursales.length >= lugarSucursales
                return (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={elegida}
                      disabled={!elegida && lleno}
                      onChange={() => setSucursales(alternar(sucursales, s.id))}
                    />
                    {s.nombre}
                  </label>
                )
              })}
            {quedanEnConsulta > 0 && (
              <p className="text-sm">
                {lugarSucursales === 0
                  ? datos.sucursales.otras.map((s) => s.nombre).join(', ')
                  : `${quedanEnConsulta} ${quedanEnConsulta === 1 ? 'sucursal' : 'sucursales'}`}{' '}
                {quedanEnConsulta === 1 ? 'queda' : 'quedan'} solo para consulta, con su stock e
                historial.
              </p>
            )}
          </fieldset>
        )}

        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="destructive"
            disabled={programar.isPending}
            onClick={() => {
              setError(null)
              programar.mutate()
            }}
          >
            Confirmar el cambio al plan {datos.plan.nombre}
          </Button>
          <Button variant="outline" disabled={programar.isPending} onClick={onCerrar}>
            Volver
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
