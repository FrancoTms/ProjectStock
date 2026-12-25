import type { UseFormRegisterReturn } from 'react-hook-form'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { buscarMarca, useMarcas } from '@/lib/marcas'

// Elige una marca de las que hay o escribe una nueva, que se crea al guardar el
// producto (HU-02-07).
export function CampoMarca({
  valor,
  error,
  registro,
}: {
  valor: string
  error?: string
  registro: UseFormRegisterReturn
}) {
  const { data: marcas, isError } = useMarcas()
  const nombre = valor.trim()
  const existente = marcas && buscarMarca(marcas, nombre)
  const ayuda = () => {
    if (!nombre) return 'Elegí una de la lista o escribí una nueva.'
    if (!marcas) return isError ? 'Si todavía no existe, la creamos al guardar.' : undefined
    if (!existente) return 'Es una marca nueva: la creamos al guardar.'
    if (existente.nombre === nombre) return undefined
    return `Vamos a usar ${existente.nombre}, que ya existe.`
  }
  return (
    <div className="grid content-start gap-2">
      <Label htmlFor="marca">Marca</Label>
      <Input
        id="marca"
        list="marcas"
        autoComplete="off"
        aria-invalid={!!error}
        aria-describedby="marca-ayuda"
        {...registro}
      />
      <datalist id="marcas">
        {marcas?.map(({ id, nombre }) => <option key={id} value={nombre} />)}
      </datalist>
      <div id="marca-ayuda" aria-live="polite">
        <MensajeCampo error={error} ayuda={ayuda()} />
      </div>
    </div>
  )
}
