// Reportes por rango de fechas y exportación a Excel (.xlsx)
const { validarRango } = require('../lib/rango');
const router = require('express').Router();
router.use(validarRango);
const ExcelJS = require('exceljs');
const { query } = require('../db');
const { requireRole } = require('../middleware/auth');
const { getConfig } = require('../lib/config');
const { round2 } = require('../lib/errors');

router.use(requireRole('admin'));

// Rango por defecto: mes actual (hora de Lima)
function rango(req) {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  return { desde: req.query.desde || `${hoy.slice(0, 8)}01`, hasta: req.query.hasta || hoy };
}
const FILTRO = `v.estado = 'completada' AND ($1::int IS NULL OR v.sucursal_id = $1)
                AND v.created_at >= ($2::date::timestamp AT TIME ZONE 'America/Lima') AND v.created_at < (($3::date + 1)::timestamp AT TIME ZONE 'America/Lima')`;

const SQL = {
  rentabilidad: `
    SELECT p.codigo, p.nombre AS producto, c.nombre AS categoria, SUM(d.cantidad * d.factor) AS unidades,
           SUM(d.subtotal) AS ingresos, SUM(d.costo_unitario * d.cantidad) AS costo,
           SUM(d.subtotal - d.costo_unitario * d.cantidad) AS utilidad,
           ROUND(100 * SUM(d.subtotal - d.costo_unitario * d.cantidad) / NULLIF(SUM(d.subtotal), 0), 1) AS margen
      FROM venta_detalle d JOIN ventas v ON v.id = d.venta_id JOIN productos p ON p.id = d.producto_id
      LEFT JOIN categorias c ON c.id = p.categoria_id
     WHERE ${FILTRO} GROUP BY p.id, c.nombre ORDER BY utilidad DESC`,
  metodos: `SELECT v.metodo_pago, COUNT(*)::int AS operaciones, SUM(v.total) AS total FROM ventas v WHERE ${FILTRO} GROUP BY v.metodo_pago ORDER BY total DESC`,
  sucursales: `SELECT s.nombre AS sucursal, COUNT(*)::int AS operaciones, SUM(v.total) AS total FROM ventas v JOIN sucursales s ON s.id = v.sucursal_id WHERE ${FILTRO} GROUP BY s.nombre ORDER BY total DESC`,
  clientes: `SELECT c.documento, c.nombre AS cliente, c.telefono, COUNT(*)::int AS compras, SUM(v.total) AS total, MAX(v.created_at) AS ultima_compra
               FROM ventas v JOIN clientes c ON c.id = v.cliente_id WHERE ${FILTRO} GROUP BY c.id ORDER BY total DESC LIMIT 20`,
  vendedores: `SELECT u.nombre AS vendedor, COUNT(*)::int AS operaciones, SUM(v.total) AS total FROM ventas v JOIN usuarios u ON u.id = v.usuario_id WHERE ${FILTRO} GROUP BY u.nombre ORDER BY total DESC`,
};

router.get('/resumen', async (req, res, next) => {
  try {
    const { desde, hasta } = rango(req);
    const p = [req.sucursalId, desde, hasta];
    const [rent, met, suc, cli, ven] = await Promise.all(Object.values(SQL).map((s) => query(s, p)));
    const ingresos = rent.rows.reduce((s, r) => s + Number(r.ingresos), 0);
    const utilidad = rent.rows.reduce((s, r) => s + Number(r.utilidad), 0);
    res.json({
      desde, hasta,
      totales: { ingresos: round2(ingresos), costo: round2(ingresos - utilidad), utilidad: round2(utilidad), margen: ingresos ? Math.round((utilidad / ingresos) * 1000) / 10 : 0,
                 operaciones: met.rows.reduce((s, r) => s + r.operaciones, 0) },
      rentabilidad: rent.rows, metodos_pago: met.rows, sucursales: suc.rows, top_clientes: cli.rows, vendedores: ven.rows,
    });
  } catch (err) { next(err); }
});

// ---------- Exportación Excel ----------
const money = '"S/ "#,##0.00';

function hoja(wb, nombre, columnas, filas) {
  const ws = wb.addWorksheet(nombre);
  ws.columns = columnas.map((c) => ({ header: c.header, key: c.key, width: c.width || 16, style: c.money ? { numFmt: money } : c.date ? { numFmt: 'dd/mm/yyyy hh:mm' } : {} }));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F6FEB' } };
  filas.forEach((f) => ws.addRow(Object.fromEntries(columnas.map((c) => [c.key, c.money || c.num ? Number(f[c.key] ?? 0) : c.date && f[c.key] ? new Date(f[c.key]) : f[c.key]]))));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: 'A1', to: { row: 1, column: columnas.length } };
  return ws;
}

