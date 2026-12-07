-- MYPE Cloud Manager v3 - Esquema de base de datos (PostgreSQL 16)
-- Se ejecuta automáticamente la primera vez que se crea el volumen de datos.
-- Si ya tenías una versión anterior:  docker compose down -v  (borra datos) y vuelve a levantar.
-- Cantidades en NUMERIC(12,3) para permitir venta a granel (kg / litros).

-- ===================== Organización =====================
CREATE TABLE sucursales (
  id        SERIAL PRIMARY KEY,
  nombre    VARCHAR(100) NOT NULL UNIQUE,
  direccion VARCHAR(200),
  telefono  VARCHAR(20),
  activo    BOOLEAN NOT NULL DEFAULT TRUE
);

-- Configuración del negocio (una sola fila, id = 1)
CREATE TABLE configuracion (
  id                     INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  nombre_negocio         VARCHAR(120) NOT NULL DEFAULT 'Mi Bodega',
  razon_social           VARCHAR(150),
  ruc                    VARCHAR(11),
  direccion              VARCHAR(200),
  telefono               VARCHAR(20),
  email                  VARCHAR(120),
  color_primario         VARCHAR(7)   NOT NULL DEFAULT '#1f6feb',
  logo_key               VARCHAR(200),
  mensaje_ticket         VARCHAR(200) DEFAULT '¡Gracias por su compra!',
  igv_porcentaje         NUMERIC(5,2) NOT NULL DEFAULT 18.00,
  alerta_email           VARCHAR(120),
  requiere_caja          BOOLEAN NOT NULL DEFAULT TRUE,
  max_descuento_vendedor NUMERIC(5,2) NOT NULL DEFAULT 10.00,   -- % máximo que puede aplicar un vendedor
  dias_alerta_vencimiento INT NOT NULL DEFAULT 30,
  validez_cotizacion     INT NOT NULL DEFAULT 7                  -- días
);

