# StockAI

SaaS de gestión de inventario con IA para negocios.

## Estructura
- `backend/` → API con NestJS + Prisma + MySQL
- `frontend/` → App web con React + Vite + Tailwind

## Requisitos
- Node.js 24+ (recomendado 26 LTS) y npm 11 (no actualizar a npm 12 por ahora)
- MySQL 8.4
- Git

## Puesta en marcha (primera vez)

### 1. Clonar
```bash
git clone https://github.com/FrancoTms/ProjectStock.git
cd ProjectStock
git checkout dev
```

### 2. Crear la base en MySQL (Workbench, conectado como root)
```sql
CREATE DATABASE stockai CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'stockai'@'localhost' IDENTIFIED BY 'stockai';
GRANT ALL PRIVILEGES ON *.* TO 'stockai'@'localhost';
FLUSH PRIVILEGES;
```

> El permiso va sobre `*.*` y no solo sobre `stockai.*`: Prisma Migrate crea una
> base temporal (shadow database) en cada `migrate dev` y necesita poder crearla.

### 3. Backend
```bash
cd backend
npm install
cp .env.example .env   # en CMD de Windows: copy .env.example .env
npx prisma migrate dev
npx prisma generate
npx prisma db seed     # carga los datos base (planes)
npm run start:dev
```

Probar en Postman: `GET http://localhost:3000/api/health` → `{ "status": "ok", "db": "ok" }`

### 4. Frontend (en otra terminal)
```bash
cd frontend
npm install
npm run dev
```

Abrir http://localhost:5173 → tiene que decir "✅ API: ok · Base: ok"

## Día a día
- Antes de empezar: `git checkout dev` y `git pull`
- Cada historia en su rama: `git checkout -b feat/<nombre>` desde `dev`
- Si alguien agregó dependencias: `npm install` en la carpeta que cambió
- Si alguien cambió el schema: `npx prisma migrate dev` y `npx prisma generate` (desde `backend/`)
- Si alguien cambió los datos base: `npx prisma db seed` (desde `backend/`). Se puede correr varias veces: crea los planes que falten y no modifica los que ya existen
- Si alguien agregó variables al `.env.example`: copiarlas a tu `.env`
- Commits: Conventional Commits con scope → `feat(backend): ...`, `fix(frontend): ...`
- PR siempre a `dev`, nunca a `main`

## Aislamiento entre empresas
Cada empresa ve solo sus datos. En todo módulo operativo del backend:
- La empresa sale de la sesión con `@EmpresaActual()`. Nunca se recibe por la URL, el body ni la query
- Las consultas van con `prisma.deEmpresa(negocioId)`, no con `prisma` directo. Filtra solo, y un registro ajeno responde 404 "No encontrado"
- Todo modelo con datos de una empresa lleva `negocioId`: con eso alcanza para que quede aislado. Las relaciones entre esos modelos usan FK compuesta (`[rolId, negocioId]`), así la base impide mezclar empresas
- Las rutas exigen tener empresa. `@SinEmpresa()` es solo para la cuenta propia y los pasos previos a crearla

## Permisos
Qué puede hacer cada rol se elige en Usuarios y roles. El catálogo está en `backend/src/permisos/catalogo.ts`:
- Cada ruta declara los suyos con `@RequierePermiso()`, y el servidor los controla en cada pedido. El frontend solo oculta lo que no se puede usar
- Si un permiso no sirve sin otro (ajustar el stock sin poder verlo), ponelo en `requiere`: el servidor no guarda un rol incompleto y la pantalla los marca juntos (HU-02-46)
- Por defecto, el Empleado consulta productos y stock, y el Encargado además opera en sus sucursales. Un permiso nuevo no llega a los roles que ya existen: si les corresponde, lleva migración, como `20261225072000_permiso_desactivar_productos`
- `backend/test/permisos-stock.e2e-spec.ts` recorre todas las rutas de Stock con cada permiso. Al sumar una ruta, agregala a su tabla; si el controlador es nuevo, sumalo también a `CONTROLADORES`

## Fechas e importes
Cada empresa elige su moneda y su zona horaria (Empresa → Preferencias):
- Las fechas se guardan en UTC. En el frontend, las pantallas de la empresa las muestran con `useFormato()` (`lib/preferencias.ts`), nunca con `toLocaleString()`. Los importes, igual
- En el backend, los cortes por día (reportes, cierres de caja) van con la `zonaHoraria` de la empresa
- La moneda no se puede cambiar si ya hay importes. Al crear una tabla con precios u operaciones, sumala a `EmpresasService.tieneImportes()`

## Sucursales desactivadas
- Para operar y consultar por sucursal, el acceso sale de `AccesoSucursalesService`, que deja afuera las desactivadas. Su historial no se borra
- Una sucursal con stock o con transferencias en tránsito, desde o hacia ella, no se puede desactivar (`SucursalesService.pendientes()`)

## Productos y stock
El catálogo y los precios son de la empresa; las cantidades, de cada sucursal (tabla `stock`):
- Cada producto que se vende tiene su fila de `stock` en todas las sucursales, aunque esté en 0. Las crean el alta de productos y la de sucursales. Todo lo que cree productos o sucursales en una empresa que ya opera tiene que hacerlo dentro de `conCupo()` y llamar a `abrirStockDeProducto()` o `abrirStockDeSucursal()` (`backend/src/productos/stock-inicial.ts`)
- El stock cambia solo con `registrarMovimientos(tx, negocioId, { ... })` (`backend/src/stock/registrar-movimientos.ts`), con el mismo `tx` de la operación: guarda el movimiento y la cantidad que deja. Nunca escribas `stock.cantidad` directo. Para sumar un tipo de movimiento, agregalo a `TipoMovimiento` en el schema (lleva migración)
- La regla de stock negativo de la empresa la aplica `registrarMovimientos()` para todos los módulos: si una salida no alcanza, rechaza la operación entera con un 409 `STOCK_INSUFICIENTE` (con cuánto hay de cada uno) o, si la empresa lo permite, la guarda y devuelve en `enNegativo` los productos que hay que advertir. No la controles aparte
- Si antes de mover hay que controlar algo (que alcance, que no tenga movimientos), empezá la transacción con `bloquearStock()`: devuelve cuánto hay y hace esperar a las demás operaciones sobre esos productos
- Los movimientos no se editan ni se borran: `deEmpresa()` lo rechaza. Un error se corrige con otro movimiento
- Un ajuste o una merma cargados por error se anulan desde Movimientos (`POST /stock/movimientos/:id/anulacion`, `AnulacionMovimientosService`, HU-02-30), con el permiso `stock.ajustar` y en todos los planes:
  - Se guarda el movimiento inverso, de tipo `ANULACION`, con el `anulaId` del original y el motivo en `observacion`. Cada uno se anula una sola vez: lo controla también la base
  - Respeta la regla de stock negativo: si lo que entró por error ya salió, se rechaza o se avisa
  - Una anulación no se anula. Los movimientos de transferencias, ventas y compras se anulan desde su operación, y los de un recuento aprobado o la carga inicial se corrigen con un ajuste
  - Donde se sumen movimientos por tipo, dejá afuera los anulados con `ESTA_ANULADO` (`backend/src/stock/anulaciones.ts`), como en los totales de mermas
