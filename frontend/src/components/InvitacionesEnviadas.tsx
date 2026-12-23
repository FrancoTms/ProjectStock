import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { AvisoError } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/api'
import { errorDeEnvio, type Invitacion, useInvitaciones } from '@/lib/invitaciones'
import { usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'

const ESTADOS: Record<Invitacion['estado'], string> = {
  PENDIENTE: 'Pendiente',
  ACEPTADA: 'Aceptada',
  EXPIRADA: 'Expirada',
  REVOCADA: 'Revocada',
}

const ACCIONES = { reenviar: 'reenvio', revocar: 'revocacion' }

type Accion = { invitacion: Invitacion; que: keyof typeof ACCIONES }

function Tabla({ invitaciones }: { invitaciones: Invitacion[] }) {
  const queryClient = useQueryClient()
  const formato = useFormato()
  // Revocar pide confirmación: el enlace que ya se mandó no se puede recuperar.
  const [porRevocar, setPorRevocar] = useState<string | null>(null)
  const accion = useMutation({
    mutationFn: ({ invitacion, que }: Accion) =>
      api.post(`/invitaciones/${invitacion.id}/${ACCIONES[que]}`),
    // También si falla: pudo cambiar de estado mientras se miraba la lista.
    onSettled: () => {
      setPorRevocar(null)
      return queryClient.invalidateQueries({ queryKey: ['invitaciones'] })
    },
  })
  const hecha = accion.isSuccess ? accion.variables : null

  return (
    <div className="grid gap-3">
      {hecha && (
        <p role="status" className="text-muted-foreground">
          {hecha.que === 'reenviar'
            ? `Reenviamos la invitación a ${hecha.invitacion.email}. El enlace anterior ya no funciona.`
            : `Revocamos la invitación de ${hecha.invitacion.email}. El enlace ya no funciona.`}
        </p>
      )}
      {accion.isError && (
        <AvisoError
          error={accion.error}
          generico={
            accion.variables.que === 'reenviar'
              ? errorDeEnvio(accion.error)
              : 'No pudimos revocar la invitación. Probá de nuevo en unos minutos.'
          }
        />
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="py-2 pr-4 font-normal">Correo</th>
              <th className="py-2 pr-4 font-normal">Rol</th>
              <th className="py-2 pr-4 font-normal">Estado</th>
              <th className="py-2 pr-4 font-normal">Enviada</th>
              <th className="py-2 pr-4 font-normal">Invitó</th>
              <th className="py-2 font-normal">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {invitaciones.map((invitacion) => {
              const { id, email, rol, estado, enviadaEn, expiraEn, invitadoPor } = invitacion
              const pendiente = estado === 'PENDIENTE'
              return (
                <tr key={id} className="border-t">
                  <td className="py-2 pr-4">{email}</td>
                  <td className="py-2 pr-4">{rol.nombre}</td>
                  <td className="py-2 pr-4">
                    {ESTADOS[estado]}
                    {pendiente && (
                      <span className="block text-xs text-muted-foreground">
                        Vence el {formato.fecha(expiraEn, true)}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-4">{formato.fecha(enviadaEn, true)}</td>
                  <td className="py-2 pr-4">
                    {invitadoPor
                      ? [invitadoPor.nombre, invitadoPor.apellido].filter(Boolean).join(' ')
                      : 'StockAI'}
                  </td>
                  <td className="py-2">
                    {porRevocar === id ? (
                      <div className="flex flex-wrap gap-1">
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={accion.isPending}
                          onClick={() => accion.mutate({ invitacion, que: 'revocar' })}
                        >
                          Sí, revocar
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setPorRevocar(null)}>
                          Cancelar
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {(pendiente || estado === 'EXPIRADA') && rol.id && (
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={`Reenviar la invitación de ${email}`}
                            disabled={accion.isPending}
                            onClick={() => accion.mutate({ invitacion, que: 'reenviar' })}
                          >
                            Reenviar
                          </Button>
                        )}
                        {pendiente && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Revocar la invitación de ${email}`}
                            disabled={accion.isPending}
                            onClick={() => setPorRevocar(id)}
                          >
                            Revocar
                          </Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Contenido() {
  const invitaciones = useInvitaciones()
  if (invitaciones.isPending) return <p>Cargando…</p>
  if (invitaciones.isError) return <p role="alert">No pudimos cargar las invitaciones.</p>
  if (invitaciones.data.length === 0) {
    return <p className="text-muted-foreground">Todavía no enviaste ninguna invitación.</p>
  }
  return <Tabla invitaciones={invitaciones.data} />
}

// Las invitaciones enviadas y en qué quedó cada una (HU-01-12). Si el plan no
// las incluye, ya lo avisa la sección para invitar.
export function InvitacionesEnviadas() {
  const { data: mios } = usePermisos()
  if (!mios?.plan?.funciones.includes('INVITACIONES')) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Invitaciones enviadas</CardTitle>
        <CardDescription>
          Reenviá las pendientes o expiradas y revocá las que ya no correspondan. A quien ya aceptó
          se le quita el acceso desactivando su usuario.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Contenido />
      </CardContent>
    </Card>
  )
}
