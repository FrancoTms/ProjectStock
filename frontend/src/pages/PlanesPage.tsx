import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { formatearPrecio, type PlanElegido, usePlanElegido, usePlanes } from '@/lib/planes'
import { type Usuario, useToken } from '@/lib/sesion'

export function PlanesPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const token = useToken()
  const planes = usePlanes()
  const usuario = useQuery({
    queryKey: ['usuario'],
    queryFn: async () => (await api.get<Usuario>('/auth/me')).data,
    enabled: !!token,
  })
  const elegido = usePlanElegido(!!token)
  // Con empresa, el plan se cambia desde "Mi plan" (HU-01-41).
  const puedeElegir = !token || (usuario.data && !usuario.data.negocioId)

  const elegir = useMutation({
    mutationFn: async (codigo: string) =>
      (await api.put<PlanElegido>('/planes/elegido', { plan: codigo })).data,
    onSuccess: (datos) => {
      queryClient.setQueryData(['plan-elegido'], datos)
      return navigate('/empresa/nueva')
    },
  })

  const alElegir = (codigo: string) =>
    token ? elegir.mutate(codigo) : navigate(`/registro?plan=${codigo}`)

  return (
    <div className="min-h-svh bg-slate-100">
      <header className="flex items-center justify-between gap-4 border-b bg-background px-6 py-3">
        <Link to="/" className="font-medium">
          StockAI
        </Link>
        <Button variant="outline" asChild>
          {token ? <Link to="/panel">Ir al panel</Link> : <Link to="/login">Iniciar sesión</Link>}
        </Button>
      </header>
      <main className="mx-auto grid max-w-5xl gap-6 p-6">
        <div>
          <h1 className="text-2xl font-medium">Planes de StockAI</h1>
          <p className="text-muted-foreground">Compará qué incluye cada plan y elegí el tuyo.</p>
        </div>
        {planes.isPending && <p>Cargando…</p>}
        {planes.isError && (
          <p role="alert">No pudimos cargar los planes. Probá recargar la página.</p>
        )}
        {elegir.isError && (
          <p role="alert" className="text-destructive">
            No pudimos guardar tu elección. Probá de nuevo en unos minutos.
          </p>
        )}
        {planes.data && (
          <div className="overflow-x-auto rounded-xl border bg-background">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <caption className="sr-only">Comparación de planes</caption>
              <thead>
                <tr className="border-b align-top">
                  <th scope="col" className="w-1/4 p-4 font-normal text-muted-foreground">
                    Qué incluye
                  </th>
                  {planes.data.map((plan) => (
                    <th key={plan.codigo} scope="col" className="p-4">
                      <span className="block text-lg font-medium">{plan.nombre}</span>
                      <span className="block font-normal text-muted-foreground">
                        {plan.descripcion}
                      </span>
                      <span className="mt-2 block text-base">
                        {formatearPrecio(plan.precioMensual)}
                      </span>
                      {elegido.data?.plan?.codigo === plan.codigo && (
                        <span className="mt-2 inline-block rounded-full bg-green-50 px-2 py-0.5 text-sm font-normal text-green-800">
                          Tu elección
                        </span>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-b">
                  <th scope="row" className="p-4 font-normal">
                    Usuarios
                  </th>
                  {planes.data.map((plan) => (
                    <td key={plan.codigo} className="p-4">
                      {plan.usuariosDescripcion}
                    </td>
                  ))}
                </tr>
                {planes.data[0]?.caracteristicas.map(({ titulo }, fila) => (
                  <tr key={titulo} className="border-b">
                    <th scope="row" className="p-4 font-normal">
                      {titulo}
                    </th>
                    {planes.data.map((plan) => (
                      <td key={plan.codigo} className="p-4">
                        {plan.caracteristicas[fila]?.valor}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {puedeElegir && (
                <tfoot>
                  <tr>
                    <td />
                    {planes.data.map((plan) => (
                      <td key={plan.codigo} className="p-4">
                        <Button
                          className="w-full"
                          disabled={elegir.isPending}
                          onClick={() => alElegir(plan.codigo)}
                        >
                          Elegir {plan.nombre}
                        </Button>
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </main>
    </div>
  )
}