- El historial (`GET /stock/movimientos`, `HistorialStockService`, HU-02-29) muestra los de la sucursal elegida arriba o, con "todas", los de cada una. Al sumar un tipo o un motivo, agregá su texto ahí y en `frontend/src/lib/stock.ts`. Los de una transferencia guardan su `transferenciaId`, y los de un recuento, su `recuentoId`: se abren con `<QueMovimiento>`; cuando existan ventas y compras, falta hacer lo mismo
- Para exportar a Excel, `crearExcel()` (`backend/src/archivos/excel.ts`): recibe las columnas y las filas, y escribe las fechas con la hora de la empresa. Se arma en memoria: poné un tope de filas, como el historial
- La carga inicial (`CargaInicialService`) es una sola por producto y sucursal: con movimientos ahí, se rechaza
- El ajuste manual (`AjusteStockService`) lleva siempre un motivo (`MotivoMovimiento`). El pedido incluye el stock que se veía al confirmar: si cambió mientras tanto, se rechaza con `STOCK_CAMBIO` y se vuelve a mostrar el resultado. Se pueden ajustar varios con el mismo motivo (`POST /stock/ajustes/varios`): todos o ninguno
- Las mermas y el consumo interno (`MermasService`, HU-02-26) son movimientos `MERMA`. Dependen de la función `CONTROL_INVENTARIO` del plan. Registrarlas pide `stock.ajustar`, y ver los totales (`GET /stock/mermas`), `stock.reportes`:
  - `FALTANTE` es solo de lo que no llegó en una transferencia: suma en los totales, pero no se carga a mano
  - El tipo va en el `motivo` del movimiento. Los que valen para cada uno están en `TIPOS_MERMA` y `MOTIVOS_AJUSTE`: si sumás un motivo, ponelo en una de las dos listas, también en `frontend/src/lib/stock.ts`
  - `costo_unitario` guarda el costo de ese momento: el importe sale de ahí y no cambia si después cambia el costo. Se ve solo con `costos.ver`, así que no lo sumes al historial sin controlarlo
  - No se puede registrar más de lo que hay, aunque la empresa permita el stock negativo: van con `exigirDisponible` en `registrarMovimientos()`
  - Las cantidades se suman por unidad de medida: los kilos no se mezclan con las unidades
- La valorización del inventario (`GET /stock/valorizacion`, `ValorizacionService`, HU-02-44) es el stock de hoy al último costo y al precio de venta. Depende de la función `REPORTE_VALORIZACION` del plan y pide `stock.reportes` y `costos.ver`, porque todo el reporte sale del costo:
  - Suma solo lo que tiene costo cargado y stock mayor que 0. Lo demás va aparte (`GET /stock/valorizacion/aparte`): sin costo o con stock negativo. Un costo en 0 está cargado
  - Se redondea a centavos cada producto en cada sucursal, y los totales suman eso: así coinciden con el detalle del Excel
  - Incluye los productos inactivos que todavía tienen stock
- La edición (`EdicionProductosService`) no toca el stock. El pedido lleva el `actualizadoEn` que se vio al abrir: si otra persona guardó en el medio, se rechaza con un 409 `PRODUCTO_CAMBIO` y la pantalla muestra qué cambió antes de pisarlo. Todo lo que modifique un producto fuera de ahí tiene que ir dentro de `conCupo()` y cambiar esa fecha
- La baja (`EstadoProductosService`) es lógica: cambia `activo` y conserva el stock y los movimientos. La hace quien tiene el permiso `productos.desactivar` (el Dueño y los Administradores, salvo que se lo den a otro rol). Si queda stock, se rechaza con un 409 `PRODUCTO_CON_STOCK` hasta que se confirme con `aunqueTengaStock`
- El detalle (`GET /productos/:id/detalle` y `/movimientos`, `DetalleProductosService`) muestra el stock y los movimientos de todas las sucursales en las que trabaja el usuario, no solo los de la elegida arriba. El margen es sobre el costo y sale de ahí
- Para llevar a un producto desde otra pantalla, enlazá a `/productos/:id`. Con una variante, usá el id del producto que la agrupa
- Un producto nunca se borra: `deEmpresa()` lo rechaza. Donde se elija qué vender, comprar o contar, filtrá `activo: true`, y controlalo de nuevo al guardar, después de `bloquearStock()`
- Al reactivar un producto, sus códigos de barras no pueden estar en otro activo
- El SKU y los códigos de barras no se repiten: controlalos con `backend/src/productos/identificadores.ts`, también dentro de `conCupo()`
- Un producto o una variante puede tener varios códigos de barras (hasta 20): van siempre como lista, en `codigosBarras`. Al editar, la lista que llega reemplaza a la que había
- Un código de 8, 12 o 13 números se toma como EAN-8, UPC o EAN-13 y su dígito verificador tiene que estar bien; cualquier otro es interno y vale como está. La cuenta está en `backend/src/productos/codigos-barras.ts` y en `frontend/src/lib/codigos-barras.ts`: si cambia una, cambiá la otra. Al editar se controlan solo los que se suman
- Un lector de códigos escribe como un teclado y termina con Enter (HU-02-20). Para encontrar lo que se escaneó está `buscarPorCodigo()` (`backend/src/productos/por-codigo.ts`): busca el código de barras exacto y, si nadie lo tiene, el SKU. Puede devolver uno inactivo o que agrupa variantes. Si no hay ninguno, responde un 404 `CODIGO_SIN_PRODUCTO` y la pantalla ofrece crearlo en `/productos/nuevo?codigo=…`
- Donde se arme una lista escaneando, usá `useEscaneo()` (`frontend/src/lib/escaneo.ts`) con `<Escaner>`: agrega el producto con lo que hay en la sucursal y, si ya estaba, suma 1 o, con el código de un bulto, lo que trae. Cada fila es una `<FilaCantidad>`. Los ejemplos son `AjusteVariosPage` y `NuevaTransferenciaPage`. Si cada código se guarda al escanearlo, como en los recuentos, usá `useCodigos()`
- Los campos del alta y de la edición son los mismos: el formulario está en `frontend/src/components/CamposProducto.tsx`, y las validaciones, en `DatosProductoDto` y `frontend/src/lib/formulario-producto.ts`
- Duplicar (HU-02-14) es el alta con los datos de otro: `/productos/nuevo?duplicar=<id>`. No crea nada hasta guardar. Copia también la imagen y las variantes; deja afuera el SKU, los códigos de barras, el stock y las presentaciones. Si sumás un campo al producto, agregalo a `aFormulario()` y se copia solo; si lo identifica, vacialo en `aDuplicado()` (`frontend/src/lib/formulario-producto.ts`)
- Con movimientos, la unidad de medida ya no se puede cambiar
- La unidad de medida define qué cantidades se aceptan: por unidad, enteras; las demás, hasta 3 decimales. En el backend controlalas con `errorDeCantidad()` (`backend/src/productos/unidades.ts`), y en el frontend mostralas con `formatearCantidad()` (`lib/productos.ts`)
- El estado (sin stock, crítico, bajo o normal) sale de la cantidad y del mínimo de esa sucursal. No se guarda ni se vuelve a calcular en otro lado: usá `nivelDe()` (`backend/src/stock/niveles.ts`) en la consulta, y `NIVELES` (`frontend/src/lib/stock.ts`) para mostrarlo
- El mínimo y el máximo son de cada sucursal y se cambian solo desde Inventario (`LimitesStockService`), con el permiso `stock.ajustar`. `null` es sin definir, y el máximo nunca es menor que el mínimo
- La ubicación en el depósito (`stock.ubicacion`, HU-02-43) es texto libre, de cada producto o variante en cada sucursal. Se cambia desde Inventario y desde el detalle (`PUT /stock/ubicacion`, `UbicacionStockService`), con el permiso `stock.ajustar`:
  - Se ve con `stock.ver` en Productos, Inventario y el detalle, y en los recuentos aunque se oculte la cantidad. Para mostrarla está `<Ubicacion>` (`frontend/src/components/CeldasStock.tsx`)
  - Para que una búsqueda también la encuentre, pasale a `coincide()` las sucursales que se ven
  - Para ordenar por ella usá `claveDeUbicacion()` (`backend/src/stock/ubicaciones.ts`): "Góndola 2" va antes que "Góndola 10". Lo que no tiene va al final. Con todas las sucursales juntas no se ordena por ubicación, porque cada una tiene la suya
