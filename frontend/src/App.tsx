import { Button } from '@/components/ui/button'

function App() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 bg-slate-100">
      <h1 className="text-3xl font-bold text-slate-800">StockAI 📦</h1>
      <div className="flex gap-2">
        <Button>Ingresar</Button>
        <Button variant="outline">Cancelar</Button>
      </div>
    </div>
  )
}

export default App