const EXPORTS = {
  async ventas(req) {
    const { desde, hasta } = rango(req);
    const { rows } = await query(
      `SELECT v.id, v.created_at, s.nombre AS sucursal, u.nombre AS vendedor, c.nombre AS cliente, c.documento,
              v.metodo_pago, CONCAT(cp.serie, '-', cp.numero) AS comprobante, v.total, v.estado
         FROM ventas v JOIN sucursales s ON s.id = v.sucursal_id JOIN usuarios u ON u.id = v.usuario_id
         LEFT JOIN clientes c ON c.id = v.cliente_id LEFT JOIN comprobantes cp ON cp.venta_id = v.id
        WHERE ($1::int IS NULL OR v.sucursal_id = $1) AND v.created_at >= ($2::date::timestamp AT TIME ZONE 'America/Lima') AND v.created_at < (($3::date + 1)::timestamp AT TIME ZONE 'America/Lima')
        ORDER BY v.created_at`,
      [req.sucursalId, desde, hasta]
    );
    return [`ventas_${desde}_${hasta}`, (wb) => hoja(wb, 'Ventas', [
      { header: 'N°', key: 'id', width: 8 }, { header: 'Fecha', key: 'created_at', date: true, width: 18 },
      { header: 'Sucursal', key: 'sucursal' }, { header: 'Vendedor', key: 'vendedor' }, { header: 'Cliente', key: 'cliente', width: 28 },
      { header: 'DNI/RUC', key: 'documento' }, { header: 'Método de pago', key: 'metodo_pago' }, { header: 'Comprobante', key: 'comprobante' },
      { header: 'Total', key: 'total', money: true }, { header: 'Estado', key: 'estado' },
    ], rows.map((r) => ({ ...r, comprobante: r.comprobante === '-' ? 'Ticket interno' : r.comprobante })))];
  },
  async inventario() {
    const { rows: suc } = await query('SELECT id, nombre FROM sucursales WHERE activo ORDER BY id');
    const { rows } = await query(
      `SELECT p.id, p.codigo, p.codigo_barras, p.nombre, c.nombre AS categoria, p.precio, p.costo, p.stock_minimo,
              json_object_agg(i.sucursal_id, i.stock) AS st
         FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id LEFT JOIN inventario i ON i.producto_id = p.id
        WHERE p.activo GROUP BY p.id, c.nombre ORDER BY p.nombre`
    );
    const filas = rows.map((r) => {
      const f = { ...r, total: 0 };
      suc.forEach((s) => { f[`s${s.id}`] = r.st?.[s.id] ?? 0; f.total += f[`s${s.id}`]; });
      f.valorizado = f.total * Number(r.costo);
      return f;
    });
    return ['inventario', (wb) => hoja(wb, 'Inventario', [
      { header: 'Código', key: 'codigo' }, { header: 'Cód. barras', key: 'codigo_barras' }, { header: 'Producto', key: 'nombre', width: 30 },
      { header: 'Categoría', key: 'categoria' }, { header: 'Precio', key: 'precio', money: true }, { header: 'Costo', key: 'costo', money: true },
      ...suc.map((s) => ({ header: `Stock ${s.nombre}`, key: `s${s.id}`, num: true })),
      { header: 'Stock total', key: 'total', num: true }, { header: 'Mínimo', key: 'stock_minimo', num: true },
      { header: 'Valorizado (costo)', key: 'valorizado', money: true, width: 18 },
    ], filas)];
  },
  async clientes() {
    const { rows } = await query(
      `SELECT c.*, COUNT(v.id)::int AS compras, COALESCE(SUM(v.total), 0) AS total, MAX(v.created_at) AS ultima
         FROM clientes c LEFT JOIN ventas v ON v.cliente_id = c.id AND v.estado = 'completada' GROUP BY c.id ORDER BY total DESC`
    );
    return ['clientes', (wb) => hoja(wb, 'Clientes', [
      { header: 'Tipo doc.', key: 'tipo_documento', width: 9 }, { header: 'Documento', key: 'documento' }, { header: 'Nombre', key: 'nombre', width: 30 },
      { header: 'Teléfono', key: 'telefono' }, { header: 'Email', key: 'email', width: 24 }, { header: 'Dirección', key: 'direccion', width: 30 },
      { header: 'Compras', key: 'compras', num: true }, { header: 'Total gastado', key: 'total', money: true },
      { header: 'Última compra', key: 'ultima', date: true, width: 18 },
    ], rows)];
  },
  async rentabilidad(req) {
    const { desde, hasta } = rango(req);
    const { rows } = await query(SQL.rentabilidad, [req.sucursalId, desde, hasta]);
    return [`rentabilidad_${desde}_${hasta}`, (wb) => hoja(wb, 'Rentabilidad', [
      { header: 'Código', key: 'codigo' }, { header: 'Producto', key: 'producto', width: 30 }, { header: 'Categoría', key: 'categoria' },
      { header: 'Unidades', key: 'unidades', num: true }, { header: 'Ingresos', key: 'ingresos', money: true },
      { header: 'Costo', key: 'costo', money: true }, { header: 'Utilidad', key: 'utilidad', money: true }, { header: 'Margen %', key: 'margen', num: true },
    ], rows)];
  },
};

router.get('/excel/:tipo', async (req, res, next) => {
  try {
    const fn = EXPORTS[req.params.tipo];
    if (!fn) return res.status(404).json({ error: 'Reporte no disponible' });
    const [nombre, build] = await fn(req);
    const wb = new ExcelJS.Workbook();
    wb.creator = (await getConfig()).nombre_negocio;
    wb.created = new Date();
    build(wb);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) { next(err); }
});

module.exports = router;