- Cuánto falta reponer sale de `A_REPONER` (`backend/src/stock/niveles.ts`): lo que lleva al máximo lo que no está en nivel normal
- El listado de stock crítico (`GET /stock/critico`) trae lo que no está en nivel normal en alguna de las sucursales que se ven, por urgencia, y cuenta cada producto una sola vez. Su `total` sin filtros es el indicador "Stock crítico": usalo donde haga falta ese número, no lo cuentes aparte
- Las alertas de stock mínimo (`GET /stock/alertas`, `AlertasStockService`, HU-02-36) las abre y las resuelve `registrarMovimientos()` con cada movimiento (`backend/src/stock/alertas.ts`): un módulo nuevo que mueva stock no tiene que hacer nada. Se guardan en la fila de `stock` (`alerta_desde`), una como máximo por producto y sucursal
- Mientras la alerta siga activa se avisa en la campana al llegar al mínimo y al quedarse sin stock, una vez cada uno. Una operación con varios productos manda un solo aviso de cada tipo. Cambiar el mínimo no abre alertas: resuelve las que ya no correspondan
- Los indicadores del panel (`frontend/src/components/IndicadoresPanel.tsx`) muestran el total del listado al que llevan, con el mismo permiso. Las ventas y la ganancia, con el rango de fechas, se suman con el módulo de ventas y solo para quien tiene `ventas.reportes`
- Las cantidades que se escriben a mano se leen con `leerCantidad()` (`frontend/src/lib/productos.ts`), que acepta la coma decimal
- El costo se ve y se carga solo con el permiso `costos.ver`. No lo incluyas en una respuesta ni en el registro de actividad sin controlarlo
- El costo se carga con IVA incluido, igual que el precio de venta, así el margen los compara directo (HU-02-11). Las cuentas están solo en `backend/src/productos/precios.ts` y, para calcular mientras se escribe, en `frontend/src/lib/precios.ts`: si cambia una, cambiá la otra
- El margen no se guarda. En el formulario manda lo último que se escribió: con el margen se calcula el precio; con el precio, el margen
- Cambiar el precio de un producto que ya existe lleva el permiso `precios.editar`; en el alta alcanza con `productos.editar`
- Un precio que pasa a quedar por debajo del costo se rechaza con un 409 `PRECIO_BAJO_COSTO` hasta que se confirme con `aunqueBajoCosto`. A quien no tiene `costos.ver` no se le avisa: le revelaría el costo
- Todo lo que cambie el costo o el precio de un producto que ya existe tiene que llamar a `registrarPrecios()` (`backend/src/productos/registrar-precios.ts`, HU-02-13), con el mismo `tx` y dentro de `conCupo()`. Recibe lo que había y lo que queda, y guarda solo los que cambiaron. La actualización masiva va con el origen `MASIVO` y las compras con `COMPRA`: ya están en el schema
- El historial de precios se guarda en todos los planes, y se consulta (`GET /productos/:id/precios`) con la función `PRODUCTOS_AVANZADOS` y el permiso `costos.ver`. No se edita ni se borra: `deEmpresa()` lo rechaza. El alta no deja registro: el primer cambio guarda los importes con los que empezó
- La actualización masiva (`backend/src/productos/actualizacion-precios/`, HU-02-12) va desde Productos → Actualizar precios, con la función `PRODUCTOS_AVANZADOS`. `POST /productos/actualizacion-precios/revision` muestra cómo quedaría cada producto sin guardar nada, y `POST /productos/actualizacion-precios` guarda todos, o ninguno si algo falla:
  - Pide `precios.editar` para cambiar el precio de venta y `costos.ver` para el costo
  - Las cuentas están solo en `calcular.ts`. Se redondea el precio de venta; el costo queda con sus centavos
  - La vista previa devuelve una `huella`: si al confirmar ya no coincide porque alguien cambió un producto, se rechaza con un 409 `PRECIOS_CAMBIARON` y la pantalla la vuelve a mostrar
  - El que no se puede cambiar (no tiene costo, o el importe quedaría en 0 o negativo) queda como está, y la vista previa dice por qué. Las variantes con precio propio cambian el suyo; si una no se puede, no cambia el producto entero
  - Hasta 5.000 productos por vez. El filtro por proveedor se suma con MOD-03, en `RevisarPreciosDto` y `evaluar()`
