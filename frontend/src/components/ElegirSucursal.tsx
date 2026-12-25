import { AvisoError } from '@/components/AvisosFormulario'
import { Vacio } from '@/components/Listado'
import { Label } from '@/components/ui/label'
import { ESTILO_SELECT } from '@/lib/estilos'
import type { useSucursalParaOperar } from '@/lib/sucursales'

type Props = Pick<
  ReturnType<typeof useSucursalParaOperar>,
  'activa' | 'operables' | 'elegida' | 'onElegir'
> & {
  // Lo que se hace con el stock: "cargar", "ajustar".
  para: string
  titulo?: string
}

// Pide la sucursal si arriba se ven todas, o explica por qué no se puede operar.
export function ElegirSucursal({
  activa,
  operables,
  elegida,
  onElegir,
  para,
  titulo = 'Sucursal',
}: Props) {
  return (
    <>
      {activa.isPending && <p>Cargando…</p>}
      {activa.isError && (
        <AvisoError
          error={activa.error}
          generico="No pudimos cargar tus sucursales. Probá de nuevo en unos minutos."
        />
      )}
      {activa.data && !activa.data.sucursal && operables.length > 1 && (
        <div className="grid justify-items-start gap-2">
          <Label htmlFor="sucursal-operar">{titulo}</Label>
          <select
            id="sucursal-operar"
            className={ESTILO_SELECT}
            value={elegida}
            onChange={(e) => onElegir(e.target.value)}
          >
            <option value="">Elegí una sucursal</option>
            {operables.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>
        </div>
      )}
      {activa.data?.disponibles.length === 0 && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle={`Pedile a un administrador que te asigne la tuya para ${para} su stock.`}
        />
      )}
      {activa.data?.sucursal?.soloConsulta && (
        <Vacio
          titulo="Tu plan no incluye esta sucursal"
          detalle={`Podés consultar su stock, pero no ${para}lo. Elegí otra en la barra superior.`}
        />
      )}
    </>
  )
}
