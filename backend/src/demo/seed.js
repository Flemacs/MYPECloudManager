#!/usr/bin/env node
/* =====================================================================
   MYPE Cloud Manager · Datos de demostración
   ---------------------------------------------------------------------
   Llena el sistema con una bodega realista: catálogo, clientes,
   proveedores, vendedores y varios meses de operación (compras, ventas,
   fiados, cotizaciones, cierres de caja y anulaciones).

   Usa la propia API del sistema, así que el stock, el kardex, los lotes,
   los comprobantes y la caja quedan coherentes. Luego reparte cada día
   en su fecha y hora para que los gráficos tengan historia.

   Uso (con Docker):
     docker compose exec backend node src/demo/seed.js            # 90 días
     docker compose exec backend node src/demo/seed.js --dias=60
   ===================================================================== */
const { pool, query } = require('../db');

const ARG = (k, def) => {
  const a = process.argv.find((x) => x.startsWith(`--${k}=`));
  return a ? a.split('=').slice(1).join('=') : def;
};
const DIAS = Math.min(Math.max(Number(ARG('dias', 90)) || 90, 7), 180);
const FORCE = process.argv.includes('--force');
const API = process.env.SEED_API || `http://127.0.0.1:${process.env.PORT || 4000}/api`;
const ADMIN = { email: ARG('email', process.env.ADMIN_EMAIL || 'admin@mype.pe'), password: ARG('password', process.env.ADMIN_PASSWORD || 'Admin123!') };
const CLAVE_VENDEDOR = 'Vendedor123!';
const NUBEFACT_ACTIVO = Boolean(process.env.NUBEFACT_URL && process.env.NUBEFACT_TOKEN);
const TZ = '-05:00'; // Perú no tiene horario de verano

// ---------- Aleatorio reproducible ----------
let semilla = 20261123;
const rnd = () => { semilla |= 0; semilla = (semilla + 0x6D2B79F5) | 0; let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const entre = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const prob = (p) => rnd() < p;
const elegir = (arr) => arr[Math.floor(rnd() * arr.length)];
const ponderado = (arr, peso) => { const t = arr.reduce((s, x) => s + peso(x), 0); let r = rnd() * t; for (const x of arr) { r -= peso(x); if (r <= 0) return x; } return arr[arr.length - 1]; };
const r2 = (n) => Math.round(n * 100) / 100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const v = Math.floor(rnd() * 16); return (c === 'x' ? v : (v & 3) | 8).toString(16); });

// Código de barras EAN-13 de uso interno (prefijo 200: no choca con productos reales)
let correlativoEan = 1000;
const ean = () => { const base = `200${String(++correlativoEan).padStart(9, '0')}`; const s = [...base].reduce((acc, d, i) => acc + Number(d) * (i % 2 ? 3 : 1), 0); return base + ((10 - (s % 10)) % 10); };

// ---------- Fechas (hora de Lima) ----------
const hoyLima = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
const sumarDias = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diaSemana = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0 = domingo
const ts = (iso, hh, mm = 0) => new Date(`${iso}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00${TZ}`);

// ---------- Cliente HTTP de la API ----------
async function api(token, method, path, body, sucursal = 1) {
  const r = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), 'X-Sucursal-Id': String(sucursal) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const txt = await r.text();
  let data; try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
  if (!r.ok) { const e = new Error(data?.error || `${method} ${path} → HTTP ${r.status}`); e.status = r.status; throw e; }
  return data;
}
const login = async (email, password) => (await api(null, 'POST', '/auth/login', { email, password })).token;

