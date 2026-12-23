import { type FormEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type Props = {
  error?: string
  enviando: boolean
  onEnviar: (codigo: string) => void
  onVolver: () => void
}

// Segundo paso del inicio de sesión (HU-01-16).
export function CodigoIngreso({ error, enviando, onEnviar, onVolver }: Props) {
  const [codigo, setCodigo] = useState('')
  // Solo cambia el texto y el teclado: el backend acepta los dos en el mismo campo.
  const [recuperacion, setRecuperacion] = useState(false)
  const enviar = (evento: FormEvent) => {
    evento.preventDefault()
    onEnviar(codigo)
  }

  return (
    <form noValidate className="grid gap-4" onSubmit={enviar}>
      <div className="grid gap-2">
        <Label htmlFor="codigo">
          {recuperacion ? 'Código de recuperación' : 'Código de verificación'}
        </Label>
        <Input
          key={recuperacion ? 'recuperacion' : 'app'}
          id="codigo"
          inputMode={recuperacion ? 'text' : 'numeric'}
          autoComplete={recuperacion ? 'off' : 'one-time-code'}
          autoCapitalize="characters"
          maxLength={20}
          autoFocus
          aria-invalid={!!error}
          aria-describedby="codigo-texto"
          value={codigo}
          onChange={(evento) => setCodigo(evento.target.value)}
        />
        <p id="codigo-texto" className="text-muted-foreground">
          {recuperacion
            ? 'Uno de los que guardaste al activar la verificación. Sirve una sola vez.'
            : 'Los 6 números que muestra tu app de autenticación.'}
        </p>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={!codigo.trim() || enviando}>
        {enviando ? 'Comprobando…' : 'Continuar'}
      </Button>
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="link" className="px-0" onClick={onVolver}>
          Volver
        </Button>
        <Button
          type="button"
          variant="link"
          className="px-0"
          onClick={() => {
            setRecuperacion(!recuperacion)
            setCodigo('')
          }}
        >
          {recuperacion ? 'Usar la app de autenticación' : 'Usar un código de recuperación'}
        </Button>
      </div>
    </form>
  )
}
