import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { mensajeDeError } from '@/lib/permisos'
import type { Usuario } from '@/lib/sesion'

export function ReenviarVerificacion({ email }: { email: string }) {
  const queryClient = useQueryClient()
  const reenviar = useMutation({
    mutationFn: () => api.post('/auth/verificacion/reenvio'),
    onError: (error) => {
      // Ya se verificó en otra pestaña o dispositivo.
      if (isAxiosError(error) && error.response?.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ['usuario'] })
      }
    },
  })

  if (reenviar.isSuccess) {
    return (
      <p role="status" className="wrap-anywhere">
        Te enviamos un enlace nuevo a {email}. Vence en 24 horas. Revisá también el correo no
        deseado.
      </p>
    )
  }
  return (
    <div className="grid justify-items-start gap-2">
      {reenviar.isError && (
        <p role="alert" className="text-destructive">
          {mensajeDeError(
            reenviar.error,
            'No pudimos enviar el correo. Probá de nuevo en unos minutos.',
          )}
        </p>
      )}
      <Button
        variant="outline"
        size="sm"
        disabled={reenviar.isPending}
        onClick={() => reenviar.mutate()}
      >
        {reenviar.isPending ? 'Enviando…' : 'Enviar otro enlace'}
      </Button>
    </div>
  )
}

// Mientras el correo no esté verificado (HU-01-14).
export function AvisoVerificacion({ usuario }: { usuario: Usuario }) {
  const { email, negocioId } = usuario
  return (
    <section
      aria-label="Verificación de correo"
      className="grid gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
    >
      <p className="wrap-anywhere">
        <strong className="font-medium">Verificá tu correo.</strong> Abrí el enlace que te enviamos
        a {email}.{!negocioId && ' Hasta entonces no podés crear tu empresa.'}
      </p>
      {/* Si cambia el correo, el resultado del reenvío anterior ya no vale. */}
      <ReenviarVerificacion key={email} email={email} />
    </section>
  )
}
