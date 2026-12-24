import { useDeferredValue, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatearFecha } from '@/lib/fechas'
import { crearFormato } from '@/lib/formato'
import { usePlanesPlataforma } from '@/lib/planes-plataforma'
import {
  type EmpresaCliente,
  ESTADOS,
  SITUACIONES,
  useEmpresasClientes,
} from '@/lib/plataforma'

const SELECT = 'h-9 rounded-md border border-input bg-background px-2 text-sm'

export function EstadoEmpresa({ estado }: { estado: EmpresaCliente['estado'] }) {
  const color = {
    ACTIVO: 'text-foreground',
    PENDIENTE: 'font-medium text-amber-700',
    SUSPENDIDO: 'font-medium text-destructive',
    BAJA: 'font-medium text-destructive',
  }[estado]
  return <span className={color}>{ESTADOS[estado]}</span>
}

// Hasta cuándo está pago el plan y, si hay que cobrarle, en qué situación está.
export function VencimientoEmpresa({
  empresa: { vencimiento, zonaHoraria },
}: {
  empresa: EmpresaCliente
}) {
  const { situacion, venceEn } = vencimiento
  if (!venceEn) return 'Sin vencimiento'
  return (
    <>
      {crearFormato({ zonaHoraria }).fecha(venceEn)}
      {situacion !== 'AL_DIA' && (
        <span
          className={`block text-xs font-medium ${situacion === 'POR_VENCER' ? 'text-amber-700' : 'text-destructive'}`}
        >
          {SITUACIONES[situacion]}
        </span>
      )}
    </>
  )
}

// Empresas clientes de StockAI (HU-01-36).
export function EmpresasClientesPage() {
  const [buscar, setBuscar] = useState('')
  const [estado, setEstado] = useState('')
  const [plan, setPlan] = useState('')
  const filtros = { buscar: useDeferredValue(buscar.trim()), estado, plan }
  const empresas = useEmpresasClientes(filtros)
  const planes = usePlanesPlataforma()

  return (
    <Card>
      <CardHeader>
        <CardTitle>Empresas</CardTitle>
        <CardDescription>
          Activá los planes solicitados, registrá los pagos, cambiá el plan o suspendé una empresa.
        </CardDescription>
        <CardAction>
          <Button asChild>
            <Link to="/plataforma/empresas/nueva">Nueva empresa</Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="grid gap-2">
            <Label htmlFor="buscar">Buscar</Label>
            <Input
              id="buscar"
              type="search"
              placeholder="Nombre, razón social o CUIT"
              className="w-64"
              value={buscar}
              onChange={(e) => setBuscar(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="estado">Estado</Label>
            <select
              id="estado"
              className={SELECT}
              value={estado}
              onChange={(e) => setEstado(e.target.value)}
            >
              <option value="">Todos</option>
              {Object.entries(ESTADOS).map(([valor, texto]) => (
                <option key={valor} value={valor}>
                  {texto}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="plan">Plan</Label>
            <select
              id="plan"
              className={SELECT}
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
            >
              <option value="">Todos</option>
              {planes.data?.planes.map((p) => (
                <option key={p.codigo} value={p.codigo}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>

        {empresas.isPending && <p>Cargando…</p>}
        {empresas.isError && (
          <p role="alert" className="text-destructive">
            No pudimos cargar las empresas. Probá de nuevo en unos minutos.
          </p>
        )}
        {empresas.data?.length === 0 && (
          <p className="text-muted-foreground">No hay empresas que coincidan con la búsqueda.</p>
        )}
        {!!empresas.data?.length && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-2 font-normal">Empresa</th>
                  <th className="py-2 font-normal">CUIT</th>
                  <th className="py-2 font-normal">Estado</th>
                  <th className="py-2 font-normal">Plan</th>
                  <th className="py-2 font-normal">Vence</th>
                  <th className="py-2 text-right font-normal">Usuarios</th>
                  <th className="py-2 pl-4 font-normal">Alta</th>
                  <th className="py-2 font-normal">Último acceso</th>
                  <th className="py-2 font-normal">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {empresas.data.map((empresa) => (
                  <tr key={empresa.id} className="border-t">
                    <td className="py-2">
                      <Link
                        to={`/plataforma/empresas/${empresa.id}`}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {empresa.nombre}
                      </Link>
                      {empresa.razonSocial && (
                        <span className="block text-xs text-muted-foreground">
                          {empresa.razonSocial}
                        </span>
                      )}
                    </td>
                    <td className="py-2">{empresa.cuit ?? '—'}</td>
                    <td className="py-2">
                      <EstadoEmpresa estado={empresa.estado} />
                    </td>
                    <td className="py-2">
                      {empresa.plan?.nombre ?? 'Sin plan'}
                      {empresa.planSolicitado && (
                        <span className="block text-xs font-medium text-primary">
                          Solicitó {empresa.planSolicitado.nombre}
                        </span>
                      )}
                    </td>
                    <td className="py-2">
                      <VencimientoEmpresa empresa={empresa} />
                    </td>
                    <td className="py-2 text-right">{empresa.usuarios}</td>
                    <td className="py-2 pl-4">{formatearFecha(empresa.creadoEn)}</td>
                    <td className="py-2">{formatearFecha(empresa.ultimoAcceso, true)}</td>
                    <td className="py-2 text-right">
                      {/* El cambio de plan y la suspensión se hacen en el detalle. */}
                      <Button
                        asChild
                        size="sm"
                        variant={empresa.planSolicitado ? 'default' : 'outline'}
                      >
                        <Link to={`/plataforma/empresas/${empresa.id}`}>
                          {empresa.planSolicitado ? 'Revisar pedido' : 'Gestionar'}
                        </Link>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