- Con variantes, lo que cambia en el producto que las agrupa queda una sola vez, en él. De las variantes se guarda solo el precio propio
- Los importes que se escriben a mano se leen con `leerImporte()` (`frontend/src/lib/importes.ts`), que acepta la coma decimal

## Importación de productos
Desde Productos → Importar, con un .xlsx o un .csv (HU-02-15). El código está en `backend/src/productos/importacion/`:
- El archivo no se guarda. `POST /productos/importacion/revision` dice qué se haría con cada fila sin guardar nada, y `POST /productos/importacion` lo vuelve a recibir y guarda todas las válidas, o ninguna si algo falla
- Las dos usan `evaluarFilas()`, así se importa lo que se vio. La revisión devuelve una `huella`: si al confirmar ya no coincide porque alguien cambió un producto, se rechaza con un 409 `IMPORTACION_CAMBIO` y la pantalla lo vuelve a revisar
- Las columnas están en `columnas.ts`: título, otros nombres con los que se reconoce, ayuda y ejemplo. De ahí salen la plantilla y la lectura. Si se exportan productos, usá esos mismos títulos
- Un producto existe si coincide su SKU o, entre los activos, un código de barras. Al actualizarlo, una celda vacía no cambia nada y los códigos de barras se suman. Los que tienen variantes no se actualizan desde un archivo
- Las reglas son las del alta y la edición, con los mismos permisos. Las categorías que no existen se crean solo con `categorias.gestionar`; el precio de uno que ya existe cambia solo con `precios.editar`
- El stock inicial es un movimiento de carga inicial. Si el producto ya tiene movimientos en esa sucursal, se importa lo demás y se advierte
- Hasta 5.000 filas y 5 MB. Con el máximo tarda unos segundos, y mientras tanto los demás cambios del catálogo de esa empresa esperan
- En el registro de actividad queda una sola entrada por importación y, de cada producto que ya estaba, qué cambió
- Para leer otra planilla está `leerPlanilla()` (`backend/src/archivos/planillas.ts`)

## Exportación de productos
Desde Productos → Exportar, en .xlsx o .csv (HU-02-16). `GET /productos/exportacion` (`ExportacionProductosService`) recibe los mismos filtros que el listado y pide `productos.ver`:
- Trae los mismos productos y en el mismo orden que el listado, sin páginas: los dos salen de `ListadoProductosService.filtrar()`. Si sumás un filtro, vale para los dos
- Lleva las columnas de la plantilla de importación (`importacion/columnas.ts`): sin cambios, volver a subir el archivo no modifica nada. Si sumás una columna ahí, TypeScript pide también su valor en la exportación
- El stock va en una columna por cada sucursal en la que trabaja el usuario, aunque arriba haya una elegida, y solo con `stock.ver`. No se llama "Stock inicial" para que al volver a importarlo no se cargue: la importación avisa que esas columnas son solo de consulta. El costo va solo con `costos.ver`
- De un producto con variantes va una fila por cada una. La importación las rechaza, porque se editan desde Productos
- No lleva las presentaciones ni sus códigos de barras: la importación tampoco los carga
- Hasta 20.000 filas
- Para otro .csv está `crearCsv()` (`backend/src/archivos/csv.ts`), con las mismas columnas que `crearExcel()`. A un texto que Excel tomaría como fórmula le pone una tabulación adelante