CREATE TABLE usuarios (
  id            SERIAL PRIMARY KEY,
  nombre        VARCHAR(100) NOT NULL,
  email         VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(200) NOT NULL,
  rol           VARCHAR(20)  NOT NULL CHECK (rol IN ('admin', 'vendedor')),
  sucursal_id   INT REFERENCES sucursales(id),
  activo        BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ===================== Catálogo =====================
CREATE TABLE categorias (
  id     SERIAL PRIMARY KEY,
  nombre VARCHAR(80) NOT NULL UNIQUE
);

CREATE TABLE productos (
  id            SERIAL PRIMARY KEY,
  codigo        VARCHAR(40)   NOT NULL UNIQUE,
  codigo_barras VARCHAR(40)   UNIQUE,
  nombre        VARCHAR(150)  NOT NULL,
  categoria_id  INT REFERENCES categorias(id) ON DELETE SET NULL,
  unidad        VARCHAR(3)    NOT NULL DEFAULT 'UND' CHECK (unidad IN ('UND', 'KG', 'LT')),  -- KG/LT = granel
  precio        NUMERIC(10,2) NOT NULL CHECK (precio >= 0),   -- precio por unidad base, incluye IGV
  costo         NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (costo >= 0),
  stock_minimo  NUMERIC(12,3) NOT NULL DEFAULT 5 CHECK (stock_minimo >= 0),
  imagen_key    VARCHAR(200),
  activo        BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Presentaciones: paquete, caja, six-pack... (factor = unidades base que contiene)
CREATE TABLE presentaciones (
  id            SERIAL PRIMARY KEY,
  producto_id   INT NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
  nombre        VARCHAR(60) NOT NULL,
  factor        NUMERIC(12,3) NOT NULL CHECK (factor > 0),
  precio        NUMERIC(10,2) NOT NULL CHECK (precio >= 0),
  codigo_barras VARCHAR(40) UNIQUE,
  activo        BOOLEAN NOT NULL DEFAULT TRUE
);

-- Stock por sucursal (en unidad base)
CREATE TABLE inventario (
  producto_id INT NOT NULL REFERENCES productos(id),
  sucursal_id INT NOT NULL REFERENCES sucursales(id),
  stock       NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (stock >= 0),
  PRIMARY KEY (producto_id, sucursal_id)
);

-- ===================== Terceros =====================
CREATE TABLE clientes (
  id             SERIAL PRIMARY KEY,
  tipo_documento VARCHAR(5) CHECK (tipo_documento IN ('DNI', 'RUC', 'CE')),
  documento      VARCHAR(15),
  nombre         VARCHAR(150) NOT NULL,
  telefono       VARCHAR(20),
  email          VARCHAR(120),
  direccion      VARCHAR(200),
  limite_credito NUMERIC(12,2),             -- NULL = sin fiado permitido; 0 = sin límite
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE proveedores (
  id           SERIAL PRIMARY KEY,
  ruc          VARCHAR(11),
  razon_social VARCHAR(150) NOT NULL,
  contacto     VARCHAR(100),
  telefono     VARCHAR(20),
  email        VARCHAR(120),
  direccion    VARCHAR(200),
  activo       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ===================== Promociones =====================
CREATE TABLE promociones (
  id           SERIAL PRIMARY KEY,
  nombre       VARCHAR(100) NOT NULL,
  tipo         VARCHAR(12) NOT NULL CHECK (tipo IN ('porcentaje', 'nxm')),
  producto_id  INT REFERENCES productos(id) ON DELETE CASCADE,
  categoria_id INT REFERENCES categorias(id) ON DELETE CASCADE,
  valor        NUMERIC(5,2),                -- % para tipo porcentaje
  lleva        INT,                         -- nxm: lleva N...
  paga         INT,                         -- ...paga M
  desde        DATE,
  hasta        DATE,
  activo       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (producto_id IS NOT NULL OR categoria_id IS NOT NULL),
  CHECK ((tipo = 'porcentaje' AND valor > 0 AND valor <= 100) OR (tipo = 'nxm' AND lleva > paga AND paga >= 1))
);

-- ===================== Caja =====================
CREATE TABLE cajas (
  id                SERIAL PRIMARY KEY,
  sucursal_id       INT NOT NULL REFERENCES sucursales(id),
  usuario_id        INT NOT NULL REFERENCES usuarios(id),
  monto_apertura    NUMERIC(12,2) NOT NULL DEFAULT 0,
  abierta_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cerrada_at        TIMESTAMPTZ,
  esperado_efectivo NUMERIC(12,2),
  monto_contado     NUMERIC(12,2),
  diferencia        NUMERIC(12,2),
  observacion       VARCHAR(250),
  estado            VARCHAR(10) NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'cerrada'))
);
CREATE UNIQUE INDEX ux_caja_abierta ON cajas(usuario_id, sucursal_id) WHERE estado = 'abierta';

-- ===================== Ventas =====================
CREATE TABLE ventas (
  id             SERIAL PRIMARY KEY,
  client_uuid    UUID UNIQUE,                -- idempotencia de ventas registradas sin conexión
  sucursal_id    INT NOT NULL REFERENCES sucursales(id),
  caja_id        INT REFERENCES cajas(id),
  cliente_id     INT REFERENCES clientes(id) ON DELETE SET NULL,
  usuario_id     INT NOT NULL REFERENCES usuarios(id),
  cotizacion_id  INT,
  descuento      NUMERIC(12,2) NOT NULL DEFAULT 0,   -- total de descuentos (promociones + manual)
  total          NUMERIC(12,2) NOT NULL DEFAULT 0,
  saldo          NUMERIC(12,2) NOT NULL DEFAULT 0,   -- pendiente de cobro (fiado)
  metodo_pago    VARCHAR(15) NOT NULL DEFAULT 'efectivo'
                 CHECK (metodo_pago IN ('efectivo', 'yape', 'plin', 'tarjeta', 'credito')),
  monto_recibido NUMERIC(12,2),
  vuelto         NUMERIC(12,2),
  offline        BOOLEAN NOT NULL DEFAULT FALSE,
  estado         VARCHAR(15) NOT NULL DEFAULT 'completada' CHECK (estado IN ('completada', 'anulada')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE venta_detalle (
  id              SERIAL PRIMARY KEY,
  venta_id        INT NOT NULL REFERENCES ventas(id) ON DELETE CASCADE,
  producto_id     INT NOT NULL REFERENCES productos(id),
  presentacion_id INT REFERENCES presentaciones(id),
  descripcion     VARCHAR(200) NOT NULL,
  factor          NUMERIC(12,3) NOT NULL DEFAULT 1,
  cantidad        NUMERIC(12,3) NOT NULL CHECK (cantidad > 0),
  precio_unitario NUMERIC(10,2) NOT NULL,
  costo_unitario  NUMERIC(10,2) NOT NULL DEFAULT 0,   -- costo por unidad vendida (para utilidad)
  descuento       NUMERIC(12,2) NOT NULL DEFAULT 0,
  promocion_id    INT REFERENCES promociones(id) ON DELETE SET NULL,
  subtotal        NUMERIC(12,2) NOT NULL              -- precio * cantidad - descuento
);

-- Abonos a ventas al crédito (fiado)
CREATE TABLE pagos_credito (
  id          SERIAL PRIMARY KEY,
  venta_id    INT NOT NULL REFERENCES ventas(id),
  cliente_id  INT NOT NULL REFERENCES clientes(id),
  monto       NUMERIC(12,2) NOT NULL CHECK (monto > 0),
  metodo_pago VARCHAR(15) NOT NULL CHECK (metodo_pago IN ('efectivo', 'yape', 'plin', 'tarjeta')),
  caja_id     INT REFERENCES cajas(id),
  sucursal_id INT NOT NULL REFERENCES sucursales(id),
  usuario_id  INT NOT NULL REFERENCES usuarios(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ===================== Comprobantes electrónicos =====================
CREATE TABLE series (
  id            SERIAL PRIMARY KEY,
  tipo          VARCHAR(12) NOT NULL CHECK (tipo IN ('boleta', 'factura', 'nc_boleta', 'nc_factura')),
  serie         VARCHAR(4)  NOT NULL UNIQUE,
  ultimo_numero INT NOT NULL DEFAULT 0
);

CREATE TABLE comprobantes (
  id               SERIAL PRIMARY KEY,
  venta_id         INT NOT NULL UNIQUE REFERENCES ventas(id),
  tipo             VARCHAR(10) NOT NULL CHECK (tipo IN ('boleta', 'factura')),
  serie            VARCHAR(4) NOT NULL,
  numero           INT NOT NULL,
  cliente_tipo_doc VARCHAR(5),
  cliente_doc      VARCHAR(15),
  cliente_nombre   VARCHAR(150),
  op_gravada       NUMERIC(12,2) NOT NULL,
  igv              NUMERIC(12,2) NOT NULL,
  total            NUMERIC(12,2) NOT NULL,
  estado           VARCHAR(12) NOT NULL DEFAULT 'sin_envio'
                   CHECK (estado IN ('sin_envio', 'enviado', 'aceptado', 'rechazado', 'error')),
  enlace_pdf       VARCHAR(300),
  respuesta        JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (serie, numero)
);

-- Notas de crédito electrónicas (anulan una boleta/factura ante SUNAT)
CREATE TABLE notas_credito (
  id             SERIAL PRIMARY KEY,
  venta_id       INT NOT NULL UNIQUE REFERENCES ventas(id),
  comprobante_id INT NOT NULL REFERENCES comprobantes(id),
  serie          VARCHAR(4) NOT NULL,
  numero         INT NOT NULL,
  motivo         VARCHAR(200) NOT NULL,
  op_gravada     NUMERIC(12,2) NOT NULL,
  igv            NUMERIC(12,2) NOT NULL,
  total          NUMERIC(12,2) NOT NULL,
  estado         VARCHAR(12) NOT NULL DEFAULT 'sin_envio'
                 CHECK (estado IN ('sin_envio', 'enviado', 'aceptado', 'rechazado', 'error')),
  enlace_pdf     VARCHAR(300),
  respuesta      JSONB,
  usuario_id     INT REFERENCES usuarios(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (serie, numero)
);

-- ===================== Cotizaciones / proformas =====================
CREATE TABLE cotizaciones (
  id           SERIAL PRIMARY KEY,
  sucursal_id  INT NOT NULL REFERENCES sucursales(id),
  cliente_id   INT REFERENCES clientes(id) ON DELETE SET NULL,
  usuario_id   INT NOT NULL REFERENCES usuarios(id),
  descuento    NUMERIC(12,2) NOT NULL DEFAULT 0,
  total        NUMERIC(12,2) NOT NULL DEFAULT 0,
  validez_dias INT NOT NULL DEFAULT 7,
  observacion  VARCHAR(300),
  estado       VARCHAR(12) NOT NULL DEFAULT 'vigente' CHECK (estado IN ('vigente', 'convertida', 'anulada')),
  venta_id     INT REFERENCES ventas(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE ventas ADD CONSTRAINT fk_ventas_cotizacion FOREIGN KEY (cotizacion_id) REFERENCES cotizaciones(id);

CREATE TABLE cotizacion_detalle (
  id              SERIAL PRIMARY KEY,
  cotizacion_id   INT NOT NULL REFERENCES cotizaciones(id) ON DELETE CASCADE,
  producto_id     INT NOT NULL REFERENCES productos(id),
  presentacion_id INT REFERENCES presentaciones(id),
  descripcion     VARCHAR(200) NOT NULL,
  cantidad        NUMERIC(12,3) NOT NULL CHECK (cantidad > 0),
  precio_unitario NUMERIC(10,2) NOT NULL,
  descuento       NUMERIC(12,2) NOT NULL DEFAULT 0,
  subtotal        NUMERIC(12,2) NOT NULL
);

-- ===================== Compras =====================
CREATE TABLE compras (
  id            SERIAL PRIMARY KEY,
  sucursal_id   INT NOT NULL REFERENCES sucursales(id),
  proveedor_id  INT NOT NULL REFERENCES proveedores(id),
  usuario_id    INT NOT NULL REFERENCES usuarios(id),
  documento_ref VARCHAR(40),
  estado        VARCHAR(10) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'recibida', 'anulada')),
  total         NUMERIC(12,2) NOT NULL DEFAULT 0,
  observacion   VARCHAR(250),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  recibida_at   TIMESTAMPTZ
);

CREATE TABLE compra_detalle (
  id             SERIAL PRIMARY KEY,
  compra_id      INT NOT NULL REFERENCES compras(id) ON DELETE CASCADE,
  producto_id    INT NOT NULL REFERENCES productos(id),
  cantidad       NUMERIC(12,3) NOT NULL CHECK (cantidad > 0),
  costo_unitario NUMERIC(10,2) NOT NULL CHECK (costo_unitario >= 0),
  subtotal       NUMERIC(12,2) NOT NULL,
  lote           VARCHAR(40),
  vencimiento    DATE
);

-- ===================== Lotes y vencimientos =====================
CREATE TABLE lotes (
  id               SERIAL PRIMARY KEY,
  producto_id      INT NOT NULL REFERENCES productos(id),
  sucursal_id      INT NOT NULL REFERENCES sucursales(id),
  codigo           VARCHAR(40),
  vencimiento      DATE NOT NULL,
  cantidad_inicial NUMERIC(12,3) NOT NULL,
  cantidad_actual  NUMERIC(12,3) NOT NULL CHECK (cantidad_actual >= 0),
  compra_id        INT REFERENCES compras(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_lotes_fefo ON lotes(producto_id, sucursal_id, vencimiento) WHERE cantidad_actual > 0;

-- ===================== Kardex =====================
CREATE TABLE movimientos_inventario (
  id          SERIAL PRIMARY KEY,
  producto_id INT NOT NULL REFERENCES productos(id),
  sucursal_id INT NOT NULL REFERENCES sucursales(id),
  tipo        VARCHAR(10) NOT NULL CHECK (tipo IN ('entrada', 'salida')),
  cantidad    NUMERIC(12,3) NOT NULL CHECK (cantidad > 0),
  motivo      VARCHAR(200),
  venta_id    INT REFERENCES ventas(id) ON DELETE SET NULL,
  compra_id   INT REFERENCES compras(id) ON DELETE SET NULL,
  usuario_id  INT REFERENCES usuarios(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ===================== Auditoría =====================
CREATE TABLE auditoria (
  id             BIGSERIAL PRIMARY KEY,
  usuario_id     INT REFERENCES usuarios(id) ON DELETE SET NULL,
  usuario_nombre VARCHAR(100),
  accion         VARCHAR(40) NOT NULL,
  entidad        VARCHAR(40),
  entidad_id     VARCHAR(40),
  detalle        JSONB,
  ip             VARCHAR(60),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_auditoria_fecha ON auditoria(created_at DESC);

CREATE INDEX idx_ventas_fecha     ON ventas(sucursal_id, created_at);
CREATE INDEX idx_ventas_cliente   ON ventas(cliente_id);
CREATE INDEX idx_ventas_saldo     ON ventas(cliente_id) WHERE saldo > 0;
CREATE INDEX idx_detalle_venta    ON venta_detalle(venta_id);
CREATE INDEX idx_movimientos_prod ON movimientos_inventario(producto_id, sucursal_id);

-- ===================== Datos iniciales =====================
INSERT INTO sucursales (nombre, direccion) VALUES
  ('Principal', 'Av. Principal 123'),
  ('Sucursal 2', 'Jr. Comercio 456');

INSERT INTO configuracion (id, nombre_negocio, razon_social, ruc, direccion, telefono)
VALUES (1, 'Bodega Don Lucho', 'Inversiones Don Lucho E.I.R.L.', '20123456789', 'Av. Principal 123', '987654321');

INSERT INTO series (tipo, serie) VALUES ('boleta', 'B001'), ('factura', 'F001'), ('nc_boleta', 'BC01'), ('nc_factura', 'FC01');

INSERT INTO categorias (nombre) VALUES ('Abarrotes'), ('Bebidas'), ('Limpieza'), ('Snacks'), ('Granel');

INSERT INTO productos (codigo, codigo_barras, nombre, categoria_id, unidad, precio, costo, stock_minimo) VALUES
  ('ABR-001', '7751271001018', 'Arroz Costeño 5 kg',       1, 'UND', 24.50, 20.00, 10),
  ('ABR-002', '7751271002015', 'Aceite Primor 1 L',        1, 'UND', 11.90,  9.50,  8),
  ('ABR-003', '7751271003012', 'Azúcar rubia 1 kg',        1, 'UND',  4.80,  3.90, 15),
  ('BEB-001', '7750182002363', 'Inca Kola 1.5 L',          2, 'UND',  7.50,  5.80, 12),
  ('BEB-002', '7750182002370', 'Agua San Luis 625 ml',     2, 'UND',  1.80,  1.10, 24),
  ('LIM-001', '7751271004019', 'Detergente Bolívar 900 g', 3, 'UND', 13.20, 10.50,  8),
  ('SNK-001', '7750885012345', 'Papas Lays 180 g',         4, 'UND',  6.90,  5.00, 10),
  ('GRA-001', NULL,            'Arroz a granel (kg)',      5, 'KG',   4.20,  3.40, 20);

-- Presentaciones de ejemplo
INSERT INTO presentaciones (producto_id, nombre, factor, precio, codigo_barras) VALUES
  ((SELECT id FROM productos WHERE codigo = 'BEB-002'), 'Paquete x15', 15, 24.00, '17750182002377'),
  ((SELECT id FROM productos WHERE codigo = 'BEB-001'), 'Six-pack x6', 6, 42.00, '17750182002360');

INSERT INTO inventario (producto_id, sucursal_id, stock)
SELECT p.id, 1, s FROM productos p
JOIN (VALUES ('ABR-001', 40), ('ABR-002', 25), ('ABR-003', 60), ('BEB-001', 48),
             ('BEB-002', 90), ('LIM-001', 6), ('SNK-001', 30), ('GRA-001', 50)) v(cod, s) ON v.cod = p.codigo;
INSERT INTO inventario (producto_id, sucursal_id, stock) SELECT id, 2, 10 FROM productos;

-- Lotes de ejemplo (uno próximo a vencer)
INSERT INTO lotes (producto_id, sucursal_id, codigo, vencimiento, cantidad_inicial, cantidad_actual)
SELECT id, 1, 'L-2401', CURRENT_DATE + 12, 30, 30 FROM productos WHERE codigo = 'SNK-001';
INSERT INTO lotes (producto_id, sucursal_id, codigo, vencimiento, cantidad_inicial, cantidad_actual)
SELECT id, 1, 'L-2398', CURRENT_DATE + 150, 48, 48 FROM productos WHERE codigo = 'BEB-001';

-- Promoción de ejemplo: lleva 3 paga 2 en Papas Lays; 10% en Limpieza
INSERT INTO promociones (nombre, tipo, producto_id, lleva, paga) VALUES
  ('3x2 en Papas Lays', 'nxm', (SELECT id FROM productos WHERE codigo = 'SNK-001'), 3, 2);
INSERT INTO promociones (nombre, tipo, categoria_id, valor) VALUES
  ('10% en Limpieza', 'porcentaje', (SELECT id FROM categorias WHERE nombre = 'Limpieza'), 10);

INSERT INTO clientes (tipo_documento, documento, nombre) VALUES (NULL, NULL, 'Cliente varios');
INSERT INTO clientes (tipo_documento, documento, nombre, telefono, limite_credito) VALUES
  ('DNI', '45678912', 'Rosa Quispe (vecina)', '987111222', 200);

INSERT INTO proveedores (ruc, razon_social, contacto, telefono) VALUES
  ('20100055237', 'Distribuidora Alicorp (ejemplo)', 'Carlos Ramos', '999111222'),
  ('20100113610', 'Bebidas del Norte S.A.C. (ejemplo)', 'María Torres', '999333444');