// =====================================================================
//  Catálogo de la bodega
//  [codigo, nombre, categoría, unidad, precio, costo, stock mínimo, popularidad, días de vida (perecibles)]
// =====================================================================
const CATEGORIAS_NUEVAS = ['Lácteos', 'Conservas', 'Cuidado personal', 'Panadería'];
const PRODUCTOS = [
  ['ABR-004', 'Fideo spaghetti Don Vittorio 500 g', 'Abarrotes', 'UND', 3.60, 2.80, 15, 6],
  ['ABR-005', 'Harina Blanca Flor 1 kg', 'Abarrotes', 'UND', 5.90, 4.70, 6, 2],
  ['ABR-006', 'Sal de mesa Emsal 1 kg', 'Abarrotes', 'UND', 1.50, 1.00, 8, 2],
  ['ABR-007', 'Avena Quaker 900 g', 'Abarrotes', 'UND', 9.90, 7.80, 5, 2],
  ['ABR-008', 'Café Altomayo instantáneo 50 g', 'Abarrotes', 'UND', 8.50, 6.60, 6, 2],
  ['ABR-009', 'Mayonesa Alacena 190 g', 'Abarrotes', 'UND', 6.20, 4.90, 6, 3],
  ['ABR-010', 'Huevos rosados (unidad)', 'Abarrotes', 'UND', 0.60, 0.45, 60, 9, 21],
  ['CON-001', 'Atún Florida trozos 170 g', 'Conservas', 'UND', 6.50, 5.10, 10, 4],
  ['CON-002', 'Sardina Campomar en salsa de tomate 425 g', 'Conservas', 'UND', 7.20, 5.60, 5, 1],
  ['CON-003', 'Durazno en almíbar Aconcagua 820 g', 'Conservas', 'UND', 9.80, 7.60, 4, 1],
  ['LAC-001', 'Leche evaporada Gloria 400 g', 'Lácteos', 'UND', 4.20, 3.40, 24, 9],
  ['LAC-002', 'Yogurt Gloria fresa 1 L', 'Lácteos', 'UND', 7.90, 6.10, 8, 3, 30],
  ['LAC-003', 'Mantequilla Laive 200 g', 'Lácteos', 'UND', 9.50, 7.60, 5, 1, 60],
  ['LAC-004', 'Queso fresco (kg)', 'Lácteos', 'KG', 22.00, 17.50, 3, 1, 12],
  ['BEB-003', 'Coca-Cola 500 ml', 'Bebidas', 'UND', 3.00, 2.10, 24, 8],
  ['BEB-004', 'Cerveza Pilsen Callao 630 ml', 'Bebidas', 'UND', 7.00, 5.40, 24, 5],
  ['BEB-005', 'Gatorade mandarina 500 ml', 'Bebidas', 'UND', 3.50, 2.50, 12, 3],
  ['BEB-006', 'Agua Cielo 2.5 L', 'Bebidas', 'UND', 3.20, 2.20, 10, 3],
  ['BEB-007', 'Néctar Frugos durazno 1 L', 'Bebidas', 'UND', 4.90, 3.70, 8, 2],
  ['SNK-002', 'Galleta Soda Field (6 unid.)', 'Snacks', 'UND', 3.80, 2.80, 10, 4],
  ['SNK-003', 'Chocolate Sublime 30 g', 'Snacks', 'UND', 2.00, 1.40, 20, 6],
  ['SNK-004', 'Galleta Casino menta', 'Snacks', 'UND', 1.20, 0.85, 20, 5],
  ['SNK-005', 'Cuates picantes 45 g', 'Snacks', 'UND', 1.00, 0.70, 20, 4],
  ['LIM-002', 'Lejía Clorox 1 L', 'Limpieza', 'UND', 4.50, 3.40, 8, 3],
  ['LIM-003', 'Papel higiénico Elite x4', 'Limpieza', 'UND', 7.90, 6.10, 10, 4],
  ['LIM-004', 'Lavavajilla Ayudín limón 360 g', 'Limpieza', 'UND', 5.50, 4.20, 6, 2],
  ['LIM-005', 'Jabón de lavar Bolívar barra', 'Limpieza', 'UND', 3.20, 2.40, 10, 2],
  ['CPE-001', 'Shampoo Head & Shoulders 375 ml', 'Cuidado personal', 'UND', 21.90, 17.50, 4, 1],
  ['CPE-002', 'Pasta dental Colgate 90 g', 'Cuidado personal', 'UND', 5.50, 4.10, 8, 2],
  ['CPE-003', 'Jabón Protex avena 110 g', 'Cuidado personal', 'UND', 3.90, 2.90, 10, 2],
  ['CPE-004', 'Desodorante Rexona aerosol 150 ml', 'Cuidado personal', 'UND', 13.50, 10.40, 4, 1],
  ['PAN-001', 'Pan de molde Bimbo grande', 'Panadería', 'UND', 9.50, 7.40, 5, 2, 10],
  ['PAN-002', 'Keke de vainilla Bimbo', 'Panadería', 'UND', 6.90, 5.20, 4, 1, 20],
  ['GRA-002', 'Azúcar blanca a granel (kg)', 'Granel', 'KG', 4.30, 3.50, 20, 3],
  ['GRA-003', 'Lenteja a granel (kg)', 'Granel', 'KG', 7.50, 5.80, 8, 1],
  ['GRA-004', 'Aceite vegetal a granel (L)', 'Granel', 'LT', 8.90, 7.10, 10, 2],
];
// Popularidad de los productos que ya vienen en el sistema
const POPULARIDAD_BASE = { 'ABR-001': 3, 'ABR-002': 5, 'ABR-003': 6, 'BEB-001': 6, 'BEB-002': 7, 'LIM-001': 2, 'SNK-001': 4, 'GRA-001': 5 };
const VIDA_BASE = { 'SNK-001': 120, 'BEB-001': 180 };

const PRESENTACIONES = [
  ['LAC-001', 'Pack x6', 6, 24.00],
  ['BEB-004', 'Caja x12', 12, 78.00],
  ['BEB-003', 'Pack x6', 6, 16.50],
  ['ABR-010', 'Jaba x30', 30, 16.50],
  ['SNK-004', 'Display x6', 6, 6.50],
];

