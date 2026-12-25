import { Link } from 'react-router-dom'
import { IndicadoresPanel } from '@/components/IndicadoresPanel'
import { PrimerosPasosPanel } from '@/components/PrimerosPasos'
import { Button } from '@/components/ui/button'
import { useEmpresaActual } from '@/lib/empresa'
import { usePermisos } from '@/lib/permisos'
import { useUsuarioActual } from '@/lib/usuario'

export function PanelPage() {
  const usuario = useUsuarioActual()

  const sinEmpresa = usuario.data && !usuario.data.negocioId
  const empresa = useEmpresaActual(!!usuario.data?.negocioId)
  const suscripcion = empresa.data?.suscripcion
  const { data: misPermisos } = usePermisos()

  return (
    <div className="p-6">
      {usuario.isPending && <p>Cargando…</p>}
      {usuario.isError && <p role="alert">No pudimos cargar tus datos. Probá recargar la página.</p>}
      {usuario.data && (
        <>
          <h1 className="text-xl font-medium">Hola, {usuario.data.nombre}</h1>
          {sinEmpresa && (
            <div className="mt-3 grid justify-items-start gap-3">
              <p className="text-muted-foreground">Todavía no tenés una empresa asociada.</p>
              {usuario.data.emailVerificado && (
                <Button asChild>
                  <Link to="/empresa/nueva">Crear mi empresa</Link>
                </Button>
              )}
            </div>
          )}
          {empresa.data && (
            <p className="mt-1 text-muted-foreground">
              {empresa.data.nombre}
              {misPermisos?.rol && <> · {misPermisos.rol.nombre}</>}
              {suscripcion && <> · Plan {suscripcion.plan.nombre}</>}
            </p>
          )}
          {suscripcion?.planSolicitado && (
            <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-amber-900">
              Solicitaste el plan {suscripcion.planSolicitado.nombre}. Mientras StockAI lo
              activa, tu empresa funciona con el plan {suscripcion.plan.nombre}.
            </p>
          )}
          {empresa.data && <IndicadoresPanel />}
          {empresa.data && <PrimerosPasosPanel negocioId={empresa.data.id} />}
        </>
      )}
    </div>
  )
}