## Transferencias entre sucursales
Mercadería que va de una sucursal a otra (HU-02-31). Dependen de la función `TRANSFERENCIAS` del plan y del permiso `stock.transferir`:
- Al enviarla se descuenta del origen y queda `EN_TRANSITO`: no está en el stock de ninguna de las dos. Al recibirla se suma en el destino (`RECIBIDA`) y, si se cancela, vuelve al origen (`CANCELADA`). Cada paso es un movimiento con su `transferenciaId`
- Lo que está reservado para clientes no se puede enviar (ver [Reservas de stock](#reservas-de-stock))
- La envía y la cancela quien trabaja en el origen, y la recibe quien trabaja en el destino. Se le puede enviar a cualquier sucursal activa, aunque no se la tenga asignada
- Si llegó menos (HU-02-32), `POST /stock/transferencias/:id/recepcion` lleva en `diferencias` solo esos productos, con lo que llegó, el motivo (`MOTIVOS_DIFERENCIA`) y qué hacer con lo que falta. Sin `diferencias`, llegó todo. Nunca se recibe más de lo enviado:
  - En el destino entra solo lo que llegó. Lo que falta vuelve al origen con un movimiento `TRANSFERENCIA_DIFERENCIA` y, si se eligió `MERMA`, sale enseguida como merma del origen, con su costo: el stock del origen no cambia
  - Lo enviado, lo recibido, el motivo y el destino de la diferencia quedan en `transferencia_items`. Al origen le llega un aviso
  - Alcanza con `stock.transferir`, aunque quede como merma. Esas mermas no se anulan desde Movimientos y no cuentan como corrección en un recuento
  - A un origen en solo consulta no puede volver nada: tiene que ser merma
- Verla, recibirla y cancelarla no dependen del plan: si la empresa baja de plan con mercadería en camino, la puede cerrar en las sucursales que siguen operando
- `TransferenciasService` bloquea siempre en el mismo orden: el stock (por producto y sucursal), las sucursales y la transferencia. Si sumás otro paso, respetalo
- No se borran: `deEmpresa()` lo rechaza, porque se irían sus movimientos

## Productos por llegar
La mercadería que está en camino a una sucursal y cuándo se espera (HU-02-41). Se ve en Inventario, en Stock crítico, en el detalle del producto y en Inventario → Por llegar (`GET /stock/por-llegar`, `PorLlegarService`), con el permiso `stock.ver`:
- Hoy sale de las transferencias en tránsito, siempre desde `backend/src/stock/por-llegar.ts`: usá `buscarPorLlegar()` donde haga falta, no lo calcules aparte. No es stock: no suma en ningún total ni se puede mover hasta que se recibe
- La fecha (`transferencias.fecha_estimada`) es un día sin hora y es opcional. Al enviarla o cambiarla no puede ser anterior a hoy. Mientras está en tránsito la cambia quien tiene `stock.transferir` en cualquiera de las dos sucursales (`PUT /stock/transferencias/:id/fecha-estimada`)
- Atrasada es la que sigue en camino después de ese día, en la zona horaria de la empresa. Sin fecha nunca se atrasa
- En el frontend, un día sin hora se muestra con `dia()` de `useFormato()`, no con `fecha()`: en Argentina mostraría el día anterior
- Falta sumar las compras, con MOD-03: una consulta más en `por-llegar.ts`, con lo pedido menos lo recibido de cada una, así en una recepción parcial el resto sigue por llegar. `EnCamino` lleva hoy el `transferenciaId`: ahí va a hacer falta también la compra

## Reservas de stock
Unidades apartadas para un cliente hasta una fecha (HU-02-42). Se reserva desde Inventario o desde el detalle del producto, y se ven y se cancelan en Inventario → Reservas (`/stock/reservas`, `ReservasService`):
- Una reserva no es un movimiento: el stock físico no cambia. Lo disponible es el stock menos lo reservado, y se calcula siempre con `backend/src/stock/reservas.ts`: usá `buscarReservado()` o `reservadoEn()`, no lo guardes ni lo calcules aparte
- El vencimiento es un día sin hora, en la zona horaria de la empresa, y ese día todavía vale. No hay una tarea que las cierre: al pasar la fecha dejan de contar solas. Tampoco avisan
- No se puede reservar más de lo disponible, aunque la empresa permita el stock negativo: `POST /stock/reservas` responde un 409 `DISPONIBLE_INSUFICIENTE`. No se editan: se cancela y se hace otra
- Lo que saca mercadería por decisión de la empresa tiene que pasar `respetarReservas: true` a `registrarMovimientos()`. Hoy son las transferencias, y lo van a tener que pasar las ventas (MOD-03). Si no alcanza sin tocar lo reservado, vale la regla de stock negativo: un 409 `STOCK_INSUFICIENTE`, con lo reservado de cada uno, o se guarda y vuelve en `sinReserva`
- Los ajustes, las mermas y los recuentos no miran las reservas, porque corrigen lo que hay de verdad. Si después no alcanza, lo disponible queda en negativo y la reserva se marca en la lista (`alcanza: false`)
- Los niveles de stock, las alertas y la reposición siguen mirando el stock físico
- Crearlas y cancelarlas lleva el permiso `stock.reservar`, que por defecto tienen el Administrador y el Encargado: al Empleado se lo da la empresa. Crearlas depende además de la función `REPOSICION` del plan; verlas y cancelarlas no, así una empresa que baja de plan las puede cerrar
- La referencia es un texto libre hasta que existan los clientes (MOD-04). Falta también que una venta use lo que se reservó (MOD-03)

## Sugerencia de reposición
Qué comprar y cuánto (HU-02-38). Se abre desde Stock crítico → Armar lista de reposición (`GET /stock/reposicion`, `ReposicionService`), con la función `REPOSICION` del plan y el permiso `stock.ver`:
- Son reglas fijas, sin IA. Entra lo que no está en nivel normal, y se sugiere lo que falta para llegar a su `OBJETIVO` (`backend/src/stock/niveles.ts`): el máximo o, si no tiene, el doble del mínimo. Se descuenta lo que está por llegar, con `buscarPorLlegar()`. Es distinto de `A_REPONER`, que solo mira el máximo y no lo que está en camino
- Lo que no tiene mínimo ni máximo no se puede calcular: se informa cuántos son (`sinLimites`). Lo que ya se cubre con lo que está en camino, también (`cubiertos`)
- Si a otra sucursal le sobra (tiene más que su propio objetivo), se sugiere traerlo en vez de comprarlo. Solo con la función `TRANSFERENCIAS`, el permiso `stock.transferir` y entre sucursales en las que trabaja el usuario. Lo que sobra se reparte una sola vez. No crea la transferencia
- La lista no se guarda: los cambios viven en la pantalla, y al exportarla (`POST /stock/reposicion/excel`) viajan en el pedido. Por eso son hasta 300 renglones, los más urgentes: el pedido no puede pasar los 100 KB
- Falta, con MOD-03: agrupar por proveedor (una opción más en `GRUPOS`, `frontend/src/lib/reposicion.ts`) y convertirla en una orden de compra

## Lotes y vencimientos
Los productos con `controlaVencimiento` llevan el stock por lote, con su fecha de vencimiento (HU-02-39). Los demás no cambian:
- Activarlo depende de la función `CONTROL_INVENTARIO` del plan. Usarlo y desactivarlo, no: si la empresa baja de plan, sigue como estaba
- La cantidad de cada lote en cada sucursal está en `lotes`, y qué movió cada movimiento, en `movimiento_lotes`. `stock.cantidad` sigue siendo el total. Lo que no es de ningún lote ("sin lote") no se guarda: es la diferencia entre el stock y la suma de los lotes. Es lo que había antes de activarlo, lo que sobró en un recuento o, en negativo, lo que salió de más
- El reparto lo hace `registrarMovimientos()` con `abrirLotes()` (`backend/src/stock/lotes.ts`), en la misma transacción. No cambies `lotes` desde otro lado
- Al entrar hay que mandar `lotes` (código, vencimiento y cantidad en la unidad del producto), que sumen lo que entra. Si faltan se rechaza con un 400 `LOTE_REQUERIDO`. Si ese código ya tiene stock con otra fecha, con un 409 `LOTE_CON_OTRA_FECHA`
- Al salir se descuenta primero el que vence antes y, al final, lo que está sin lote. Con `loteId` (o `SIN_LOTE`) sale todo de ese: si no alcanza, 409 `LOTE_INSUFICIENTE`
- Las ventas y las compras (MOD-03) tienen que pasar lo mismo a `registrarMovimientos()`: `lotes` al comprar y, si se elige, `loteId` al vender. Las ventas, además, `sinVencidos: true`: saltea lo vencido y, si sin eso no alcanza o se eligió un lote vencido, rechaza con un 409 `LOTE_VENCIDO`, aunque la empresa permita el stock negativo
- Una transferencia entra con los mismos lotes con los que salió. Si llegó menos, no se sabe de cuál faltó: se toma lo que vence más tarde. Una anulación vuelve a los mismos lotes. En un recuento se cuenta el producto, no cada lote
- `POST /stock/lotes` dice de qué lote es lo que está sin lote. No es un movimiento, porque el stock no cambia
- Dejar de controlarlo con lotes en stock se rechaza con un 409 `PRODUCTO_CON_LOTES` hasta que se confirme con `aunquePierdaLotes`: los lotes quedan en 0 y el stock sigue igual
- La importación no carga el stock inicial de estos productos, porque el archivo no dice los lotes

## Alertas de vencimiento
Los lotes con stock que vencieron o están por vencer (HU-02-40). Se ven en Inventario → Vencimientos (`GET /stock/vencimientos`, `VencimientosService`), con el permiso `stock.ver`:
- La anticipación es de cada empresa: `negocios.dias_aviso_vencimiento`, 30 por defecto, de 1 a 365. Se cambia en Empresa → Preferencias
- El listado sale de la fecha en cada consulta, con el día de la empresa: no depende de que se haya avisado. El día del vencimiento todavía sirve
- El valor es al último costo y va solo con `costos.ver`
- Un lote vencido se da de baja desde ahí con `POST /stock/mermas`, con el tipo `VENCIDO` y su `loteId`
- `AvisosVencimientoService` avisa en la campana una vez cuando el lote entra en esos días y otra cuando vence, desde las 9 de la empresa, con un aviso por sucursal. Se revisa cada 15 minutos y en `lotes.aviso_vencimiento` queda el último que se mandó, para no repetirlo. En los tests no corre sola: se llama a `avisar()`
- No depende del plan: si la empresa baja de plan, sus lotes siguen venciendo. La baja como merma sí, por `CONTROL_INVENTARIO`

## Recuentos de inventario
Contar lo que hay en una sucursal para compararlo con el sistema (HU-02-33). Dependen de la función `CONTROL_INVENTARIO` del plan y del permiso `recuentos.hacer`:
- Al iniciarlo se guarda en `recuento_items` la lista de productos a contar: todos, los de una categoría con sus subcategorías o los que se eligen. Uno creado después no entra solo: se agrega al escanearlo (`agregado`)
- Lo contado se guarda en el momento. Escanear suma 1 en el servidor, así que varias personas pueden contar el mismo producto a la vez. La cantidad escrita a mano reemplaza a la que había y, si mientras tanto la cambió otra persona, se rechaza con un 409 `CONTEO_CAMBIO`
- Contar y finalizar no mueven stock. Al contar un producto se guarda también lo que decía el sistema (`stock_al_contar`): la diferencia sale de ahí, y no de lo que hay ahora, para que las ventas y los movimientos posteriores no la cambien
- `contado` en `null` es sin contar, que no es lo mismo que 0. Se puede finalizar con productos sin contar, confirmándolo con `aunqueFalten`: a esos no hay que ajustarlos
- Con `ocultarStock`, la cantidad del sistema no sale del backend mientras se cuenta, para nadie. Después la ve quien tiene `recuentos.aprobar`. Sin el permiso `stock.ver` no se ve nunca
- Un producto no puede estar en dos recuentos sin resolver (en curso o por aprobar) de la misma sucursal: se ajustaría dos veces. Lo controla `exigirSinOtroRecuento()`, dentro de `conCupo()`
- Quiénes contaron cada producto queda en `recuento_contadores`. La cuenta compartida figura como "Empleado"
- Uno finalizado lo revisa quien tiene además `recuentos.aprobar` y `stock.ver` (`RevisionRecuentosService`, HU-02-34). El valor de las diferencias es a costo y sale solo con `costos.ver`
- Al aprobarlo se ajustan todas las diferencias o ninguna, con movimientos `AJUSTE` que guardan su `recuentoId`. Se suma o se resta la diferencia: no se fija lo contado, así vale lo que se movió después. El costo de ese momento queda en `recuento_items`
- Si a un producto se le ajustó el stock o se le registró una merma después de contarlo (salvo un ajuste por devolución), y no se anuló, o si se anuló uno anterior al conteo, la diferencia puede estar ya corregida: se rechaza con un 409 `PRODUCTOS_AJUSTADOS` hasta que se confirme con `aunqueAjustados`
- El pedido lleva el `finalizadoEn` que se vio: si mientras tanto se volvió a contar, se rechaza con un 409 `RECUENTO_CAMBIO`
- Al pedir que se vuelvan a contar productos, el recuento vuelve a quedar en curso y se borra lo contado solo de esos (`recontar`). Descartarlo no cambia el stock
- No se borran: `deEmpresa()` lo rechaza, porque se irían sus movimientos
- `RecuentosService` y `RevisionRecuentosService` bloquean siempre en el mismo orden: el stock y el recuento

## Variantes de producto
Talles, colores u otras (HU-02-17). Son opcionales y dependen de la función `PRODUCTOS_AVANZADOS` del plan:
- Cada variante es una fila más de `productos`, con su SKU, sus códigos de barras, su precio y su stock. Los movimientos, las ventas y las compras apuntan a la variante igual que a un producto simple
- El producto que las agrupa (`conVariantes`) no se vende ni tiene stock. Donde se elija qué vender, ajustar o contar, filtrá `conVariantes: false`; en un listado agrupado, filtrá `productoPadreId: null` y sumá el stock de sus `variantes`
- Mostrala con su nombre y sus valores: `nombre` + `variante` ("Remera (M / Rojo)")
- La variante repite el nombre, la unidad, el costo, el IVA y el control de vencimiento del producto que la agrupa: al editarlo ahí se actualizan en la misma transacción. El precio, solo en las que tienen `precioPropio` en `false`. Desactivar el producto desactiva también sus variantes
- Se editan desde el producto que las agrupa: el precio, el SKU y el código de barras de cada una. Todavía no se pueden sumar ni quitar variantes después del alta

## Presentaciones de producto
Los bultos en los que se compra un producto, como "Caja x 12" (HU-02-09). Sirven para ingresar por bulto y vender por unidad:
- El stock y los movimientos van siempre en la unidad de medida del producto. La presentación (tabla `presentaciones`) solo dice cuánto trae cada bulto
- Son de cada producto simple o de cada variante, nunca del que agrupa variantes. Se cargan desde el detalle (`<Presentaciones>`, `PresentacionesService`), con `productos.editar`. Agregarlas y editarlas depende de la función `PRODUCTOS_AVANZADOS` del plan; quitarlas y usar las que ya están, no
- Para que una operación acepte bultos, sumá `bulto` (`BultoOpcional`) a su DTO y convertí con `aUnidades()` (`backend/src/stock/bultos.ts`) dentro de la transacción. La `cantidad` del pedido es entonces la de bultos, siempre entera. En la pantalla, `<ElegirPresentacion>`. Los ejemplos son el ajuste y la carga inicial; cuando existan las compras, falta hacer lo mismo
- El pedido lleva lo que traía el bulto al elegirlo: si cambió mientras tanto, se rechaza con un 409 `PRESENTACION_CAMBIO` y no se guarda nada
- El movimiento guarda las unidades y, aparte, cuántos bultos fueron y cómo era la presentación en ese momento (`bultos` y `presentacion`). Cambiar la equivalencia o quitarla no toca los movimientos anteriores
- El código de barras del bulto es una fila más de `codigos_barras`, con su `presentacionId`: no se repite con los de los productos. Al escanearlo, `buscarPorCodigo()` devuelve el producto con lo que trae, y se suma eso. Donde leas los códigos propios de un producto, filtrá `presentacionId: null`
- Con presentaciones, la unidad de medida no se puede cambiar: su equivalencia quedaría en otra unidad

## Etiquetas
Un PDF con el nombre, el precio y el código de barras de cada producto (HU-02-22), desde Productos → Etiquetas. El código está en `backend/src/productos/etiquetas/` y depende de la función `PRODUCTOS_AVANZADOS` del plan:
- Imprimir pide `productos.ver`; generar un código, `productos.editar`. El PDF no guarda nada: sale con el nombre, el precio y el código de ese momento
- El código interno es un EAN-13 que empieza con 29, el rango de uso interno, y se elige al azar entre los que no tiene ningún producto ni presentación de la empresa, aunque esté inactivo. Se genera solo a los que no tienen uno que se pueda imprimir
- Si un producto tiene varios códigos, va el primero que se cargó. Los de las presentaciones no se usan
- Los de fábrica se imprimen con su formato (EAN o UPC) y los demás en Code 128 (`simbologiaDe()`), que no lleva eñes ni tildes. Si un código no entra en la etiqueta de forma que se pueda leer, se rechaza con un 409 `CODIGO_NO_ENTRA`
- Los tamaños, en hoja A4 o en rollo, están en `formatos.ts`, y sus nombres en `frontend/src/lib/etiquetas.ts`: si sumás uno, va en los dos
- Hasta 500 productos y 2.000 etiquetas por vez

## Categorías
Agrupan los productos en dos niveles como máximo: categoría y subcategoría (HU-02-06):
- Las gestiona quien tiene el permiso `categorias.gestionar` (el Dueño y los Administradores, salvo que se lo den a otro rol). Los demás las ven y las eligen
- La categoría va solo en el producto. En las variantes queda en `null`: vale la del producto que las agrupa
- Al filtrar por una categoría principal, incluí también los productos de sus subcategorías
- Todo lo que asigne o cambie categorías va dentro de `conCupo()`: así no se repite un nombre ni se usa una que se está eliminando. Para validar la elegida, `buscarCategoria()` (`backend/src/categorias/categorias.ts`)

## Marcas
Cada empresa tiene las suyas (HU-02-07):
- No hay un alta aparte: el producto lleva el nombre en `marca` y, si no existe, `elegirMarca()` (`backend/src/marcas/marcas.ts`) la crea en la misma transacción. Todo lo que asigne marcas (como la importación) tiene que usarla, dentro de `conCupo()`
- No se repiten, sin distinguir mayúsculas ni tildes: lo controla también la base
- Igual que la categoría, va solo en el producto. En las variantes queda en `null`: vale la del producto que las agrupa
- Las corrige y las elimina quien tiene el permiso `productos.editar`. Con productos, aunque estén inactivos, no se puede eliminar

## Imágenes de productos
Cada producto puede tener una (HU-02-10):
- Los archivos los guarda `AlmacenService` (`backend/src/archivos/almacen.service.ts`) en la carpeta `ARCHIVOS_DIR` del servidor (sin valor, `backend/archivos`, que no se sube al repositorio). En la base va solo la ruta. Para pasar a un servicio externo alcanza con cambiar esa clase
- En producción, `ARCHIVOS_DIR` tiene que ser una carpeta que se conserve entre versiones y entre en el backup
- Al subirla, `ImagenProductosService` controla el contenido y guarda dos tamaños en WebP: el grande y la miniatura del listado. El archivo original no se guarda
- Se muestra con `<ImagenProducto>` (`frontend/src/components/ImagenProducto.tsx`), que pide la imagen con la sesión y, si no hay, pone el ícono
- Igual que la categoría, va solo en el producto. En las variantes queda en `null`: vale la del producto que las agrupa
- Cambiarla no modifica `actualizadoEn`: la edición no la toca, así que no hay nada que pisar

## Avisos
La campana de la barra superior muestra los avisos del sistema. Para avisar algo desde un módulo:
- Agregá el tipo en `backend/src/avisos/tipos.ts`, con el nombre y la descripción que se ven en las preferencias, el permiso que hace falta para recibirlo y la pantalla que abre. No lleva migración
- Emitilo con `publicarAviso(tx, negocioId, { ... })`, con el mismo `tx` de la operación. Si es de una sucursal, pasá `sucursalId` y solo lo recibe quien trabaja en ella
- Cada usuario elige qué tipos recibe y por qué canal (Mi perfil → Avisos). `publicarAviso()` ya lo respeta. Si no eligió nada, rigen los `canales` del tipo: casi todos llegan solo dentro del sistema
- El correo sale solo, hasta 30 segundos después de guardada la operación. No lo mandes aparte
- Lo que afecta la seguridad de una cuenta va con `avisarSeguridad(tx, usuarioId, { ... })`: llega siempre, por los dos canales
- Una consulta que el frontend repite sola lleva `@NoRenuevaSesion()`: si no, la sesión nunca vence por inactividad

## Registro de actividad
Lo consulta el Dueño en Administración → Registro de actividad (plan Completo), pero se guarda en todos los planes. Todo módulo que cambie algo importante (productos, precios, ajustes de stock) tiene que dejarlo registrado:
- Agregá la acción en `backend/src/auditoria/acciones.ts`, y su módulo y los campos que falten. No lleva migración
- Guardala con `registrarActividad(tx, negocioId, { ... })`, con el mismo `tx` de la operación, pasando los valores de `antes` y `despues`. Se queda solo con lo que cambió
- Solo se guardan los campos de `CAMPOS`. Nunca agregues ahí contraseñas, tokens ni otros secretos
- Si el valor es un código (como la moneda), sumá su texto en `frontend/src/lib/actividad.ts`
- Los registros no se editan ni se borran: `deEmpresa()` lo rechaza

## Vencimiento del plan
StockAI registra cada pago desde su panel, con la fecha hasta la que cubre. Hasta el primer pago, la empresa no tiene vencimiento:
- El backend avisa al Dueño 7 días y 1 día antes, y le da 5 días de gracia (`backend/src/planes/vencimiento.ts`). No hace falta configurar ninguna tarea: corre sola con el backend
- Después de la gracia, la empresa queda en modo consulta: se rechaza todo pedido que no sea `GET`. En un módulo nuevo no hay que hacer nada
- Si una ruta que solo consulta o exporta va por `POST`, marcala con `@EnModoConsulta()`

## Planes y precios
Se cambian desde el panel de StockAI (`/plataforma/planes`), sin tocar el código:
- El catálogo de `backend/src/planes/catalogo.ts` es solo el punto de partida. `npx prisma db seed` no pisa lo que se cambió desde el panel, ni vuelve a crear un plan eliminado
- El precio que paga cada empresa está en su suscripción (`suscripciones.precio_mensual`), no en el plan. Toma el del plan al empezarlo y en cada renovación
- Los límites y las funciones se leen del plan en cada pedido: un cambio rige en el momento para todas las empresas que lo tienen
- Una función nueva que dependa del plan se agrega en `backend/src/planes/funciones.ts` y aparece sola en el panel, sin marcar en ningún plan que ya exista

## Alta asistida de empresas
StockAI crea una empresa ya configurada desde su panel (`/plataforma/empresas/nueva`) e invita a su Dueño por correo:
- La empresa queda en estado `PENDIENTE` hasta que el Dueño acepta la invitación; ahí pasa a `ACTIVO`. Vale en los tres planes
- Si el correo no salió, venció o estaba mal, la invitación se reenvía desde el detalle de la empresa
- Sin `SMTP_URL`, el enlace de la invitación aparece en la consola del backend

## Titularidad de la empresa
El Dueño la transfiere desde Empresa → Transferir titularidad (plan Completo) y queda como Administrador:
- Es la única forma de cambiar al Dueño: cada empresa tiene siempre exactamente uno, y no se puede desactivar ni cambiarle el rol
- Un proceso que desactive cuentas o cambie roles tiene que dejar afuera al Dueño y controlarlo con la fila bloqueada, como `UsuariosService.bloquear()`

## Baja de la empresa
El Dueño la da de baja desde Empresa → Dar de baja la empresa (HU-01-33), con su contraseña y el nombre de la empresa. Vale en los tres planes y también en modo consulta:
- `POST /empresas/actual/baja` (`backend/src/empresas/baja/`) la pasa a `BAJA` y guarda cuándo en `negocios.baja_en`. No borra nada. Nadie de la empresa puede iniciar sesión (403 `EMPRESA_DE_BAJA`), y quien ya la tenía abierta solo ve el aviso
- Antes, `GET /empresas/actual/exportacion` descarga los productos con su stock, también los inactivos, y los movimientos de todas las sucursales. En Excel es un archivo con dos hojas, con hasta 20.000 movimientos; en CSV, un .zip con dos archivos, con hasta 100.000. Cuando existan las ventas, las compras y los clientes, sumalos en `ExportacionEmpresaService`
- StockAI la revierte desde el detalle de la empresa en su panel (`DELETE /plataforma/empresas/:id/baja`) hasta 30 días después (`DIAS_PARA_REVERTIR`, `plazo.ts`). Vuelve como estaba, con las mismas cuentas y el mismo plan. Un cambio a un plan inferior que ya estaba programado se aplica igual en su fecha
- Pasado ese plazo los datos siguen guardados: falta definir, con asesoramiento legal, cuánto se conservan y cómo se borran
- Una tarea que mande avisos tiene que saltear las empresas que no están en `ACTIVO`

## Buscador global
Está en la barra superior y se abre con Ctrl + K desde cualquier pantalla (HU-01-28). `GET /buscador` (`BuscadorService`) devuelve lo que encontró de cada tipo, hasta 6, y si hay más:
- La ruta no pide un permiso: el servicio busca solo en lo que el usuario puede ver, y lo demás no viene en la respuesta. Sin ninguno de `PERMISOS_BUSCADOR` (`frontend/src/lib/buscador.ts`), el buscador no se muestra
- Hoy busca los productos activos, con `coincide()`, por nombre, SKU o código de barras. La ubicación en el depósito se busca desde Productos e Inventario
- Faltan las ventas (MOD-03) y los clientes (MOD-04). Para sumar un tipo: su consulta en `BuscadorService.buscar()`, con su permiso; el permiso en `PERMISOS_BUSCADOR`, y su grupo en `agrupar()` (`frontend/src/components/menu/BuscadorGlobal.tsx`)
- Con Enter antes de ver los resultados, como hace un lector de códigos, abre el que se encontró si es uno solo

## Ayuda y soporte
El ícono de ayuda de la barra superior muestra los primeros pasos, las preguntas frecuentes y el contacto de soporte:
- El contacto se configura en `frontend/.env` (copiá `frontend/.env.example`) con `VITE_CONTACTO_STOCKAI` (correo) y `VITE_WHATSAPP_STOCKAI`: uno, el otro o los dos. Vale también para los avisos de plan vencido y de empresa suspendida. Vite lo lee al arrancar o al compilar: si lo cambiás, reiniciá `npm run dev` o volvé a hacer el build
- Las preguntas están en `frontend/src/lib/ayuda.ts`. Al terminar un módulo, sumá las suyas, con el permiso que hace falta para verlas
- Los primeros pasos se completan solos, según lo que la empresa ya hizo (`EmpresasService.primerosPasos()`)

## Escaneo con la cámara
Los navegadores solo dan acceso a la cámara con HTTPS o en `localhost`, así que en producción la app tiene que publicarse con HTTPS. Entrar desde el celular a la IP de la PC (`http://192.168...`) no alcanza.

Para probarlo en desarrollo con un Android:
1. En el celular, activá la depuración por USB (Opciones para desarrolladores) y conectalo a la PC
2. En el Chrome de la PC, abrí `chrome://inspect/#devices` → **Port forwarding**, cargá el puerto `5173` con la dirección `localhost:5173` y marcá **Enable port forwarding**
3. Con `npm run dev` corriendo, abrí `http://localhost:5173` en el Chrome del celular

En iPhone hace falta una dirección con HTTPS.

## Problemas comunes
- **No aparecen planes para elegir**: las migraciones crean las tablas vacías. Corré `npx prisma db seed` desde `backend/`.
- **`npm --version` da 12.x**: bajá a 11 con `npm install -g npm@11`. npm 12 puede reescribir el `package-lock.json` con otro formato.
- **`P3014` / `P1010` al correr `prisma migrate dev`**: el usuario no puede crear la shadow database. Solución como root:
  ```sql
  GRANT ALL PRIVILEGES ON *.* TO 'stockai'@'localhost';
  FLUSH PRIVILEGES;
  ```
- **Tests e2e**: `npm run test:e2e` levanta la app real y pega contra `/api/health`, así que necesita MySQL corriendo y el `.env` configurado.