const PROVEEDORES = [
  ['20601234561', 'Distribuidora Lácteos del Sur S.A.C. (demo)', 'Julio Paredes', '987222333', ['Lácteos', 'Panadería']],
  ['20601234572', 'Comercial Limpieza Total E.I.R.L. (demo)', 'Ana Salazar', '987444555', ['Limpieza', 'Cuidado personal']],
  ['20601234583', 'Mayorista Granos Perú S.A.C. (demo)', 'Pedro Vílchez', '987666777', ['Granel']],
];
// Proveedores que ya vienen en el sistema (se buscan por nombre)
const PROVEEDOR_BASE = [['Alicorp', ['Abarrotes', 'Conservas', 'Snacks']], ['Bebidas del Norte', ['Bebidas']]];

// [documento, nombre, teléfono, límite de crédito (null = sin fiado), dirección]
const CLIENTES = [
  ['41234567', 'Juana Mamani Condori', '987100201', 150, 'Mz. B Lt. 4, AA.HH. Las Flores'],
  ['42345678', 'Pedro Huamán Ríos', '987100202', 100, 'Jr. Los Pinos 230'],
  ['43456789', 'María Elena Torres', '987100203', 250, 'Av. Primavera 815'],
  ['44567890', 'Luis Alberto Chávez', '987100204', null, null],
  ['45678901', 'Carmen Rosa Flores', '987100205', 120, 'Calle Lima 112'],
  ['46789012', 'José Antonio Quispe', '987100206', null, null],
  ['47890123', 'Ana Lucía Vargas', '987100207', null, null],
  ['48901234', 'Jorge Luis Ramírez', '987100208', 80, 'Psje. San Juan 45'],
  ['49012345', 'Rosa Elvira Cárdenas', '987100209', 200, 'Mz. D Lt. 12, Urb. El Sol'],
  ['40123456', 'Miguel Ángel Paredes', '987100210', null, null],
  ['41357924', 'Sofía Gutiérrez León', '987100211', null, null],
  ['42468135', 'Ricardo Salas Medina', '987100212', 0, 'Av. Los Incas 1020'],
  ['43579246', 'Lucía Fernández Soto', '987100213', null, null],
  ['44680357', 'Diego Castillo Vera', '987100214', null, null],
  ['45791468', 'Patricia Ñique Llontop', '987100215', 120, 'Calle Real 340'],
  ['46802579', 'Fernando Rojas Aguilar', '987100216', null, null],
  ['20605551231', 'Restaurante El Buen Sabor E.I.R.L. (demo)', '014401122', 1500, 'Av. Grau 455'],
  ['20605551242', 'Pollería El Leñador S.A.C. (demo)', '014402233', 2000, 'Jr. Bolognesi 128'],
  ['20605551253', 'Minimarket La Esquina S.A.C. (demo)', '014403344', null, 'Av. Las Palmeras 77'],
  ['10456789012', 'Hostal Sol Andino - Rosa Pérez (demo)', '987100220', null, 'Calle Arequipa 610'],
  ['20605551264', 'Cevichería Mar Azul E.I.R.L. (demo)', '014404455', 1000, 'Malecón 22'],
];

const VENDEDORES = [
  { nombre: 'Carla Mendoza', email: 'carla@mype.pe', sucursal: 1, ventasBase: 24 },
  { nombre: 'Jorge Huamán', email: 'jorge@mype.pe', sucursal: 2, ventasBase: 13 },
];

// Productos que se dejan sin reponer al final para que aparezcan alertas de stock bajo
const SIN_REPONER_AL_FINAL = new Set(['CPE-001', 'LAC-003', 'ABR-008', 'LIM-004']);

