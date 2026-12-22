import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/api'

export function InicioPage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: async () => (await api.get('/health')).data,
  })

  return (
    <div className="flex min-h-svh items-center justify-center bg-slate-100 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>StockAI 📦</CardTitle>
        </CardHeader>
        <CardContent>
          {health.isPending && <p>Conectando con la API…</p>}
          {health.isError && <p className="text-red-600">❌ No se pudo conectar con la API</p>}
          {health.data && <p className="text-green-700">✅ API: {health.data.status} · Base: {health.data.db}</p>}
          <Link to="/planes" className="mt-4 inline-block underline underline-offset-4">
            Ver planes
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}