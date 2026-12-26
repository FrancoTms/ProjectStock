import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { ESTILO_SELECT } from '@/lib/estilos'
import { crearFormato } from '@/lib/formato'
import { mensajeDeError, usePermisos } from '@/lib/permisos'
import {
  MONEDAS,
  type Preferencias,
  REGLAS_STOCK,
  usePreferencias,
  ZONAS_HORARIAS,
} from '@/lib/preferencias'
import { Aviso } from '@/pages/PerfilPage'

type PreferenciasForm = Omit<Preferencias, 'monedaEditable'>

const aFormulario = ({
  moneda,
  zonaHoraria,
  stockNegativo,
  diasAvisoVencimiento,
}: Preferencias): PreferenciasForm => ({
  moneda,
  zonaHoraria,
  stockNegativo,
  diasAvisoVencimiento,
})

const opciones = (textos: Record<string, string>) =>
  Object.entries(textos).map(([valor, texto]) => (
    <option key={valor} value={valor}>
      {texto}
    </option>
  ))

function Formulario({ preferencias }: { preferencias: Preferencias }) {
  const queryClient = useQueryClient()
  const { data: mios } = usePermisos()
  const [guardado, setGuardado] = useState(false)
  const [ahora] = useState(() => new Date().toISOString())
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { isDirty, dirtyFields, errors },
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
          diasAvisoVencimiento: dirtyFields.diasAvisoVencimiento
            ? form.diasAvisoVencimiento
            : undefined,
        })
      ).data,
    onMutate: () => setGuardado(false),
    onSuccess: (nuevas) => {
      queryClient.setQueryData(['empresa', 'preferencias'], nuevas)
      // Las fechas y los importes de todas las pantallas salen de acá.
      void queryClient.invalidateQueries({ queryKey: ['empresa'], exact: true })
      void queryClient.invalidateQueries({ queryKey: ['stock', 'vencimientos'] })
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
            ? 'Una salida mayor al stock disponible se rechaza.'
            : 'La salida se registra con un aviso y el producto queda marcado en Inventario.'}
        </p>
      </div>
      {mios?.plan?.funciones.includes('CONTROL_INVENTARIO') && (
        <div className="grid gap-2">
          <Label htmlFor="diasAvisoVencimiento">Días de aviso antes de un vencimiento</Label>
          <Input
            id="diasAvisoVencimiento"
            type="number"
            inputMode="numeric"
            min={1}
            max={365}
            className="max-w-32"
            aria-invalid={!!errors.diasAvisoVencimiento}
            aria-describedby="diasAvisoVencimiento-texto"
            {...register('diasAvisoVencimiento', {
              valueAsNumber: true,
              validate: (dias) =>
                (Number.isInteger(dias) && dias >= 1 && dias <= 365) ||
                'Ingresá un número entero entre 1 y 365',
            })}
          />
          <div id="diasAvisoVencimiento-texto">
            <MensajeCampo
              error={errors.diasAvisoVencimiento?.message}
              ayuda="Con cuánta anticipación avisamos que un lote está por vencer."
            />
          </div>
        </div>
      )}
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
