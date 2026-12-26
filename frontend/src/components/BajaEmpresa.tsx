import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { AvisoError } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { descargar } from '@/lib/descargas'
import { usePermisos } from '@/lib/permisos'

// El Dueño se lleva sus datos y da de baja la empresa (HU-01-33).
export function BajaEmpresa({ empresa }: { empresa: string }) {
  const { data: permisos } = usePermisos()
  const [abierta, setAbierta] = useState(false)

  if (permisos?.rol?.clave !== 'DUENO') return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Dar de baja la empresa</CardTitle>
        <CardDescription>
          Para dejar de usar StockAI. Antes podés descargar tus datos.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        <Descarga />
        {abierta ? (
          <Formulario empresa={empresa} onCancelar={() => setAbierta(false)} />
        ) : (
          <div>
            <Button variant="outline" onClick={() => setAbierta(true)}>
              Quiero dar de baja la empresa
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

const FORMATOS = {
  xlsx: { texto: 'Descargar en Excel', archivo: 'datos-de-la-empresa.xlsx' },
  csv: { texto: 'Descargar en CSV', archivo: 'datos-de-la-empresa.zip' },
} as const

type Formato = keyof typeof FORMATOS

function Descarga() {
  const bajar = useMutation({
    mutationFn: (formato: Formato) =>
      descargar('/empresas/actual/exportacion', FORMATOS[formato].archivo, { formato }),
  })

  return (
    <div className="grid gap-2">
      <p>
        Tus productos con el stock de cada sucursal y todos los movimientos. En CSV son dos
        archivos dentro de un .zip.
      </p>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(FORMATOS) as Formato[]).map((formato) => (
          <Button
            key={formato}
            variant="outline"
            disabled={bajar.isPending}
            onClick={() => bajar.mutate(formato)}
          >
            <Download aria-hidden />
            {bajar.isPending && bajar.variables === formato
              ? 'Descargando…'
              : FORMATOS[formato].texto}
          </Button>
        ))}
      </div>
      {bajar.isError && (
        <AvisoError
          error={bajar.error}
          generico="No pudimos descargar tus datos. Probá de nuevo en unos minutos."
        />
      )}
    </div>
  )
}

function Formulario({ empresa, onCancelar }: { empresa: string; onCancelar: () => void }) {
  const queryClient = useQueryClient()
  const [nombre, setNombre] = useState('')
  const [password, setPassword] = useState('')

  const darDeBaja = useMutation({
    mutationFn: () => api.post('/empresas/actual/baja', { nombre, password }),
    // La app pasa a mostrar el aviso de empresa dada de baja.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['usuario'] }),
  })
  const enviar = (evento: FormEvent) => {
    evento.preventDefault()
    darDeBaja.mutate()
  }

  return (
    <form noValidate className="grid gap-4" onSubmit={enviar}>
      <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
        Al confirmar, nadie de la empresa va a poder ingresar, tampoco vos. Durante 30 días podés
        pedirle a StockAI que revierta la baja, con todos tus datos como están.
      </p>
      <div className="grid gap-2">
        <Label htmlFor="baja-nombre" className="block leading-normal wrap-anywhere">
          Para confirmar, escribí el nombre de la empresa: <strong>{empresa}</strong>
        </Label>
        <Input
          id="baja-nombre"
          autoComplete="off"
          value={nombre}
          onChange={(evento) => setNombre(evento.target.value)}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="baja-password">Tu contraseña actual</Label>
        <Input
          id="baja-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(evento) => setPassword(evento.target.value)}
        />
      </div>
      {darDeBaja.isError && (
        <AvisoError
          error={darDeBaja.error}
          generico="No pudimos dar de baja la empresa. Probá de nuevo en unos minutos."
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant="destructive"
          disabled={nombre.trim() !== empresa.trim() || !password || darDeBaja.isPending}
        >
          {darDeBaja.isPending ? 'Dando de baja…' : 'Dar de baja la empresa'}
        </Button>
        <Button variant="ghost" type="button" disabled={darDeBaja.isPending} onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}
