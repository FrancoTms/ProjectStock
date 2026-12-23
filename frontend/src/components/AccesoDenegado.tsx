import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'

export function AccesoDenegado() {
  return (
    <div className="grid min-h-[60vh] place-content-center justify-items-center gap-3 p-6 text-center">
      <h1 className="text-xl font-medium">Acceso denegado</h1>
      <p className="max-w-sm text-muted-foreground">
        Tu rol no tiene permiso para ver esta pantalla. Si lo necesitás, pedíselo a un
        administrador de tu empresa.
      </p>
      <Button asChild>
        <Link to="/panel">Volver al panel</Link>
      </Button>
    </div>
  )
}
