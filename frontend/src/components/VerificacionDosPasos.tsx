import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'

type Estado = { activadaEn: string | null; codigosRestantes: number }
type Inicio = { secreto: string; uri: string }

const CLAVE_ESTADO = ['dos-pasos']
const POCOS_CODIGOS = 3

// Segundo factor para la cuenta propia (HU-01-16).
export function VerificacionDosPasos() {
  const { data: permisos } = usePermisos()
  // Los códigos se muestran una única vez: quedan acá hasta que se confirma que
  // se guardaron.
  const [codigos, setCodigos] = useState<string[] | null>(null)
  const [desactivada, setDesactivada] = useState(false)
  const estado = useQuery({
    queryKey: CLAVE_ESTADO,
    queryFn: async () => (await api.get<Estado>('/auth/dos-pasos')).data,
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Verificación en dos pasos</CardTitle>
        <CardDescription>
          Además de tu contraseña, al iniciar sesión se pide un código de tu celular. Así nadie
          entra aunque la averigüe.
          {permisos?.rol?.clave === 'DUENO' &&
            !estado.data?.activadaEn &&
            ' Te la recomendamos especialmente: como Dueño, tu cuenta accede a toda la información de la empresa.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {estado.isPending && <p>Cargando…</p>}
        {estado.isError && (
          <p role="alert">No pudimos cargar este dato. Probá recargar la página.</p>
        )}
        {codigos ? (
          <CodigosRecuperacion codigos={codigos} onListo={() => setCodigos(null)} />
        ) : estado.data?.activadaEn ? (
          <Activa estado={estado.data} onDesactivada={() => setDesactivada(true)} />
        ) : (
          estado.data && (
            <Activar
              desactivada={desactivada}
              onActivada={(nuevos) => {
                setDesactivada(false)
                setCodigos(nuevos)
              }}
            />
          )
        )}
      </CardContent>
    </Card>
  )
}

function Activar({
  desactivada,
  onActivada,
}: {
  desactivada: boolean
  onActivada: (codigos: string[]) => void
}) {
  const queryClient = useQueryClient()
  const [codigo, setCodigo] = useState('')
  const iniciar = useMutation({
    mutationFn: async () => (await api.post<Inicio>('/auth/dos-pasos/inicio')).data,
    // Pudo activarse en otra pestaña.
    onError: () => void queryClient.invalidateQueries({ queryKey: CLAVE_ESTADO }),
  })
  const confirmar = useMutation({
    mutationFn: async () =>
      (
        await api.post<{ codigosRecuperacion: string[] }>('/auth/dos-pasos/confirmacion', {
          codigo,
        })
      ).data.codigosRecuperacion,
    onSuccess: (codigos) => {
      onActivada(codigos)
      void queryClient.invalidateQueries({ queryKey: CLAVE_ESTADO })
    },
  })
  const enviar = (evento: FormEvent) => {
    evento.preventDefault()
    confirmar.mutate()
  }

  if (!iniciar.data) {
    return (
      <div className="grid gap-4">
        {desactivada && (
          <p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">
            Desactivamos la verificación en dos pasos.
          </p>
        )}
        {iniciar.isError && (
          <AvisoError
            error={iniciar.error}
            generico="No pudimos empezar la activación. Probá de nuevo en unos minutos."
          />
        )}
        <Button disabled={iniciar.isPending} onClick={() => iniciar.mutate()}>
          {iniciar.isPending ? 'Preparando…' : 'Activar'}
        </Button>
      </div>
    )
  }

  const { secreto, uri } = iniciar.data
  return (
    <form noValidate className="grid gap-4" onSubmit={enviar}>
      <p>
        1. Escaneá este código con una app de autenticación, como Google Authenticator o Microsoft
        Authenticator.
      </p>
      <QRCodeSVG
        value={uri}
        size={192}
        level="M"
        marginSize={4}
        title="Código QR para la app de autenticación"
        className="justify-self-center rounded-lg border"
      />
      <div className="grid gap-1 text-muted-foreground">
        <p>¿No podés escanearlo? Escribí esta clave en la app:</p>
        <p className="font-mono text-foreground wrap-anywhere">
          {secreto.match(/.{1,4}/g)?.join(' ')}
        </p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="codigo-activacion">2. Ingresá el código de 6 números que muestra</Label>
        <Input
          id="codigo-activacion"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={10}
          value={codigo}
          onChange={(evento) => setCodigo(evento.target.value)}
        />
      </div>
      {confirmar.isError && (
        <AvisoError
          error={confirmar.error}
          generico="No pudimos activarla. Probá de nuevo en unos minutos."
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!codigo.trim() || confirmar.isPending}>
          {confirmar.isPending ? 'Comprobando…' : 'Confirmar y activar'}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={confirmar.isPending}
          onClick={() => {
            iniciar.reset()
            confirmar.reset()
            setCodigo('')
          }}
        >
          Cancelar
        </Button>
      </div>
    </form>
  )
}

function CodigosRecuperacion({ codigos, onListo }: { codigos: string[]; onListo: () => void }) {
  const [copiados, setCopiados] = useState(false)
  const texto = codigos.join('\n')

  const descargar = () => {
    const url = URL.createObjectURL(
      new Blob([`Códigos de recuperación de StockAI\nCada uno sirve una sola vez.\n\n${texto}\n`], {
        type: 'text/plain',
      }),
    )
    const enlace = document.createElement('a')
    enlace.href = url
    enlace.download = 'stockai-codigos-de-recuperacion.txt'
    enlace.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="grid gap-4">
      <p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">
        La verificación en dos pasos está activa.
      </p>
      <p>
        <strong className="font-medium">Guardá estos códigos de recuperación.</strong> Si perdés el
        celular, son la única forma de entrar. Cada uno sirve una sola vez y no los vamos a volver a
        mostrar.
      </p>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-muted p-3 text-center font-mono">
        {codigos.map((codigo) => (
          <li key={codigo}>{codigo}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={() =>
            void navigator.clipboard.writeText(texto).then(
              () => setCopiados(true),
              () => setCopiados(false),
            )
          }
        >
          {copiados ? 'Copiados' : 'Copiar'}
        </Button>
        <Button variant="outline" onClick={descargar}>
          Descargar
        </Button>
        <Button onClick={onListo}>Ya los guardé</Button>
      </div>
    </div>
  )
}

function Activa({ estado, onDesactivada }: { estado: Estado; onDesactivada: () => void }) {
  const queryClient = useQueryClient()
  const formato = useFormato()
  const [desactivando, setDesactivando] = useState(false)
  const [password, setPassword] = useState('')
  const desactivar = useMutation({
    mutationFn: () => api.post('/auth/dos-pasos/desactivacion', { password }),
    onSuccess: () => {
      onDesactivada()
      return queryClient.invalidateQueries({ queryKey: CLAVE_ESTADO })
    },
  })
  const enviar = (evento: FormEvent) => {
    evento.preventDefault()
    desactivar.mutate()
  }
  const { activadaEn, codigosRestantes } = estado

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-800">Activa</span>
          Desde el {formato.fecha(activadaEn)}
        </p>
        <p className="text-muted-foreground">
          Códigos de recuperación sin usar: {codigosRestantes}
        </p>
      </div>
      {codigosRestantes <= POCOS_CODIGOS && (
        <p role="status" className="rounded-lg bg-amber-50 p-3 text-amber-900">
          Te quedan pocos códigos de recuperación. Para tener nuevos, desactivala y volvé a
          activarla.
        </p>
      )}
      <p className="text-muted-foreground">
        Las sesiones que ya estaban abiertas siguen abiertas.{' '}
        <Link to="/sesiones" className="text-foreground underline underline-offset-4">
          Revisar sesiones activas
        </Link>
      </p>
      {desactivando ? (
        <form noValidate className="grid gap-4" onSubmit={enviar}>
          <div className="grid gap-2">
            <Label htmlFor="password-dos-pasos">Contraseña actual</Label>
            <Input
              id="password-dos-pasos"
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(evento) => setPassword(evento.target.value)}
            />
          </div>
          {desactivar.isError && (
            <AvisoError
              error={desactivar.error}
              generico="No pudimos desactivarla. Probá de nuevo en unos minutos."
            />
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant="destructive"
              disabled={!password || desactivar.isPending}
            >
              {desactivar.isPending ? 'Desactivando…' : 'Desactivar'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={desactivar.isPending}
              onClick={() => {
                setDesactivando(false)
                setPassword('')
                desactivar.reset()
              }}
            >
              Cancelar
            </Button>
          </div>
        </form>
      ) : (
        <Button variant="outline" onClick={() => setDesactivando(true)}>
          Desactivar
        </Button>
      )}
    </div>
  )
}
