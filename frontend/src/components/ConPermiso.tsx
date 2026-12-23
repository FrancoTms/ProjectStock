import type { ReactNode } from 'react'
import { usePermisos } from '@/lib/permisos'

type Props = { permisos: string[]; children: ReactNode; sino?: ReactNode }

// Muestra lo que el usuario puede usar. Solo oculta: el backend igual rechaza.
export function ConPermiso({ permisos, children, sino = null }: Props) {
  const { puede, isSuccess } = usePermisos()
  return isSuccess && puede(...permisos) ? children : sino
}
