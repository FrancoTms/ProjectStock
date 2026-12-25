import { MensajeCampo } from '@/components/AvisosFormulario'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LARGO_OBSERVACION } from '@/lib/ajustes'
import { ESTILO_SELECT } from '@/lib/estilos'
import { type Motivo, MOTIVOS } from '@/lib/stock'

// Por qué se ajusta el stock: el motivo es obligatorio y la observación, opcional.
export function MotivoAjuste({
  id,
  motivo,
  observacion,
  error,
  onMotivo,
  onObservacion,
}: {
  id: string
  motivo: Motivo | ''
  observacion: string
  error?: string
  onMotivo: (motivo: Motivo | '') => void
  onObservacion: (observacion: string) => void
}) {
  return (
    <>
      <div className="grid content-start gap-1">
        <Label htmlFor={`${id}-motivo`}>Motivo</Label>
        <select
          id={`${id}-motivo`}
          className={ESTILO_SELECT}
          aria-invalid={!!error}
          value={motivo}
          onChange={(e) => onMotivo(e.target.value as Motivo | '')}
        >
          <option value="">Elegí un motivo</option>
          {Object.entries(MOTIVOS).map(([codigo, nombre]) => (
            <option key={codigo} value={codigo}>
              {nombre}
            </option>
          ))}
        </select>
        <MensajeCampo error={error} />
      </div>
      <div className="grid min-w-52 flex-1 content-start gap-1">
        <Label htmlFor={`${id}-observacion`}>Observación (opcional)</Label>
        <Input
          id={`${id}-observacion`}
          autoComplete="off"
          maxLength={LARGO_OBSERVACION}
          value={observacion}
          onChange={(e) => onObservacion(e.target.value)}
        />
      </div>
    </>
  )
}
