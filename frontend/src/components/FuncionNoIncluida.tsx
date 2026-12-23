import { Lock } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'

type Props = { plan?: string; descripcion: string; esAdministrador: boolean }

// Lo que el plan de la empresa no incluye (HU-01-25 y HU-01-39).
export function FuncionNoIncluida({ plan, descripcion, esAdministrador }: Props) {
  return (
    <div className="grid min-h-[60vh] place-content-center justify-items-center gap-3 p-6 text-center">
      <Lock className="size-8 text-muted-foreground" aria-hidden />
      <h1 className="text-xl font-medium">No incluido en tu plan</h1>
      <p className="max-w-sm text-muted-foreground">
        {plan
          ? `Tu plan ${plan} no incluye ${descripcion}.`
          : `Tu empresa no tiene un plan con ${descripcion}.`}{' '}
        {esAdministrador
          ? 'En la comparación de planes ves cuál lo incluye.'
          : 'Si lo necesitás, hablá con un administrador de tu empresa.'}
      </p>
      {esAdministrador && (
        <Button asChild>
          <Link to="/planes">Ver planes</Link>
        </Button>
      )}
    </div>
  )
}
