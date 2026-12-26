export type Pregunta = {
  pregunta: string
  respuesta: string
  // Pantalla donde se resuelve.
  enlace?: { texto: string; ruta: string }
  // Permisos para verla. Sin permisos, la ve cualquiera con sesión.
  permisos?: string[]
  // Para quien ya tiene empresa.
  conEmpresa?: boolean
  // No aplica a la cuenta de empleado compartida: la maneja el administrador.
  cuentaPropia?: boolean
}

// Preguntas frecuentes de la ayuda (HU-01-34). Al terminar un módulo, sumá las suyas.
export const PREGUNTAS: Pregunta[] = [
  {
    pregunta: '¿Cómo sumo a las personas que trabajan conmigo?',
    respuesta:
      'Desde Usuarios y roles. Con el plan Completo podés crearles una cuenta o invitarlas por correo, con el rol y las sucursales de cada una. Con el Intermedio creás una cuenta de empleado que comparte todo el personal. El Básico es para un único usuario.',
    enlace: { texto: 'Ir a Usuarios y roles', ruta: '/usuarios' },
    permisos: ['usuarios.gestionar'],
  },
  {
    pregunta: '¿Cómo elijo qué puede hacer cada rol?',
    respuesta:
      'En Usuarios y roles, con "Editar permisos". Por separado podés habilitar ver y editar productos, ver costos, cambiar precios, ajustar stock, transferir, reservar, hacer y aprobar recuentos y ver reportes. Con el plan Intermedio elegís los de la cuenta de empleado, que al principio solo consulta productos y stock; con el Completo, los de cada rol. Los cambios valen al instante.',
    enlace: { texto: 'Ir a Usuarios y roles', ruta: '/usuarios' },
    permisos: ['usuarios.ver', 'roles.gestionar'],
  },
  {
    pregunta: 'Invité a alguien y no le llegó el correo, ¿qué hago?',
    respuesta:
      'Pedile que revise el correo no deseado. Si no está, reenviá la invitación desde Usuarios y roles: el enlace nuevo vale 72 horas y el anterior deja de funcionar.',
    enlace: { texto: 'Ir a Usuarios y roles', ruta: '/usuarios' },
    permisos: ['usuarios.gestionar'],
  },
  {
    pregunta: '¿Cómo agrego otra sucursal?',
    respuesta:
      'Desde Sucursales, con el plan Completo. Los demás planes incluyen solo la principal.',
    enlace: { texto: 'Ir a Sucursales', ruta: '/sucursales' },
    permisos: ['sucursales.gestionar'],
  },
  {
    pregunta: '¿Cómo cargo un producto?',
    respuesta:
      'Desde Productos → Nuevo producto. Alcanza con el nombre, la unidad de medida y el precio de venta. Queda disponible en todas las sucursales, con stock 0.',
    enlace: { texto: 'Cargar un producto', ruta: '/productos/nuevo' },
    permisos: ['productos.ver', 'productos.editar'],
  },
  {
    pregunta: '¿Cómo encuentro rápido un producto?',
    respuesta:
      'Con el buscador de la barra superior o con Ctrl + K, desde cualquier pantalla. Escribí parte del nombre, el SKU o el código de barras, o escanealo con un lector. Elegí con las flechas y Enter, o con un clic, y se abre el producto. Los inactivos no aparecen: buscalos en Productos.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver'],
  },
  {
    pregunta: '¿Cómo cargo un producto parecido a otro?',
    respuesta:
      'Desde Productos, con el botón Duplicar de cada uno, o desde su detalle. Se abre el alta con sus datos, su imagen y sus variantes, sin el SKU, los códigos de barras ni el stock. Cambiá lo que haga falta: el producto nuevo se crea cuando guardás.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver', 'productos.editar'],
  },
  {
    pregunta: 'Tengo mis productos en Excel, ¿cómo los importo?',
    respuesta:
      'Desde Productos → Importar. Descargá la plantilla, completá un producto por fila y subila en .xlsx o .csv, con hasta 5.000 productos. Antes de guardar ves qué se crea, qué se actualiza y los errores de cada fila. Podés incluir el stock inicial de una sucursal. Las filas con errores se descargan con su motivo, para corregirlas y volver a subirlas.',
    enlace: { texto: 'Importar productos', ruta: '/productos/importar' },
    permisos: ['productos.ver', 'productos.editar'],
  },
  {
    pregunta: '¿Cómo descargo mis productos y el stock?',
    respuesta:
      'Desde Productos → Exportar, en Excel o CSV. Se descargan todos los que coinciden con los filtros que elegiste, con el stock de cada sucursal en la que trabajás. Tiene las mismas columnas que la plantilla: podés corregir los datos y volver a subirlo desde Importar. El stock y los productos con variantes no se cambian desde el archivo.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver'],
  },
  {
    pregunta: '¿Cómo calculo el precio con mi margen?',
    respuesta:
      'Al cargar o editar un producto, escribí el costo y el margen, y calculamos el precio de venta. Si escribís el precio, calculamos el margen. El margen es sobre el costo: con un costo de $ 100 y un margen de 50 %, el precio es $ 150. Los dos importes van con IVA incluido. Si el precio queda por debajo del costo, te avisamos antes de guardar.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver', 'productos.editar', 'costos.ver'],
  },
  {
    pregunta: '¿Cómo cambio el precio u otro dato de un producto?',
    respuesta:
      'Desde Productos, con el lápiz de cada uno. El precio nuevo vale para todas las sucursales. El stock no se cambia ahí, sino con un ajuste desde Inventario, y la unidad de medida queda fija cuando el producto ya tiene movimientos.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver', 'productos.editar'],
  },
  {
    pregunta: '¿Cómo aumento muchos precios a la vez?',
    respuesta:
      'Con los planes Intermedio y Completo, desde Productos → Actualizar precios. Elegí todos los productos, los de una categoría o una marca, o buscalos uno por uno. Después indicá un porcentaje o un monto fijo, si cambia el costo, el precio de venta o los dos, y cómo redondear. Antes de confirmar ves cómo queda cada uno y podés quitar los que no quieras cambiar.',
    enlace: { texto: 'Actualizar precios', ruta: '/productos/actualizar-precios' },
    permisos: ['productos.ver', 'productos.editar', 'precios.editar'],
  },
  {
    pregunta: '¿Cómo veo cuánto aumentó un producto?',
    respuesta:
      'Con los planes Intermedio y Completo, abrí el producto y tocá Ver historial de precios. Ves cada cambio del costo y del precio, cuánto subió o bajó, qué margen quedó, cuándo fue y quién lo hizo. Podés elegir un rango de fechas. No se puede editar ni eliminar.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver', 'costos.ver'],
  },
  {
    pregunta: 'Vendo ropa o calzado, ¿cómo cargo los talles y colores?',
    respuesta:
      'Con los planes Intermedio y Completo, al crear el producto marcá "Viene en talles, colores u otras variantes", definí los atributos y elegí qué combinaciones vendés. Cada una tiene su propio stock, SKU y códigos de barras, y puede tener otro precio.',
    enlace: { texto: 'Cargar un producto', ruta: '/productos/nuevo' },
    permisos: ['productos.ver', 'productos.editar'],
  },
  {
    pregunta: '¿Cómo ingreso mercadería por caja o bulto?',
    respuesta:
      'Con los planes Intermedio y Completo, abrí el producto y agregale una presentación, por ejemplo Caja de 12. Después, al ajustar el stock o al cargar el inicial, elegí la caja al lado de la cantidad: se convierte sola a unidades, que es como se guarda y se vende. Si la caja tiene su propio código de barras, al escanearlo se suma lo que trae. Cambiar cuánto trae no modifica lo que ya ingresaste.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver', 'productos.editar'],
  },
  {
    pregunta: '¿Cómo cargo los códigos de barras?',
    respuesta:
      'Al crear o editar el producto, escribí el código o escanealo con un lector. Puede tener más de uno: apretá Enter después de cada uno. Un código no puede estar en dos productos activos. Si es de fábrica (EAN o UPC), controlamos que esté bien escrito; también podés usar códigos propios.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver', 'productos.editar'],
  },
  {
    pregunta: '¿Cómo imprimo etiquetas con el código y el precio?',
    respuesta:
      'Con los planes Intermedio y Completo, desde Productos → Etiquetas. Escaneá o buscá los productos, escribí cuántas etiquetas querés de cada uno y elegí si van en hoja A4 o en rollo, y el tamaño. Se descarga un PDF: imprimilo al 100 %, sin ajustar a la página. Si un producto no tiene código de barras, con permiso para editar productos podés generarle uno ahí mismo.',
    enlace: { texto: 'Imprimir etiquetas', ruta: '/productos/etiquetas' },
    permisos: ['productos.ver'],
  },
  {
    pregunta: 'Vendo por peso o por metro, ¿cómo lo cargo?',
    respuesta:
      'Al crear el producto elegí su unidad de medida: unidad, kg, g, litro, ml o metro. El precio es por esa unidad. Por unidad, las cantidades son enteras; con las demás podés usar hasta 3 decimales.',
    enlace: { texto: 'Cargar un producto', ruta: '/productos/nuevo' },
    permisos: ['productos.ver', 'productos.editar'],
  },
  {
    pregunta: '¿Cómo saco un producto que ya no vendo?',
    respuesta:
      'Desde Productos, con el botón Desactivar de cada uno. Si todavía tiene stock, primero ves cuánto queda en cada sucursal. Deja de aparecer en el inventario y en las búsquedas, pero conserva su historial. Para recuperarlo, elegí Inactivos en el filtro Estado y tocá Reactivar.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver', 'productos.desactivar'],
  },
  {
    pregunta: '¿Dónde veo todo lo de un producto?',
    respuesta:
      'Desde Productos, tocá su nombre. Ves sus datos y precios y, según tus permisos, también el costo, el margen, el stock de cada sucursal y los últimos movimientos. Desde ahí también podés editarlo, ajustar su stock y ver el historial completo.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver'],
  },
  {
    pregunta: '¿Cómo encuentro un producto?',
    respuesta:
      'Desde Productos, buscá por nombre, SKU, código de barras o ubicación en el depósito. Podés filtrar por categoría, por marca, por estado y por stock, y tocar el título de una columna para ordenar. El stock es el de la sucursal que elegiste arriba.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver'],
  },
  {
    pregunta: '¿Cómo uso un lector de códigos de barras?',
    respuesta:
      'Conectalo por USB o Bluetooth: escribe como un teclado y no hay que configurar nada. En Productos, escaneá en el buscador y se abre el producto. Si ninguno tiene ese código, te lo avisamos y, si tenés permiso, podés crearlo con el código ya cargado.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver'],
  },
  {
    pregunta: '¿Puedo escanear con la cámara del celular?',
    respuesta:
      'Sí. Entrá a StockAI desde el navegador del celular y tocá "Cámara", al lado del buscador de Productos o del campo para escanear en ajustes, transferencias, recuentos, mermas y etiquetas. La primera vez, el navegador te pide permiso. Poné el código dentro del recuadro: suena cuando lo lee. Para sumar otra unidad del mismo producto, alejá la cámara un momento y volvé a apuntar. Si no se puede usar la cámara, escribí el código a mano.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver'],
  },
  {
    pregunta: '¿Cómo ajusto el stock de varios productos a la vez?',
    respuesta:
      'Desde Inventario → Ajustar varios. Escaneá cada producto: si lo volvés a escanear, suma 1; también podés escribir la cantidad. Elegí si sumás, restás o fijás lo que contaste, indicá el motivo y confirmá todo junto.',
    enlace: { texto: 'Ajustar varios productos', ruta: '/stock/ajuste' },
    permisos: ['stock.ver', 'stock.ajustar'],
  },
  {
    pregunta: '¿Cómo cargo las cantidades con las que arranco?',
    respuesta:
      'Desde Inventario → Cargar stock inicial. Contá lo que hay en el local, escribí la cantidad de cada producto y guardá todo junto. Se carga una sola vez por producto en cada sucursal: después, se corrige con un ajuste.',
    enlace: { texto: 'Cargar stock inicial', ruta: '/stock/inicial' },
    permisos: ['stock.ver', 'stock.ajustar'],
  },
  {
    pregunta: '¿Cómo veo cuánto stock tengo?',
    respuesta:
      'Desde Inventario ves el stock de cada producto y su estado. Es crítico cuando queda la mitad del mínimo o menos, y bajo cuando llega al mínimo. Si tenés varias sucursales, arriba elegís una o, si administrás la empresa, todas juntas.',
    enlace: { texto: 'Ir a Inventario', ruta: '/stock' },
    permisos: ['stock.ver'],
  },
  {
    pregunta: '¿Cómo sé qué tengo que reponer?',
    respuesta:
      'Desde Stock crítico ves juntos los productos sin stock, críticos y bajos, primero los más urgentes. Para que un producto aparezca antes de agotarse, definí su mínimo en Inventario. Si además tiene máximo, te decimos cuánto reponer. En el Panel ves cuántos son.',
    enlace: { texto: 'Ir a Stock crítico', ruta: '/stock/critico' },
    permisos: ['stock.ver'],
  },
  {
    pregunta: '¿Cómo armo la lista de lo que tengo que comprar?',
    respuesta:
      'Con los planes Intermedio y Completo, desde Stock crítico → Armar lista de reposición. Te sugerimos cuánto comprar para llegar al máximo de cada producto o, si no tiene, al doble de su mínimo, sin contar lo que está por llegar. Podés cambiar las cantidades, quitar productos, agruparlos y exportar la lista a Excel. Si a otra sucursal le sobra, te sugerimos traerlo de ahí.',
    enlace: { texto: 'Armar la lista', ruta: '/stock/reposicion' },
    permisos: ['stock.ver'],
  },
  {
    pregunta: '¿Cómo me entero de que un producto llegó al mínimo?',
    respuesta:
      'Definí su mínimo en Inventario. Cuando un movimiento lo deja en esa cantidad o menos, te avisamos en la campana y queda en Inventario → Alertas hasta que se recupere. Si se queda sin stock, te avisamos de nuevo. En las preferencias de avisos podés pedirlo también por correo.',
    enlace: { texto: 'Ver las alertas', ruta: '/stock/alertas' },
    permisos: ['stock.ver'],
  },
  {
    pregunta: '¿Cómo reservo mercadería para un cliente?',
    respuesta:
      'Con los planes Intermedio y Completo, desde Inventario o desde el detalle del producto, con el botón Reservar. Indicá cuánto, para quién y hasta qué día. El stock no cambia, pero baja lo disponible, y lo reservado no se puede enviar a otra sucursal. Al pasar ese día o si la cancelás, vuelve a estar disponible. En Inventario → Reservas ves todas. La cuenta de empleado necesita el permiso para reservar.',
    enlace: { texto: 'Ver las reservas', ruta: '/stock/reservas' },
    permisos: ['stock.ver', 'stock.reservar'],
  },
  {
    pregunta: '¿Cómo corrijo el stock de un producto?',
    respuesta:
      'Desde Inventario, con el botón ± de cada producto. Podés sumar, restar o fijar la cantidad que contaste, y ves cómo queda antes de confirmar. Siempre se pide el motivo. Si sale más de lo que hay, se rechaza o se registra con un aviso, según las preferencias de la empresa.',
    enlace: { texto: 'Ir a Inventario', ruta: '/stock' },
    permisos: ['stock.ver', 'stock.ajustar'],
  },
  {
    pregunta: '¿Cómo paso mercadería de una sucursal a otra?',
    respuesta:
      'Con el plan Completo, desde Transferencias → Nueva transferencia. Elegí a dónde va, agregá los productos y confirmá: salen del stock de tu sucursal y quedan en tránsito. Cuando llegan, la otra sucursal confirma la recepción y se suman a su stock. Mientras están en tránsito, la que envió puede cancelarla y el stock vuelve.',
    enlace: { texto: 'Ir a Transferencias', ruta: '/stock/transferencias' },
    permisos: ['stock.ver', 'stock.transferir'],
  },
  {
    pregunta: '¿Dónde veo la mercadería que está por llegar?',
    respuesta:
      'En Inventario, con el botón "Por llegar": está todo lo que otra sucursal te envió y todavía no recibiste, con su fecha estimada y las entregas atrasadas primero. También lo ves en cada producto de Inventario y en su detalle. No suma al stock hasta que se recibe. La fecha la indica quien envía la transferencia y, si cambia, se corrige desde ella.',
    enlace: { texto: 'Ver lo que está por llegar', ruta: '/stock/por-llegar' },
    permisos: ['stock.ver'],
  },
  {
    pregunta: '¿Qué hago si en una transferencia llegó menos de lo que enviaron?',
    respuesta:
      'Abrí la transferencia, tocá "Confirmar recepción" y después "Llegó menos". Escribí cuánto llegó de cada producto y, de lo que falta, elegí por qué y qué hacer: registrarlo como merma de la sucursal que lo envió o devolverlo a su stock. Se suma solo lo que llegó, y la otra sucursal recibe un aviso y ve la diferencia.',
    enlace: { texto: 'Ir a Transferencias', ruta: '/stock/transferencias' },
    permisos: ['stock.ver', 'stock.transferir'],
  },
  {
    pregunta: '¿Cómo hago un recuento de inventario?',
    respuesta:
      'Con los planes Intermedio y Completo, desde Recuentos → Nuevo recuento. Elegí si contás todo, una categoría o algunos productos, y escaneá cada uno o escribí la cantidad. Se guarda solo: podés seguir después y contar entre varias personas. Si querés que se cuente sin saber cuánto debería haber, ocultá la cantidad del sistema. Finalizarlo no cambia el stock: falta aprobarlo.',
    enlace: { texto: 'Ir a Recuentos', ruta: '/stock/recuentos' },
    permisos: ['recuentos.hacer'],
  },
  {
    pregunta: '¿Cómo ajusto el stock con lo que se contó?',
    respuesta:
      'Abrí el recuento finalizado desde Recuentos: ves lo contado, lo que decía el sistema, la diferencia y cuánto vale a costo. Al aprobarlo se ajustan todas las diferencias juntas, y se tiene en cuenta lo que se movió después de contar. Si algo no te cierra, elegí los productos que haya que volver a contar, o descartá el recuento: el stock queda como estaba.',
    enlace: { texto: 'Ir a Recuentos', ruta: '/stock/recuentos' },
    permisos: ['recuentos.hacer', 'recuentos.aprobar'],
  },
  {
    pregunta: '¿Cómo registro algo que se rompió, venció, robaron o usamos?',
    respuesta:
      'Con los planes Intermedio y Completo, desde Inventario → Registrar merma. Escaneá o buscá los productos, escribí cuánto se perdió de cada uno y elegí si fue rotura, vencido, robo o consumo interno. Se descuenta del stock y queda guardado el costo de ese momento. No se puede registrar más de lo que hay.',
    enlace: { texto: 'Registrar una merma', ruta: '/stock/mermas/nueva' },
    permisos: ['stock.ver', 'stock.ajustar'],
  },
  {
    pregunta: '¿Cómo llevo los lotes y las fechas de vencimiento?',
    respuesta:
      'Con los planes Intermedio y Completo, al crear o editar el producto marcá "Controlar lotes y vencimiento". Desde ahí, cada vez que ingresa stock te pedimos el lote y cuándo vence. Al sacar se descuenta primero el que vence antes, y en ajustes, mermas y transferencias podés elegir otro. En el producto ves cuánto hay de cada lote. Lo que tenías antes queda sin lote: ahí mismo podés indicar de cuál es.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver', 'productos.editar'],
  },
  {
    pregunta: '¿Cómo me entero de que algo está por vencer?',
    respuesta:
      'Si el producto lleva control de vencimiento, te avisamos en la campana 30 días antes y otra vez cuando vence. En Inventario → Vencimientos ves todos los lotes vencidos y por vencer, con su cantidad y, si podés ver los costos, cuánto valen. Desde ahí podés dar de baja un lote vencido como merma. Los días de anticipación se cambian en las preferencias de la empresa.',
    enlace: { texto: 'Ver los vencimientos', ruta: '/stock/vencimientos' },
    permisos: ['stock.ver'],
  },
  {
    pregunta: '¿Cómo veo cuánto pierdo en mermas?',
    respuesta:
      'Con los planes Intermedio y Completo, desde Mermas. Ves cuántas unidades se perdieron de cada tipo y, si podés ver los costos, cuánto valen. Podés elegir las fechas y el tipo. Si tenés varias sucursales, también ves el total de cada una.',
    enlace: { texto: 'Ir a Mermas', ruta: '/stock/mermas' },
    permisos: ['stock.reportes'],
  },
  {
    pregunta: '¿Cómo sé cuánto dinero tengo en mercadería?',
    respuesta:
      'Con los planes Intermedio y Completo, desde Reportes de inventario. Ves cuánto vale tu stock a costo y a precio de venta, y la ganancia potencial, por categoría, marca y sucursal. Lo podés descargar en Excel. Los productos sin costo cargado y los que tienen stock negativo no suman: aparecen aparte, para que los corrijas.',
    enlace: { texto: 'Ir a Reportes de inventario', ruta: '/stock/reportes' },
    permisos: ['stock.reportes', 'costos.ver'],
  },
  {
    pregunta: '¿Cómo sé por qué un producto tiene esa cantidad?',
    respuesta:
      'Desde Movimientos ves todas las entradas y salidas: cuándo fue, qué producto, cuánto se movió, cuánto quedó, el motivo y quién lo hizo. Podés filtrar por producto, sucursal, tipo, usuario y fechas, y descargar el resultado en Excel. No se pueden editar ni eliminar, pero podés anular un ajuste o una merma cargados por error.',
    enlace: { texto: 'Ir a Movimientos', ruta: '/stock/movimientos' },
    permisos: ['stock.ver'],
  },
  {
    pregunta: '¿Cómo deshago un ajuste o una merma que cargué mal?',
    respuesta:
      'Desde Movimientos, tocá "Anular" en el que está mal e indicá por qué. Se crea el movimiento inverso, el stock vuelve a lo que corresponde y los dos quedan en el historial. Cada uno se anula una sola vez, y una merma anulada deja de sumar en Mermas. Lo que viene de una transferencia o de un recuento no se anula desde ahí.',
    enlace: { texto: 'Ir a Movimientos', ruta: '/stock/movimientos' },
    permisos: ['stock.ver', 'stock.ajustar'],
  },
  {
    pregunta: '¿Cómo defino el stock mínimo y máximo?',
    respuesta:
      'Desde Inventario, con el lápiz de cada producto. Para usar los mismos valores en varios, marcalos y tocá "Definir mínimo y máximo". El mínimo marca cuándo reponer y el máximo, hasta cuánto. Son propios de cada sucursal y de cada talle o color.',
    enlace: { texto: 'Ir a Inventario', ruta: '/stock' },
    permisos: ['stock.ver', 'stock.ajustar'],
  },
  {
    pregunta: '¿Cómo indico en qué góndola o estante está cada producto?',
    respuesta:
      'Desde Inventario o desde el detalle del producto, con el botón "Cambiar ubicación". Escribila como te sirva, por ejemplo "Góndola 3, estante B": es propia de cada sucursal y de cada talle o color. La ves en Productos, en Inventario y en los recuentos, donde también podés buscar por ella y ordenar la lista para recorrer el depósito.',
    enlace: { texto: 'Ir a Inventario', ruta: '/stock' },
    permisos: ['stock.ver', 'stock.ajustar'],
  },
  {
    pregunta: '¿Cómo agrupo los productos por categoría?',
    respuesta:
      'Creá las categorías desde Categorías; cada una puede tener subcategorías, como Remeras dentro de Ropa. Después elegí la de cada producto al cargarlo o al editarlo. Para eliminar una que tiene productos, primero elegís a cuál pasan.',
    enlace: { texto: 'Ir a Categorías', ruta: '/productos/categorias' },
    permisos: ['productos.ver', 'categorias.gestionar'],
  },
  {
    pregunta: '¿Cómo cargo la marca de un producto?',
    respuesta:
      'Escribila en el campo Marca al cargarlo o al editarlo: si ya existe, la elegís de la lista; si no, se crea al guardar. Desde Marcas podés corregirle el nombre o eliminarla, si no tiene productos.',
    enlace: { texto: 'Ir a Marcas', ruta: '/productos/marcas' },
    permisos: ['productos.ver', 'productos.editar'],
  },
  {
    pregunta: '¿Cómo agrego una foto a un producto?',
    respuesta:
      'Elegila con Agregar imagen al cargarlo o al editarlo. Puede ser JPG, PNG o WebP, de hasta 5 MB. Se ve en Productos y en el detalle, y la podés cambiar o quitar cuando quieras. Si el producto tiene talles o colores, la foto es la misma para todos.',
    enlace: { texto: 'Ir a Productos', ruta: '/productos' },
    permisos: ['productos.ver', 'productos.editar'],
  },
  {
    pregunta: '¿Cómo cambio de plan?',
    respuesta:
      'Desde Mi plan. Si pedís uno superior, StockAI lo activa. Si pasás a uno inferior, primero ves qué perdés y elegís qué conservar. En ningún caso se borran tus datos.',
    enlace: { texto: 'Ir a Mi plan', ruta: '/plan' },
    permisos: ['plan.gestionar'],
  },
  {
    pregunta: '¿Qué pasa si se vence el plan?',
    respuesta:
      'Tenés 5 días más con el servicio completo. Después, la empresa queda en modo consulta: se puede ver la información, pero no registrar operaciones. Al registrarse el pago, todo vuelve a funcionar.',
    enlace: { texto: 'Ir a Mi plan', ruta: '/plan' },
    permisos: ['plan.gestionar'],
  },
  {
    pregunta: '¿Cómo doy de baja mi empresa?',
    respuesta:
      'Lo hace el Dueño desde Empresa → Dar de baja la empresa, con el nombre de la empresa y su contraseña. Antes podés descargar tus productos, el stock y los movimientos en Excel o CSV. Al confirmar, nadie de la empresa puede ingresar. Durante 30 días le podés pedir a StockAI que la revierta.',
    enlace: { texto: 'Ir a Empresa', ruta: '/empresa' },
    permisos: ['empresa.editar', 'plan.gestionar'],
  },
  {
    pregunta: 'No veo una pantalla o no puedo hacer algo, ¿por qué?',
    respuesta:
      'Lo que ves depende de tu rol y del plan de la empresa. Si te falta un acceso, pedíselo a un administrador de tu empresa.',
    conEmpresa: true,
  },
  {
    pregunta: '¿Cómo cambio mi contraseña?',
    respuesta:
      'Desde Mi perfil, con tu contraseña actual. Ahí también podés activar la verificación en dos pasos para proteger más tu cuenta.',
    enlace: { texto: 'Ir a Mi perfil', ruta: '/perfil' },
    cuentaPropia: true,
  },
  {
    pregunta: 'Dejé la sesión abierta en otro dispositivo, ¿cómo la cierro?',
    respuesta:
      'En Sesiones activas ves dónde está abierta tu cuenta y podés cerrar una sesión o todas las demás.',
    enlace: { texto: 'Ir a Sesiones activas', ruta: '/sesiones' },
  },
  {
    pregunta: '¿Cómo elijo qué avisos recibo?',
    respuesta:
      'En las preferencias de avisos elegís cuáles recibís dentro del sistema y cuáles por correo. Los de seguridad de tu cuenta llegan siempre.',
    enlace: { texto: 'Ir a las preferencias', ruta: '/perfil/avisos' },
    conEmpresa: true,
  },
]
