import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { crearFormato } from '@/lib/formato'
import { mensajeDeError } from '@/lib/permisos'
import {
  MONEDAS,
  type Preferencias,
  REGLAS_STOCK,
  usePreferencias,
  ZONAS_HORARIAS,
} from '@/lib/preferencias'
import { Aviso } from '@/pages/PerfilPage'

type PreferenciasForm = Omit<Preferencias, 'monedaEditable'>

const aFormulario = ({ moneda, zonaHoraria, stockNegativo }: Preferencias): PreferenciasForm => ({
  moneda,
  zonaHoraria,
  stockNegativo,
})

const ESTILO_SELECT =
  'h-8 rounded-lg border border-input bg-background px-2 text-sm disabled:opacity-50'

const opciones = (textos: Record<string, string>) =>
  Object.entries(textos).map(([valor, texto]) => (
    <option key={valor} value={valor}>
      {texto}
    </option>
  ))

function Formulario({ preferencias }: { preferencias: Preferencias }) {
  const queryClient = useQueryClient()
  const [guardado, setGuardado] = useState(false)
  const [ahora] = useState(() => new Date().toISOString())
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { isDirty, dirtyFields },
  } = useForm<PreferenciasForm>({ defaultValues: aFormulario(preferencias) })
  const { moneda, zonaHoraria, stockNegativo } = useWatch({ control })
  const ejemplo = crearFormato({ moneda, zonaHoraria })

  const guardar = useMutation({
    // Solo lo que cambió: no pisa lo que otro administrador haya guardado recién.
    mutationFn: async (form: PreferenciasForm) =>
      (
        await api.patch<Preferencias>('/empresas/actual/preferencias', {
          moneda: dirtyFields.moneda ? form.moneda : undefined,
          zonaHoraria: dirtyFields.zonaHoraria ? form.zonaHoraria : undefined,
          stockNegativo: dirtyFields.stockNegativo ? form.stockNegativo : undefined,
        })
      ).data,
    onMutate: () => setGuardado(false),
    onSuccess: (nuevas) => {
      queryClient.setQueryData(['empresa', 'preferencias'], nuevas)
      // Las fechas y los importes de todas las pantallas salen de acá.
      void queryClient.invalidateQueries({ queryKey: ['empresa'], exact: true })
      reset(aFormulario(nuevas))
      setGuardado(true)
    },
  })

  return (
    <form noValidate className="grid gap-4" onSubmit={handleSubmit((form) => guardar.mutate(form))}>
      {guardado && <Aviso>Guardamos las preferencias. Ya rigen para toda la empresa.</Aviso>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid content-start gap-2">
          <Label htmlFor="moneda">Moneda</Label>
          <select
            id="moneda"
            className={ESTILO_SELECT}
            aria-describedby="moneda-texto"
            disabled={!preferencias.monedaEditable}
            {...register('moneda')}
          >
            {opciones(MONEDAS)}
          </select>
          <p id="moneda-texto" className="text-muted-foreground">
            {preferencias.monedaEditable
              ? 'Cuando cargues precios u operaciones ya no se va a poder cambiar.'
              : 'No se puede cambiar: ya hay productos con precio u operaciones registradas.'}
          </p>
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor="zonaHoraria">Zona horaria</Label>
          <select
            id="zonaHoraria"
            className={ESTILO_SELECT}
            aria-describedby="zonaHoraria-texto"
            {...register('zonaHoraria')}
          >
            {opciones(ZONAS_HORARIAS)}
          </select>
          <p id="zonaHoraria-texto" className="text-muted-foreground">
            Ahora: {ejemplo.fecha(ahora, true)}
          </p>
        </div>
      </div>
      <p className="text-muted-foreground">Los importes se van a ver así: {ejemplo.importe(1234.5)}</p>
      <div className="grid gap-2">
        <Label htmlFor="stockNegativo">Si no hay stock suficiente</Label>
        <select
          id="stockNegativo"
          className={ESTILO_SELECT}
          aria-describedby="stockNegativo-texto"
          {...register('stockNegativo')}
        >
          {opciones(REGLAS_STOCK)}
        </select>
        <p id="stockNegativo-texto" className="text-muted-foreground">
          {stockNegativo === 'NO_PERMITIR'
            ? 'Una salida mayor al stock disponible se va a rechazar.'
            : 'La salida se va a registrar con un aviso y el producto va a quedar marcado.'}{' '}
          Se va a aplicar cuando estén disponibles las ventas y los movimientos de stock.
        </p>
      </div>
      {guardar.isError && (
        <p role="alert" className="text-destructive">
          {mensajeDeError(
            guardar.error,
            'No pudimos guardar las preferencias. Probá de nuevo en unos minutos.',
          )}
        </p>
      )}
      <div>
        <Button type="submit" disabled={!isDirty || guardar.isPending}>
          {guardar.isPending ? 'Guardando…' : 'Guardar preferencias'}
        </Button>
      </div>
    </form>
  )
}

// Moneda, zona horaria y reglas de operación de la empresa (HU-01-19).
export function PreferenciasEmpresa() {
  const preferencias = usePreferencias()
  return (
    <Card>
      <CardHeader>
        <CardTitle>Preferencias</CardTitle>
        <CardDescription>Valen para todos los usuarios de la empresa.</CardDescription>
      </CardHeader>
      <CardContent>
        {preferencias.isPending && <p>Cargando…</p>}
        {preferencias.isError && (
          <p role="alert">
            {mensajeDeError(preferencias.error, 'No pudimos cargar las preferencias.')}
          </p>
        )}
        {preferencias.data && <Formulario preferencias={preferencias.data} />}
      </CardContent>
    </Card>
  )
}
