import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  type Cambio,
  diferenciaDeListas,
  type FiltrosActividad,
  type Registro,
  textoDeValor,
  useActividad,
  useOpcionesActividad,
} from '@/lib/actividad'
import { mensajeDeError } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'

const SELECT = 'h-8 w-full rounded-lg border border-input bg-background px-2 text-sm'

const SIN_FILTROS: FiltrosActividad = { usuario: '', desde: '', hasta: '', modulo: '', accion: '' }

function Filtros({
  filtros,
  onCambiar,
}: {
  filtros: FiltrosActividad
  onCambiar: (filtros: FiltrosActividad) => void
}) {
  const { data } = useOpcionesActividad()
  const modulos = data?.modulos ?? []
  const cambiar = (cambio: Partial<FiltrosActividad>) => onCambiar({ ...filtros, ...cambio })
  const elegirModulo = (modulo: string) => {
    // Si la acción elegida no es de ese módulo, no quedaría nada para mostrar.
    const acciones = modulos.find((m) => m.codigo === modulo)?.acciones
    const sigue = !acciones || acciones.some((a) => a.codigo === filtros.accion)
    cambiar({ modulo, accion: sigue ? filtros.accion : '' })
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <div className="grid gap-2">
        <Label htmlFor="usuario">Usuario</Label>
        <select
          id="usuario"
          className={SELECT}
          value={filtros.usuario}
          onChange={(e) => cambiar({ usuario: e.target.value })}
        >
          <option value="">Todos</option>
          {data?.usuarios.map((usuario) => (
            <option key={usuario.id} value={usuario.id}>
              {usuario.nombre}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="modulo">Módulo</Label>
        <select
          id="modulo"
          className={SELECT}
          value={filtros.modulo}
          onChange={(e) => elegirModulo(e.target.value)}
        >
          <option value="">Todos</option>
          {modulos.map((modulo) => (
            <option key={modulo.codigo} value={modulo.codigo}>
              {modulo.nombre}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="accion">Acción</Label>
        <select
          id="accion"
          className={SELECT}
          value={filtros.accion}
          onChange={(e) => cambiar({ accion: e.target.value })}
        >
          <option value="">Todas</option>
          {modulos
            .filter((modulo) => !filtros.modulo || modulo.codigo === filtros.modulo)
            .map((modulo) => (
              <optgroup key={modulo.codigo} label={modulo.nombre}>
                {modulo.acciones.map((accion) => (
                  <option key={accion.codigo} value={accion.codigo}>
                    {accion.nombre}
                  </option>
                ))}
              </optgroup>
            ))}
        </select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="desde">Desde</Label>
        <Input
          id="desde"
          type="date"
          max={filtros.hasta || undefined}
          value={filtros.desde}
          onChange={(e) => cambiar({ desde: e.target.value })}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="hasta">Hasta</Label>
        <Input
          id="hasta"
          type="date"
          min={filtros.desde || undefined}
          value={filtros.hasta}
          onChange={(e) => cambiar({ hasta: e.target.value })}
        />
      </div>
      {Object.values(filtros).some(Boolean) && (
        <Button
          variant="outline"
          className="self-end justify-self-start"
          onClick={() => onCambiar(SIN_FILTROS)}
        >
          Quitar filtros
        </Button>
      )}
    </div>
  )
}

function ValorCambiado({ cambio }: { cambio: Cambio }) {
  const formato = useFormato()
  const { campo, antes, despues } = cambio
  const listas = diferenciaDeListas(cambio)
  if (listas) {
    return (
      <>
        {listas.agregados.length > 0 && <span>agregó {listas.agregados.join(', ')}</span>}
        {listas.agregados.length > 0 && listas.quitados.length > 0 && '; '}
        {listas.quitados.length > 0 && <span>quitó {listas.quitados.join(', ')}</span>}
      </>
    )
  }
  // En un alta no hay valor anterior.
  if (antes === null) return textoDeValor(campo, despues, formato.importe)
  return (
    <>
      <span className="text-muted-foreground line-through">
        <span className="sr-only">antes </span>
        {textoDeValor(campo, antes, formato.importe)}
      </span>
      {/* Al borrar el dato no queda valor nuevo. */}
      {despues !== null && (
        <>
          {' '}
          <span aria-hidden>→</span>
          <span className="sr-only">, ahora</span> {textoDeValor(campo, despues, formato.importe)}
        </>
      )}
    </>
  )
}

function Fila({ registro }: { registro: Registro }) {
  const formato = useFormato()
  return (
    <tr className="border-t align-top">
      <td className="py-3 pr-4 whitespace-nowrap">{formato.fecha(registro.creadoEn, true)}</td>
      <td className="py-3 pr-4 wrap-anywhere">{registro.autor}</td>
      <td className="py-3 pr-4">
        {registro.accion}
        {registro.entidad && (
          <span className="block wrap-anywhere text-muted-foreground">{registro.entidad}</span>
        )}
      </td>
      <td className="py-3">
        {registro.cambios.length > 0 ? (
          <ul className="grid gap-1">
            {registro.cambios.map((cambio) => (
              <li key={cambio.campo} className="wrap-anywhere">
                <span className="text-muted-foreground">{cambio.nombre}:</span>{' '}
                <ValorCambiado cambio={cambio} />
              </li>
            ))}
          </ul>
        ) : (
          '—'
        )}
      </td>
    </tr>
  )
}

function Lista({ filtros }: { filtros: FiltrosActividad }) {
  const actividad = useActividad(filtros)
  if (actividad.isPending) return <p>Cargando…</p>
  if (actividad.isError) {
    return (
      <p role="alert" className="text-destructive">
        {mensajeDeError(
          actividad.error,
          'No pudimos cargar el registro. Probá de nuevo en unos minutos.',
        )}
      </p>
    )
  }
  const registros = actividad.data.pages.flatMap((pagina) => pagina.registros)
  if (registros.length === 0) {
    return (
      <p className="text-muted-foreground">
        {Object.values(filtros).some(Boolean)
          ? 'No hay actividad que coincida con los filtros.'
          : 'Todavía no hay actividad registrada.'}
      </p>
    )
  }

  return (
    <div className="grid gap-4">
      {/* relative: contiene los textos sr-only, que si no ensanchan la página. */}
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-2xl text-sm">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="py-2 pr-4 font-normal">Fecha</th>
              <th className="py-2 pr-4 font-normal">Quién</th>
              <th className="py-2 pr-4 font-normal">Qué hizo</th>
              <th className="py-2 font-normal">Detalle</th>
            </tr>
          </thead>
          <tbody>
            {registros.map((registro) => (
              <Fila key={registro.id} registro={registro} />
            ))}
          </tbody>
        </table>
      </div>
      {actividad.hasNextPage && (
        <Button
          variant="outline"
          className="justify-self-center"
          disabled={actividad.isFetchingNextPage}
          onClick={() => actividad.fetchNextPage()}
        >
          Ver anteriores
        </Button>
      )}
    </div>
  )
}

// Quién hizo cada acción importante y cuándo (HU-01-31). Solo se consulta.
export function ActividadPage() {
  const [filtros, setFiltros] = useState(SIN_FILTROS)
  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <h1 className="text-xl font-medium">Registro de actividad</h1>
      <Card>
        <CardHeader>
          <CardTitle>Quién hizo cada cambio</CardTitle>
          <CardDescription>
            Los cambios en usuarios, roles, empresa, sucursales, productos y stock, del más nuevo al más viejo. No se
            pueden editar ni borrar.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          <Filtros filtros={filtros} onCambiar={setFiltros} />
          <Lista filtros={filtros} />
        </CardContent>
      </Card>
    </div>
  )
}
