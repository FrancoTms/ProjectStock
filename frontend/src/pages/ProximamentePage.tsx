import type { ItemMenu } from '@/lib/menu'

// Pantallas del menú que todavía no se programaron.
export function ProximamentePage({ item }: { item: ItemMenu }) {
  const Icono = item.icono
  return (
    <div className="grid min-h-[60vh] place-content-center justify-items-center gap-3 p-6 text-center">
      <Icono className="size-8 text-muted-foreground" aria-hidden />
      <h1 className="text-xl font-medium">{item.titulo}</h1>
      <p className="max-w-sm text-muted-foreground">Esta sección todavía está en desarrollo.</p>
    </div>
  )
}