// =====================================================================
async function main() {
  console.log(`\n▶ Datos de demostración · ${DIAS} días · API ${API}`);
  const ya = await query(`SELECT 1 FROM productos WHERE codigo = 'LAC-001'`);
  if (ya.rows[0] && !FORCE) {
    console.log('  Los datos de demostración ya están cargados. Para empezar de cero: docker compose down -v && docker compose up -d --build');
    return;
  }
  const nVentas = (await query('SELECT COUNT(*)::int AS n FROM ventas')).rows[0].n;
  if (nVentas > 30 && !FORCE) {
    console.log(`  La base ya tiene ${nVentas} ventas reales. No se cargan datos de demostración (usa --force si de verdad quieres mezclarlos).`);
    return;
  }
  if (NUBEFACT_ACTIVO) console.log('  Nubefact está configurado: las ventas de prueba se emitirán solo como TICKET (no se envía nada a SUNAT).');

  const admin = await login(ADMIN.email, ADMIN.password);
  const hoy = hoyLima();
  const inicio = sumarDias(hoy, -DIAS);
  const ahora = new Date();
  const preparacion = ts(sumarDias(inicio, -3), 10);

  // ---------- 1. Catálogo ----------
  console.log('  1/5 Catálogo, proveedores, clientes y usuarios…');
  const catsExist = await api(admin, 'GET', '/productos/categorias');
  for (const nombre of CATEGORIAS_NUEVAS) {
    if (!catsExist.find((c) => c.nombre === nombre)) await api(admin, 'POST', '/productos/categorias', { nombre });
  }
  const cats = Object.fromEntries((await api(admin, 'GET', '/productos/categorias')).map((c) => [c.nombre, c.id]));
  const existentes = new Set((await query('SELECT codigo FROM productos')).rows.map((r) => r.codigo));
  for (const [codigo, nombre, cat, unidad, precio, costo, minimo] of PRODUCTOS) {
    if (existentes.has(codigo)) continue;
    await api(admin, 'POST', '/productos', { codigo, codigo_barras: unidad === 'UND' ? ean() : null, nombre, categoria_id: cats[cat], unidad, precio, costo, stock_minimo: minimo });
  }
  const prodRows = (await query(`SELECT p.id, p.codigo, p.nombre, p.unidad, p.precio, p.costo, p.stock_minimo, c.nombre AS categoria
                                 FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id WHERE p.activo`)).rows;
  const meta = Object.fromEntries(PRODUCTOS.map((p) => [p[0], { pop: p[7], vida: p[8] || null }]));
  const productos = prodRows.map((p) => ({ ...p, pop: meta[p.codigo]?.pop ?? POPULARIDAD_BASE[p.codigo] ?? 1, vida: meta[p.codigo]?.vida ?? VIDA_BASE[p.codigo] ?? null }));
  const porCodigo = Object.fromEntries(productos.map((p) => [p.codigo, p]));

  for (const [codigo, nombre, factor, precio] of PRESENTACIONES) {
    const p = porCodigo[codigo];
    if (!p) continue;
    const ex = await api(admin, 'GET', `/productos/${p.id}/presentaciones`);
    if (!ex.find((x) => x.nombre === nombre)) await api(admin, 'POST', `/productos/${p.id}/presentaciones`, { nombre, factor, precio, codigo_barras: ean() });
  }
  const presRows = (await query('SELECT id, producto_id, factor, precio FROM presentaciones WHERE activo')).rows;
  const presPorProducto = {};
  for (const pr of presRows) (presPorProducto[pr.producto_id] ||= []).push(pr);

  // Proveedores
  for (const [ruc, razon_social, contacto, telefono] of PROVEEDORES) {
    if (!(await query('SELECT 1 FROM proveedores WHERE ruc = $1', [ruc])).rows[0]) {
      await api(admin, 'POST', '/proveedores', { ruc, razon_social, contacto, telefono, email: `${contacto.split(' ')[0].toLowerCase()}@proveedor-demo.pe` });
    }
  }
  const provRows = (await query('SELECT id, ruc, razon_social FROM proveedores WHERE activo')).rows;
  const proveedorDe = {};
  for (const [ruc, , , , catsProv] of PROVEEDORES) { const pv = provRows.find((x) => x.ruc === ruc); if (pv) for (const c of catsProv) proveedorDe[c] = pv.id; }
  for (const [texto, catsProv] of PROVEEDOR_BASE) { const pv = provRows.find((x) => x.razon_social.includes(texto)); if (pv) for (const c of catsProv) proveedorDe[c] ??= pv.id; }
  const proveedorPorDefecto = provRows[0].id;

  // Clientes
  for (const [documento, nombre, telefono, limite, direccion] of CLIENTES) {
    if ((await query('SELECT 1 FROM clientes WHERE documento = $1', [documento])).rows[0]) continue;
    await api(admin, 'POST', '/clientes', { documento, nombre, telefono, direccion, limite_credito: limite });
  }
  const clientes = (await query(`SELECT id, documento, nombre, limite_credito FROM clientes WHERE documento IS NOT NULL`)).rows;
  const conCredito = clientes.filter((c) => c.limite_credito != null);
  const conRuc = clientes.filter((c) => c.documento.length === 11);

  // Vendedores
  const tokens = {};
  for (const v of VENDEDORES) {
    if (!(await query('SELECT 1 FROM usuarios WHERE email = $1', [v.email])).rows[0]) {
      await api(admin, 'POST', '/usuarios', { nombre: v.nombre, email: v.email, password: CLAVE_VENDEDOR, rol: 'vendedor', sucursal_id: v.sucursal });
    }
    tokens[v.email] = await login(v.email, CLAVE_VENDEDOR);
    // Si quedó una caja abierta de una ejecución anterior, se cierra
    const abierta = await api(tokens[v.email], 'GET', '/cajas/actual', null, v.sucursal);
    if (abierta) await api(tokens[v.email], 'POST', `/cajas/${abierta.id}/cerrar`, { monto_contado: abierta.esperado_efectivo }, v.sucursal);
  }

  // Promociones extra
  const promos = (await api(admin, 'GET', '/promociones')).map((p) => p.nombre);
  if (!promos.includes('Lleva 6 paga 5 en Leche Gloria')) {
    await api(admin, 'POST', '/promociones', { nombre: 'Lleva 6 paga 5 en Leche Gloria', tipo: 'nxm', producto_id: porCodigo['LAC-001'].id, lleva: 6, paga: 5 });
  }
  if (!promos.includes('15% en Cuidado personal')) {
    await api(admin, 'POST', '/promociones', { nombre: '15% en Cuidado personal', tipo: 'porcentaje', categoria_id: cats['Cuidado personal'], valor: 15, desde: sumarDias(hoy, -5), hasta: sumarDias(hoy, 25) });
  }

  // Fechas de alta del catálogo, antes del primer día de operación
  await query(`UPDATE productos SET created_at = $1::timestamptz WHERE created_at > $1::timestamptz`, [preparacion]);
  await query(`UPDATE clientes SET created_at = $1::timestamptz + (random() * interval '20 days') WHERE created_at > $1::timestamptz`, [preparacion]);
  await query(`UPDATE proveedores SET created_at = $1::timestamptz WHERE created_at > $1::timestamptz`, [preparacion]);
  await query(`UPDATE promociones SET created_at = $1::timestamptz WHERE created_at > $1::timestamptz`, [preparacion]);
  await query(`UPDATE usuarios SET created_at = $1::timestamptz WHERE created_at > $1::timestamptz`, [preparacion]);
  await query(`UPDATE auditoria SET created_at = $1::timestamptz WHERE created_at > $1::timestamptz`, [preparacion]);

  // ---------- Demanda diaria estimada (para decidir cuánto comprar) ----------
  const popTotal = productos.reduce((s, p) => s + p.pop, 0);
  const demandaDia = (p, suc) => {
    const ventas = VENDEDORES.find((v) => v.sucursal === suc).ventasBase;
    return (ventas * 2.4 * 1.8 * p.pop) / popTotal * (p.unidad === 'UND' && p.precio < 1 ? 6 : 1);
  };

  // ---------- Compras (reposición) ----------
  async function reponer(dia, suc, { inicial = false, final = false, factor = 1 } = {}) {
    const stock = Object.fromEntries((await query('SELECT producto_id, stock FROM inventario WHERE sucursal_id = $1', [suc])).rows.map((r) => [r.producto_id, r.stock]));
    const pedidos = {};
    for (const p of productos) {
      if (final && suc === 1 && SIN_REPONER_AL_FINAL.has(p.codigo)) continue;
      const d = demandaDia(p, suc) * factor;
      const actual = stock[p.id] ?? 0;
      const puntoPedido = d * (p.vida ? 3 : 5) + p.stock_minimo;
      if (!inicial && actual > puntoPedido) continue;
      let cant = Math.max(d * (p.vida ? Math.min(7, p.vida / 2) : 14), p.stock_minimo * 2) + (inicial ? p.stock_minimo : 0);
      cant = p.unidad === 'UND' ? Math.ceil(cant / 6) * 6 : Math.ceil(cant);
      if (cant <= 0) continue;
      const prov = proveedorDe[p.categoria] || proveedorPorDefecto;
      const costo = r2(p.costo * (0.97 + rnd() * 0.06));
      (pedidos[prov] ||= []).push({
        producto_id: p.id, cantidad: cant, costo_unitario: costo,
        ...(p.vida ? { lote: `L-${dia.slice(2).replace(/-/g, '')}-${p.codigo.slice(-3)}`, vencimiento: sumarDias(dia, p.vida) } : {}),
      });
    }
    const ids = [];
    for (const [prov, items] of Object.entries(pedidos)) {
      const c = await api(admin, 'POST', '/compras', { proveedor_id: Number(prov), documento_ref: `F001-${entre(1000, 99999)}`, items, recibir: true, observacion: inicial ? 'Stock inicial de la temporada' : null }, suc);
      ids.push(c.id);
    }
    return ids;
  }

  // ---------- Reparto de fechas ----------
  const maxIds = async () => {
    const t = ['ventas', 'compras', 'cajas', 'pagos_credito', 'cotizaciones', 'notas_credito', 'movimientos_inventario', 'lotes', 'auditoria'];
    const r = {};
    for (const x of t) r[x] = (await query(`SELECT COALESCE(MAX(id), 0)::bigint AS m FROM ${x}`)).rows[0].m;
    return r;
  };

  async function fecharDia(antes, dia, apertura, cierre) {
    await sleep(60); // la auditoría se escribe en segundo plano
    const ab = apertura, ci = cierre;
    const span = `${Math.max(1, Math.round((ci - ab) / 60000) - 20)} minutes`;
    const ini = new Date(ab.getTime() + 10 * 60000);
    // Compras: temprano, antes de abrir
    await query(`UPDATE compras SET created_at = $2::timestamptz - interval '40 minutes', recibida_at = $2::timestamptz - interval '30 minutes' WHERE id > $1`, [antes.compras, ab]);
    await query(`UPDATE lotes SET created_at = $2::timestamptz - interval '30 minutes' WHERE id > $1`, [antes.lotes, ab]);
    // Cajas
    await query(`UPDATE cajas SET abierta_at = $2::timestamptz, cerrada_at = CASE WHEN cerrada_at IS NULL THEN NULL ELSE $3::timestamptz END WHERE id > $1`, [antes.cajas, ab, ci]);
    // Ventas repartidas a lo largo del día (con dos picos: mediodía y tarde)
    await query(
      `WITH v AS (SELECT id, row_number() OVER (PARTITION BY sucursal_id ORDER BY id) AS rn, COUNT(*) OVER (PARTITION BY sucursal_id) AS n FROM ventas WHERE id > $1)
       UPDATE ventas SET created_at = $2::timestamptz
         + (( (v.rn - 0.5) / v.n + 0.06 * sin(2 * pi() * (v.rn - 0.5) / v.n) ) * $3::interval)
         + (random() * interval '4 minutes')
       FROM v WHERE ventas.id = v.id`,
      [antes.ventas, ini, span]
    );
    await query(`UPDATE comprobantes c SET created_at = v.created_at FROM ventas v WHERE v.id = c.venta_id AND v.id > $1`, [antes.ventas]);
    await query(`UPDATE movimientos_inventario m SET created_at = v.created_at FROM ventas v WHERE v.id = m.venta_id AND m.id > $1`, [antes.movimientos_inventario]);
    await query(`UPDATE movimientos_inventario m SET created_at = c.recibida_at FROM compras c WHERE c.id = m.compra_id AND m.id > $1`, [antes.movimientos_inventario]);
    await query(`UPDATE movimientos_inventario SET created_at = $2::timestamptz WHERE id > $1 AND venta_id IS NULL AND compra_id IS NULL`, [antes.movimientos_inventario, ci]);
    // Notas de crédito, cotizaciones y abonos
    await query(`UPDATE notas_credito SET created_at = $2::timestamptz - interval '45 minutes' WHERE id > $1`, [antes.notas_credito, ci]);
    await query(`UPDATE movimientos_inventario m SET created_at = $2::timestamptz - interval '45 minutes' FROM notas_credito n WHERE n.venta_id = m.venta_id AND m.tipo = 'entrada' AND m.id > $1`, [antes.movimientos_inventario, ci]);
    await query(`UPDATE cotizaciones SET created_at = $2::timestamptz + (random() * $3::interval) WHERE id > $1`, [antes.cotizaciones, ini, span]);
    await query(`UPDATE ventas v SET created_at = GREATEST(v.created_at, q.created_at + interval '20 minutes') FROM cotizaciones q WHERE q.venta_id = v.id AND v.id > $1`, [antes.ventas]);
    await query(`UPDATE comprobantes c SET created_at = v.created_at FROM ventas v WHERE v.id = c.venta_id AND v.id > $1`, [antes.ventas]);
    await query(`UPDATE movimientos_inventario m SET created_at = v.created_at FROM ventas v WHERE v.id = m.venta_id AND m.tipo = 'salida' AND m.id > $1`, [antes.movimientos_inventario]);
    await query(`UPDATE pagos_credito SET created_at = $2::timestamptz + (random() * $3::interval) WHERE id > $1`, [antes.pagos_credito, ini, span]);
    // Auditoría: cada acción en su momento
    await query(
      `UPDATE auditoria a SET created_at = CASE
          WHEN a.accion = 'abrir_caja' THEN $2::timestamptz
          WHEN a.accion = 'cerrar_caja' THEN $3::timestamptz
          WHEN a.accion LIKE '%compra%' THEN $2::timestamptz - interval '30 minutes'
          WHEN a.accion = 'anular_venta' THEN $3::timestamptz - interval '45 minutes'
          ELSE $4::timestamptz + (random() * $5::interval) END
       WHERE a.id > $1`,
      [antes.auditoria, ab, ci, ini, span]
    );
    // Nada puede quedar en el futuro (día de hoy)
    const lim = new Date(Math.min(Date.now() - 60000, ci.getTime()));
    await query(`UPDATE ventas SET created_at = $2::timestamptz WHERE id > $1 AND created_at > $2::timestamptz`, [antes.ventas, lim]);
    await query(`UPDATE comprobantes c SET created_at = v.created_at FROM ventas v WHERE v.id = c.venta_id AND v.id > $1 AND c.created_at > v.created_at`, [antes.ventas]);
  }

  // ---------- 2. Stock inicial ----------
  console.log('  2/5 Stock inicial (compras a proveedores)…');
  {
    const antes = await maxIds();
    const dia0 = sumarDias(inicio, -1);
    for (const v of VENDEDORES) await reponer(dia0, v.sucursal, { inicial: true });
    await fecharDia(antes, dia0, ts(dia0, 9), ts(dia0, 11));
  }

  // ---------- 3. Operación diaria ----------
  console.log('  3/5 Operación diaria (ventas, fiados, cotizaciones, cierres de caja)…');
  const metodos = [['efectivo', 50], ['yape', 26], ['plin', 8], ['tarjeta', 9], ['credito', 7]];
  let totalVentas = 0;
  let anulaciones = 0;

  const armarItems = (suc, grande = false) => {
    const n = grande ? entre(4, 8) : ponderado([1, 2, 3, 4, 5], (k) => [30, 30, 20, 12, 8][k - 1]);
    const usados = new Set();
    const items = [];
    for (let i = 0; i < n; i++) {
      const p = ponderado(productos, (x) => (usados.has(x.id) ? 0 : x.pop));
      usados.add(p.id);
      const pres = presPorProducto[p.id];
      if (pres && prob(grande ? 0.5 : 0.08)) { items.push({ producto_id: p.id, presentacion_id: elegir(pres).id, cantidad: grande ? entre(1, 4) : 1 }); continue; }
      let cantidad;
      if (p.unidad !== 'UND') cantidad = elegir([0.25, 0.5, 0.5, 1, 1, 1, 1.5, 2, 3]) * (grande ? 4 : 1);
      else if (p.precio < 1) cantidad = elegir([5, 6, 8, 10, 12, 15]) * (grande ? 3 : 1);
      else cantidad = ponderado([1, 2, 3, 4, 6], (k) => ({ 1: 55, 2: 25, 3: 10, 4: 6, 6: 4 }[k])) * (grande ? entre(3, 10) : 1);
      items.push({ producto_id: p.id, cantidad });
    }
    return items;
  };

  async function vender(token, suc, extra = {}) {
    const grande = Boolean(extra.grande);
    let items = extra.items || armarItems(suc, grande);
    let metodo = extra.metodo || ponderado(metodos, (m) => m[1])[0];
    let cliente = extra.cliente ?? null;
    if (metodo === 'credito') cliente = elegir(conCredito);
    else if (!cliente && prob(0.3)) cliente = elegir(clientes);
    let comprobante = 'ticket';
    if (!NUBEFACT_ACTIVO) {
      if (cliente?.documento?.length === 11 && metodo !== 'credito' && prob(0.7)) comprobante = 'factura';
      else if (prob(0.22)) comprobante = 'boleta';
    }
    for (let intento = 0; intento < 3; intento++) {
      try {
        const v = await api(token, 'POST', '/ventas', {
          client_uuid: uuid(), items, metodo_pago: metodo, cliente_id: cliente?.id || null, comprobante,
          cotizacion_id: extra.cotizacion_id || null,
          descuento_porcentaje: !grande && prob(0.03) ? 5 : 0,
        }, suc);
        totalVentas++;
        return v;
      } catch (e) {
        const m = e.message || '';
        if (/stock insuficiente/i.test(m)) {
          const nombre = (m.match(/"([^"]+)"/) || [])[1];
          items = items.filter((it) => !productos.find((p) => p.id === it.producto_id && nombre?.startsWith(p.nombre)));
          if (!items.length) return null;
        } else if (/límite de crédito|crédito habilitado/i.test(m)) {
          metodo = 'efectivo';
        } else if (/requiere identificar|factura requiere/i.test(m)) {
          comprobante = 'ticket';
        } else if (/descuento/i.test(m)) {
          // continúa sin descuento
        } else throw e;
      }
    }
    return null;
  }

  for (let i = 0; i <= DIAS; i++) {
    const dia = sumarDias(inicio, i);
    const esHoy = dia === hoy;
    const dow = diaSemana(dia);
    const apertura = ts(dia, 7, 30);
    let cierre = ts(dia, 21, 30);
    if (esHoy) {
      if (ahora < ts(dia, 8, 30)) break; // todavía no abre la bodega
      cierre = new Date(Math.min(cierre.getTime(), ahora.getTime() - 2 * 60000));
    }
    const fraccionDia = (cierre - apertura) / (ts(dia, 21, 30) - apertura);
    const antes = await maxIds();

    // Reposición cada mañana (los últimos días no se reponen algunos productos)
    const final = i > DIAS - 20;
    const tendenciaHoy = 0.7 + 0.55 * (i / DIAS);
    for (const v of VENDEDORES) if (i > 0) await reponer(dia, v.sucursal, { final, factor: tendenciaHoy * 1.3 });

    const factorDia = { 0: 1.2, 1: 0.85, 2: 0.9, 3: 0.95, 4: 1.0, 5: 1.15, 6: 1.35 }[dow];
    const tendencia = tendenciaHoy; // el negocio crece en el periodo
    for (const v of VENDEDORES) {
      const tok = tokens[v.email];
      await api(tok, 'POST', '/cajas/abrir', { monto_apertura: v.sucursal === 1 ? 150 : 100 }, v.sucursal);
      const n = Math.max(1, Math.round(v.ventasBase * factorDia * tendencia * (0.8 + rnd() * 0.4) * fraccionDia));
      const idsDia = [];
      for (let k = 0; k < n; k++) {
        const venta = await vender(tok, v.sucursal);
        if (venta?.id) idsDia.push(venta.id);
        // Cobro de fiados durante el día
        if (v.sucursal === 1 && prob(0.04)) {
          const deudores = (await query(`SELECT cliente_id, SUM(saldo) AS deuda FROM ventas WHERE saldo > 0 AND estado = 'completada' GROUP BY cliente_id`)).rows;
          if (deudores.length) {
            const d = elegir(deudores);
            const monto = prob(0.5) ? d.deuda : r2(Math.max(5, d.deuda * (0.3 + rnd() * 0.4)));
            await api(tok, 'POST', `/creditos/${d.cliente_id}/abonos`, { monto: r2(Math.min(monto, d.deuda)), metodo_pago: elegir(['efectivo', 'efectivo', 'yape', 'plin']) }, v.sucursal).catch(() => {});
          }
        }
      }
      // Cotizaciones para negocios (algunas se convierten en venta)
      if (v.sucursal === 1 && prob(0.22) && conRuc.length) {
        const cli = elegir(conRuc);
        const items = armarItems(1, true);
        const cot = await api(tok, 'POST', '/cotizaciones', { cliente_id: cli.id, items, observacion: 'Pedido semanal para el negocio', validez_dias: 7 }, 1).catch(() => null);
        if (cot?.id && !esHoy && i < DIAS - 3 && prob(0.6)) {
          await vender(tok, 1, { items, cliente: cli, metodo: elegir(['yape', 'tarjeta', 'efectivo']), cotizacion_id: cot.id, grande: true });
        }
      }
      // Anulación ocasional (el administrador) con nota de crédito si tenía boleta/factura
      if (!esHoy && idsDia.length && prob(0.07)) {
        await api(admin, 'POST', `/ventas/${elegir(idsDia)}/anular`, { motivo: elegir(['Error en el cobro', 'Cliente devolvió el producto', 'Producto en mal estado']) }, v.sucursal).then(() => anulaciones++).catch(() => {});
      }
      // Cierre de caja (hoy la caja queda abierta)
      if (!esHoy) {
        const caja = await api(tok, 'GET', '/cajas/actual', null, v.sucursal);
        const dif = ponderado([0, -0.5, -1.5, 0.5, -5], (x) => ({ 0: 80, '-0.5': 7, '-1.5': 5, 0.5: 6, '-5': 2 }[x]));
        await api(tok, 'POST', `/cajas/${caja.id}/cerrar`, { monto_contado: r2(caja.esperado_efectivo + dif), observacion: dif < 0 ? 'Faltante en el conteo' : null }, v.sucursal);
      }
    }
    await fecharDia(antes, dia, apertura, cierre);
    if (i % 10 === 0 || esHoy) process.stdout.write(`      ${dia} · ${totalVentas} ventas acumuladas\n`);
  }

  // ---------- 4. Lote próximo a vencer (para la alerta) ----------
  console.log('  4/5 Ajustes finales…');
  await query(`UPDATE lotes SET vencimiento = CURRENT_DATE + 9 WHERE id = (
                 SELECT l.id FROM lotes l JOIN productos p ON p.id = l.producto_id
                 WHERE p.codigo = 'LAC-002' AND l.sucursal_id = 1 AND l.cantidad_actual > 0 ORDER BY l.id DESC LIMIT 1)`);

  // ---------- 5. Resumen ----------
  const r = (await query(`SELECT COUNT(*)::int AS ventas, COALESCE(SUM(total), 0) AS total,
                                 COUNT(*) FILTER (WHERE saldo > 0)::int AS fiados
                          FROM ventas WHERE estado = 'completada'`)).rows[0];
  console.log(`  5/5 Listo ✔  ${r.ventas} ventas · S/ ${Number(r.total).toFixed(2)} · ${r.fiados} fiados pendientes · ${anulaciones} anulaciones`);
  console.log(`\n  Usuarios de prueba (contraseña ${CLAVE_VENDEDOR}):`);
  for (const v of VENDEDORES) console.log(`    · ${v.email}  (vendedor, ${v.sucursal === 1 ? 'Principal' : 'Sucursal 2'})`);
  console.log('');
}

main()
  .catch((e) => { console.error('\n✖ Error cargando datos de demostración:', e.message); process.exitCode = 1; })
  .finally(() => pool.end());
