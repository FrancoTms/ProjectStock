import { Link } from 'react-router-dom'
import type { Vencimiento } from '@/lib/empresa'
import { usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import { CONTACTO_STOCKAI } from '@/lib/soporte'
import { cn } from '@/lib/utils'

const cuandoVence = (dias: number | null) => {
  if (dias === 0) return 'hoy'
  return dias === 1 ? 'mañana' : `en ${dias} días`
}

// Vencimiento del plan en todas las pantallas (HU-01-43). Mientras el servicio
// sigue completo lo ve solo quien gestiona el plan; en modo consulta, todos.
export function AvisoVencimiento({ vencimiento }: { vencimiento: Vencimiento }) {
  const { situacion, venceEn, graciaHasta, dias } = vencimiento
  const { puede } = usePermisos()
  const formato = useFormato()
  const gestiona = puede('plan.gestionar')
  const vencido = situacion === 'VENCIDO'

  if (situacion === 'AL_DIA' || (!vencido && !gestiona)) return null

  return (
    <section
      aria-label="Vencimiento del plan"
      className={cn(
        'grid gap-1 rounded-lg p-3 text-sm',
        vencido ? 'bg-destructive/10 text-destructive' : 'bg-amber-50 text-amber-900',
      )}
    >
      <p>
        {situacion === 'POR_VENCER' && (
          <>
            <strong className="font-medium">Tu plan vence {cuandoVence(dias)}</strong> (
            {formato.fecha(venceEn)}).
          </>
        )}
        {situacion === 'EN_GRACIA' && (
          <>
            <strong className="font-medium">Tu plan venció el {formato.fecha(venceEn)}.</strong>{' '}
            Seguís con el servicio completo hasta el {formato.fecha(graciaHasta)}. Después, tu
            empresa queda en modo consulta.
          </>
        )}
        {vencido && (
          <>
            <strong className="font-medium">Tu empresa está en modo consulta.</strong> El plan
            venció el {formato.fecha(venceEn)}: se puede ver la información, pero no registrar
            operaciones ni hacer cambios. No se borró ningún dato.
          </>
        )}
      </p>
      {gestiona ? (
        <p className="wrap-anywhere">
          Para renovarlo, escribí a{' '}
          <a href={`mailto:${CONTACTO_STOCKAI}`} className="font-medium underline">
            {CONTACTO_STOCKAI}
          </a>
          .{' '}
          <Link to="/plan" className="font-medium underline">
            Ver mi plan
          </Link>
        </p>
      ) : (
        <p>Avisale al dueño de la empresa para que lo renueve.</p>
      )}
    </section>
  )
}
