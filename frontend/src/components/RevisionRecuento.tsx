import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import { AvisoError } from '@/components/AvisosFormulario'
import { Ubicacion } from '@/components/CeldasStock'
import { Buscador, FiltroLista, OrdenarPor, Paginas } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { api } from '@/lib/api'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad } from '@/lib/productos'
import {
  type Avance,
  type Diferencias,
  diferenciaDe,
  type FiltrosAContar,
  MAXIMO_SELECCION,
  type ProductoAContar,
  type RecuentoDetallado,
  useProductosAContar,
  valorDe,
} from '@/lib/recuentos'
import { conVariante } from '@/lib/stock'

const cuantos = (n: number) => (n === 1 ? '1 producto' : `${n} productos`)

const codigoDe = (error: unknown) =>
  isAxiosError<{ codigo?: string }>(error) ? error.response?.data?.codigo : undefined

type Accion = 'aprobacion' | 'reconteo' | 'descarte'

// Cuánto falta y cuánto sobra según el sistema, con su valor a costo.
function Resumen({
  recuento: { productos, contados },
  diferencias: { faltan, sobran, valorFaltante, valorSobrante, sinCosto },
}: {
  recuento: RecuentoDetallado
  diferencias: Diferencias
}) {
  const formato = useFormato()
  const sinContar = productos - contados
  return (
    <div className="grid gap-3">
      <dl className="grid gap-3 sm:grid-cols-3">
        {[
          { titulo: 'Faltan', cuantos: faltan, valor: valorFaltante, signo: '−' },
          { titulo: 'Sobran', cuantos: sobran, valor: valorSobrante, signo: '+' },
          { titulo: 'Coinciden', cuantos: contados - faltan - sobran },
        ].map(({ titulo, cuantos: n, valor, signo }) => (
          <div key={titulo} className="rounded-lg border p-3">
            <dt className="text-sm text-muted-foreground">{titulo}</dt>
            <dd>
              <span className="font-medium">{cuantos(n)}</span>
              {valor !== undefined && n > 0 && (
                <span className="block text-sm tabular-nums">
                  {signo}
                  {formato.importe(valor)} a costo
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {(!!sinCosto || sinContar > 0) && (
        <div className="grid gap-1 text-sm text-muted-foreground">
          {!!sinCosto && (
            <p>
              {sinCosto === 1
                ? '1 producto con diferencia no tiene costo cargado: no suma en el valor.'
                : `${sinCosto} productos con diferencia no tienen costo cargado: no suman en el valor.`}
            </p>
          )}
          {sinContar > 0 && (
            <p>
              {sinContar === 1
                ? '1 producto quedó sin contar: su stock no se ajusta.'
                : `${sinContar} productos quedaron sin contar: su stock no se ajusta.`}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

// Aprobarlo, volver a contar los elegidos o descartarlo. Primero se confirma.
function Resolver({
  recuento: { id, cerradoEn },
  diferencias: { faltan, sobran, ajustados },
  elegidos,
  onQuitarElegidos,
  onVerAjustados,
}: {
  recuento: RecuentoDetallado
  diferencias: Diferencias
  elegidos: string[]
  onQuitarElegidos: () => void
  onVerAjustados: () => void
}) {
  const queryClient = useQueryClient()
  const [elegida, setElegida] = useState<Accion | null>(null)
  const conDiferencia = faltan + sobran
  const resolver = useMutation({
    mutationFn: (accion: Accion) =>
      api.post(
        `/stock/recuentos/${id}/${accion}`,
        accion === 'aprobacion'
          ? { finalizadoEn: cerradoEn, aunqueAjustados: ajustados > 0 }
          : accion === 'reconteo'
            ? { finalizadoEn: cerradoEn, productoIds: elegidos }
            : {},
      ),
    // También si se rechazó: otra persona lo pudo haber resuelto o movido el stock.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['recuentos'] }),
        queryClient.invalidateQueries({ queryKey: ['stock'] }),
      ]),
  })
  const elegir = (accion: Accion | null) => {
    resolver.reset()
    setElegida(accion)
  }

  if (!elegida) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={() => {
            elegir('aprobacion')
            if (ajustados) onVerAjustados()
          }}
        >
          {conDiferencia ? 'Aprobar y ajustar el stock' : 'Aprobar recuento'}
        </Button>
        <Button variant="outline" disabled={!elegidos.length} onClick={() => elegir('reconteo')}>
          Volver a contar{elegidos.length > 0 && ` (${elegidos.length})`}
        </Button>
        <Button variant="outline" onClick={() => elegir('descarte')}>
          Descartar recuento
        </Button>
        {elegidos.length > 0 ? (
          <Button variant="ghost" onClick={onQuitarElegidos}>
            Quitar selección
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">
            Para volver a contar, elegí los productos en la lista.
          </p>
        )}
      </div>
    )
  }

  const { titulo, detalle, confirmar } = {
    aprobacion: {
      titulo: ajustados
        ? ajustados === 1
          ? 'A 1 producto se le ajustó el stock después de contarlo'
          : `A ${ajustados} productos se les ajustó el stock después de contarlos`
        : conDiferencia
          ? `¿Ajustar el stock de ${cuantos(conDiferencia)}?`
          : '¿Aprobar el recuento?',
      detalle: ajustados
        ? 'Mirá abajo de qué se trata. Si ese ajuste o esa merma ya corrigió la diferencia, al aprobar se ajustaría dos veces: en ese caso, conviene volver a contar.'
        : conDiferencia
          ? 'Se suma o se resta la diferencia de cada uno. Lo que se movió después de contarlo se tiene en cuenta. No se puede deshacer.'
          : 'Todo lo contado coincide: el stock no cambia.',
      confirmar: ajustados ? 'Aprobar igual' : 'Sí, aprobarlo',
    },
    reconteo: {
      titulo: `¿Volver a contar ${cuantos(elegidos.length)}?`,
      detalle:
        'Se borra lo que se contó de los elegidos y el recuento vuelve a quedar en curso. Lo de los demás se conserva.',
      confirmar: 'Sí, volver a contar',
    },
    descarte: {
      titulo: '¿Descartar el recuento?',
      detalle: 'El stock queda como está y lo contado no se usa. No se puede deshacer.',
      confirmar: 'Sí, descartarlo',
    },
  }[elegida]
  const advierte = elegida === 'aprobacion' && ajustados > 0
  return (
    <div
      role="group"
      aria-label={titulo}
      className={`grid gap-3 rounded-lg p-3 text-sm ${advierte ? 'bg-amber-50 text-amber-900' : 'bg-muted'}`}
    >
      <div className="grid gap-1">
        <p className="font-medium">{titulo}</p>
        <p>{detalle}</p>
      </div>
      {resolver.isError && (
        <div className="grid gap-1">
          <AvisoError
            error={resolver.error}
            generico="No pudimos guardar el cambio. Probá de nuevo en unos minutos."
          />
          {codigoDe(resolver.error) === 'STOCK_INSUFICIENTE' && (
            <p>
              Se movió más de lo que se contó, y la empresa no permite stock negativo. Volvé a
              contar esos productos.
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={elegida === 'descarte' ? 'destructive' : 'default'}
          disabled={resolver.isPending || (elegida === 'reconteo' && !elegidos.length)}
          onClick={() => resolver.mutate(elegida)}
        >
          {resolver.isPending ? 'Guardando…' : confirmar}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={resolver.isPending}
          onClick={() => elegir(null)}
        >
          Seguir revisando
        </Button>
      </div>
    </div>
  )
}

function Diferencia({ producto }: { producto: ProductoAContar }) {
  const diferencia = diferenciaDe(producto)
  if (diferencia === null) return '—'
  if (!diferencia) return <span className="text-muted-foreground">Coincide</span>
  return (
    <span className={`font-medium ${diferencia < 0 ? 'text-destructive' : ''}`}>
      {diferencia > 0 && '+'}
      {formatearCantidad(diferencia, producto.unidadMedida)}
    </span>
  )
}

function Fila({
  producto,
  conCosto,
  elegido,
  onElegir,
}: {
  producto: ProductoAContar
  conCosto: boolean
  elegido: boolean
  // null = no se puede volver a contar.
  onElegir: ((elegido: boolean) => void) | null
}) {
  const formato = useFormato()
  const { sku, nombre, variante, unidadMedida, contado, contadores, stock, hay, ajustado } =
    producto
  const cantidad = (valor: string | number) => formatearCantidad(valor, unidadMedida)
  const diferencia = diferenciaDe(producto)
  const valor = valorDe(producto)
  // Lo que entró o salió después de contarlo.
  const movido =
    hay === undefined || stock == null ? 0 : Number((Number(hay) - Number(stock)).toFixed(3))
  const textoValor =
    !diferencia || contado === null ? '—' : valor === null ? 'Sin costo' : formato.importe(valor)
  return (
    <tr className={`border-t align-top ${elegido ? 'bg-muted/40' : ''}`}>
      {onElegir && (
        <td className="w-8 py-3 pl-2">
          <input
            type="checkbox"
            aria-label={`Volver a contar ${conVariante(producto)}`}
            checked={elegido}
            onChange={(e) => onElegir(e.target.checked)}
          />
        </td>
      )}
      <td className="py-3 pr-4 pl-2">
        <span className="font-medium wrap-anywhere">{nombre}</span>
        {variante && <span className="wrap-anywhere text-muted-foreground"> ({variante})</span>}
        <span className="block text-xs wrap-anywhere text-muted-foreground">
          {sku}
          {producto.agregado && ' · No estaba en la lista'}
          {producto.recontar && contado !== null && ' · Se volvió a contar'}
        </span>
        <Ubicacion ubicacion={producto.ubicacion} />
        {contadores.length > 0 && (
          <span className="block text-xs wrap-anywhere text-muted-foreground">
            Contó {contadores.join(', ')}
          </span>
        )}
        <span className="block text-xs text-muted-foreground sm:hidden">
          {contado === null
            ? 'Sin contar'
            : `Contado: ${cantidad(contado)} · Esperado: ${stock == null ? '—' : cantidad(stock)}`}
          {conCosto && valor !== null && !!diferencia && ` · ${textoValor}`}
        </span>
        {movido !== 0 && diferencia !== null && (
          <span className="block text-xs">
            Se movió después de contarlo: {movido > 0 && '+'}
            {cantidad(movido)}. Al aprobar, el stock va a ser de{' '}
            {cantidad(Number((Number(hay) + diferencia).toFixed(3)))}.
          </span>
        )}
        {ajustado && !!diferencia && (
          <span className="mt-1 inline-block rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
            Se le ajustó el stock después de contarlo
          </span>
        )}
      </td>
      <td className="hidden py-3 pr-4 text-right whitespace-nowrap tabular-nums sm:table-cell">
        {contado === null ? (
          <span className="text-muted-foreground">Sin contar</span>
        ) : (
          cantidad(contado)
        )}
      </td>
      <td className="hidden py-3 pr-4 text-right whitespace-nowrap tabular-nums sm:table-cell">
        {stock == null ? '—' : cantidad(stock)}
      </td>
      <td className="py-3 pr-2 text-right whitespace-nowrap tabular-nums">
        <Diferencia producto={producto} />
      </td>
      {conCosto && (
        <td className="hidden py-3 pr-2 pl-2 text-right whitespace-nowrap tabular-nums sm:table-cell">
          <span className={valor === null || !diferencia ? 'text-muted-foreground' : ''}>
            {textoValor}
          </span>
        </td>
      )}
    </tr>
  )
}

// Las diferencias de un recuento finalizado, para aprobarlas o no (HU-02-34).
export function RevisionRecuento({
  recuento,
  diferencias,
}: {
  recuento: RecuentoDetallado
  diferencias: Diferencias
}) {
  const { id, puedeResolver } = recuento
  const conDiferencia = diferencias.faltan + diferencias.sobran
  const conCosto = diferencias.valorFaltante !== undefined
  const [filtros, setFiltros] = useState<FiltrosAContar>({
    buscar: '',
    // Lo que hay que mirar. Si todo coincide, la lista entera.
    avance: conDiferencia ? 'CON_DIFERENCIA' : '',
    orden: '',
    pagina: 1,
  })
  // Se conservan al cambiar de página o de filtro.
  const [elegidos, setElegidos] = useState<string[]>([])
  const lista = useProductosAContar(id, false, filtros)
  // Con otro filtro se empieza de nuevo por la primera página.
  const cambiar = (cambio: Partial<FiltrosAContar>) =>
    setFiltros((antes) => ({ ...antes, pagina: 1, ...cambio }))
  const enPagina = lista.data?.productos.map((p) => p.id) ?? []
  const todos = enPagina.length > 0 && enPagina.every((p) => elegidos.includes(p))
  const elegir = (ids: string[], elegido: boolean) =>
    setElegidos((antes) => {
      const otros = antes.filter((p) => !ids.includes(p))
      return elegido ? [...otros, ...ids].slice(0, MAXIMO_SELECCION) : otros
    })

  return (
    <Card>
      <CardContent className="grid gap-5">
        <Resumen recuento={recuento} diferencias={diferencias} />
        {puedeResolver && (
          <Resolver
            recuento={recuento}
            diferencias={diferencias}
            elegidos={elegidos}
            onQuitarElegidos={() => setElegidos([])}
            onVerAjustados={() => cambiar({ buscar: '', avance: 'AJUSTADOS' })}
          />
        )}
        <div className="flex flex-wrap items-end gap-3">
          <Buscador
            buscar={filtros.buscar}
            onBuscar={(buscar) => cambiar({ buscar })}
            conUbicacion
          />
          <FiltroLista
            id="avance"
            titulo="Mostrar"
            todas="Todos"
            elegida={filtros.avance}
            opciones={[
              { id: 'CON_DIFERENCIA', texto: 'Con diferencia' },
              ...(diferencias.ajustados || filtros.avance === 'AJUSTADOS'
                ? [{ id: 'AJUSTADOS', texto: 'Ajustados después de contar' }]
                : []),
              { id: 'CONTADOS', texto: 'Contados' },
              { id: 'SIN_CONTAR', texto: 'Sin contar' },
            ]}
            onElegir={(avance) => cambiar({ avance: avance as Avance })}
          />
          <OrdenarPor orden={filtros.orden} onElegir={(orden) => cambiar({ orden })} />
        </div>
        {lista.isPending && <p>Cargando…</p>}
        {lista.isError && (
          <AvisoError
            error={lista.error}
            generico="No pudimos cargar los productos. Probá de nuevo en unos minutos."
          />
        )}
        {lista.data?.total === 0 && (
          <p role="status" className="py-8 text-center text-muted-foreground">
            Ningún producto del recuento coincide.
          </p>
        )}
        {!!lista.data?.total && (
          <>
            <table
              aria-busy={lista.isPlaceholderData}
              className={`w-full text-sm transition-opacity ${lista.isPlaceholderData ? 'opacity-60' : ''}`}
            >
              <thead className="text-left align-bottom text-muted-foreground">
                <tr>
                  {puedeResolver && (
                    <th className="w-8 py-2 pl-2 font-normal">
                      <input
                        type="checkbox"
                        aria-label="Elegir todos los de esta página"
                        checked={todos}
                        onChange={(e) => elegir(enPagina, e.target.checked)}
                      />
                    </th>
                  )}
                  <th className="py-2 pl-2 font-normal">Producto</th>
                  <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">Contado</th>
                  <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">
                    Esperado
                  </th>
                  <th className="py-2 pr-2 text-right font-normal">Diferencia</th>
                  {conCosto && (
                    <th className="hidden py-2 pr-2 pl-2 text-right font-normal sm:table-cell">
                      Valor a costo
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {lista.data.productos.map((producto) => (
                  <Fila
                    key={producto.id}
                    producto={producto}
                    conCosto={conCosto}
                    elegido={elegidos.includes(producto.id)}
                    onElegir={puedeResolver ? (elegido) => elegir([producto.id], elegido) : null}
                  />
                ))}
              </tbody>
            </table>
            <Paginas lista={lista.data} onIr={(pagina) => cambiar({ pagina })} />
          </>
        )}
      </CardContent>
    </Card>
  )
}
