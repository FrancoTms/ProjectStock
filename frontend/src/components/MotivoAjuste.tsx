import { MensajeCampo } from '@/components/AvisosFormulario'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LARGO_OBSERVACION } from '@/lib/ajustes'
import { ESTILO_SELECT } from '@/lib/estilos'
import { MOTIVOS_AJUSTE, type MotivoDeAjuste } from '@/lib/stock'

// Por qué cambia el stock: el motivo es obligatorio y la observación, opcional. En una
// merma es su tipo.
export function MotivoAjuste<T extends string = MotivoDeAjuste>({
  id,
  motivo,
  observacion,
  error,
  titulo = 'Motivo',
  vacio = 'Elegí un motivo',
  opciones = MOTIVOS_AJUSTE as Record<string, string>,
  onMotivo,
  onObservacion,
}: {
  id: string
  motivo: T | ''
  observacion: string
  error?: string
  titulo?: string
  vacio?: string
  opciones?: Record<string, string>
  onMotivo: (motivo: T | '') => void
  onObservacion: (observacion: string) => void
}) {
  return (
    <>
      <div className="grid content-start gap-1">
        <Label htmlFor={`${id}-motivo`}>{titulo}</Label>
        <select
          id={`${id}-motivo`}
          className={ESTILO_SELECT}
          aria-invalid={!!error}
          value={motivo}
          onChange={(e) => onMotivo(e.target.value as T | '')}
        >
          <option value="">{vacio}</option>
          {Object.entries(opciones).map(([codigo, nombre]) => (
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
