const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { requireRole, sucursalRequerida } = require('../middleware/auth');
const { ajustarStock } = require('../lib/stock');
const { httpError } = require('../lib/errors');
const mailer = require('../lib/mailer');
const { audit } = require('../lib/audit');
const { getConfig } = require('../lib/config');

// Cantidad válida: entera para productos por unidad, hasta 3 decimales para granel
async function cantidadValida(productoId, cantidad) {
  const qty = Number(cantidad);
  if (!(qty > 0)) return null;
  const p = (await query('SELECT unidad FROM productos WHERE id = $1', [productoId])).rows[0];
  if (!p) return null;
  if (p.unidad === 'UND' && !Number.isInteger(qty)) return null;
  return Math.round(qty * 1000) / 1000;
}

const nombreSucursal = async (id) => (await query('SELECT nombre FROM sucursales WHERE id = $1', [id])).rows[0]?.nombre;

router.get('/movimientos', async (req, res, next) => {
  try {
    const params = [req.sucursalId];
    let extra = '';
    if (req.query.producto_id) { params.push(req.query.producto_id); extra = ` AND m.producto_id = $${params.length}`; }
    const { rows } = await query(
      `SELECT m.*, p.nombre AS producto, p.codigo, u.nombre AS usuario, s.nombre AS sucursal
         FROM movimientos_inventario m
         JOIN productos p ON p.id = m.producto_id
         JOIN sucursales s ON s.id = m.sucursal_id
         LEFT JOIN usuarios u ON u.id = m.usuario_id
        WHERE ($1::int IS NULL OR m.sucursal_id = $1) ${extra}
        ORDER BY m.created_at DESC, m.id DESC LIMIT 200`,
      params
    );
    res.json(rows);
  } catch (err) { next(err); }
});

const ALERTAS_SQL = `
  SELECT p.id, p.codigo, p.nombre, i.stock, p.stock_minimo, s.nombre AS sucursal, s.id AS sucursal_id
    FROM inventario i JOIN productos p ON p.id = i.producto_id JOIN sucursales s ON s.id = i.sucursal_id
   WHERE p.activo AND s.activo AND i.stock <= p.stock_minimo AND ($1::int IS NULL OR i.sucursal_id = $1)
   ORDER BY s.id, i.stock`;

router.get('/alertas', async (req, res, next) => {
  try { res.json((await query(ALERTAS_SQL, [req.sucursalId])).rows); } catch (err) { next(err); }
});

// Envío manual del reporte de stock bajo por correo
router.post('/alertas/enviar', requireRole('admin'), async (req, res, next) => {
  try {
    const { rows } = await query(ALERTAS_SQL, [req.sucursalId]);
    const venc = (await query(VENC_SQL, [req.sucursalId, (await getConfig()).dias_alerta_vencimiento])).rows;
    if (!rows.length && !venc.length) return res.json({ sent: false, reason: 'No hay productos con stock bajo ni por vencer' });
    if (!rows.length) {
      const r = await mailer.alertaVencimientos(venc);
      return res.json({ ...r, productos: venc.length });
    }
    if (venc.length) mailer.alertaVencimientos(venc);
    const r = await mailer.alertaStockBajo(rows.map((x) => ({ ...x, nombre: `${x.nombre} (${x.sucursal})` })), req.sucursalId ? rows[0].sucursal : 'todas las sucursales');
    res.json({ ...r, productos: rows.length });
  } catch (err) { next(err); }
});

// Matriz de stock producto x sucursal
router.get('/stock', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT p.id, p.codigo, p.nombre, p.stock_minimo,
              json_object_agg(s.id, COALESCE(i.stock, 0) ORDER BY s.id) AS por_sucursal,
              SUM(COALESCE(i.stock, 0)) AS total
         FROM productos p CROSS JOIN sucursales s
         LEFT JOIN inventario i ON i.producto_id = p.id AND i.sucursal_id = s.id
        WHERE p.activo AND s.activo GROUP BY p.id ORDER BY p.nombre`
    );
    res.json(rows);
  } catch (err) { next(err); }
});

// Entrada (reposición) o salida manual (merma, uso interno)
router.post('/movimientos', requireRole('admin'), async (req, res, next) => {
  try {
    const sucursalId = sucursalRequerida(req);
    const { producto_id, tipo, cantidad, motivo } = req.body || {};
    const qty = producto_id ? await cantidadValida(producto_id, cantidad) : null;
    if (!producto_id || !['entrada', 'salida'].includes(tipo) || !qty) {
      return res.status(400).json({ error: 'Producto, tipo (entrada/salida) y cantidad válida son obligatorios (entera para productos por unidad)' });
    }
    const lote = tipo === 'entrada' && req.body.vencimiento ? { codigo: req.body.lote, vencimiento: req.body.vencimiento } : null;
    const r = await withTransaction((c) => ajustarStock(c, {
      productoId: producto_id, sucursalId, delta: tipo === 'entrada' ? qty : -qty, motivo, usuarioId: req.user.id, lote,
    }));
    audit(req, `ajuste_${tipo}`, 'producto', producto_id, { cantidad: qty, motivo, sucursal_id: sucursalId });
    if (r.cruzoMinimo) mailer.alertaStockBajo([r], await nombreSucursal(sucursalId));
    res.status(201).json(r);
  } catch (err) { next(err); }
});

// Traslado entre sucursales (salida en origen + entrada en destino, en una sola transacción)
router.post('/traslados', requireRole('admin'), async (req, res, next) => {
  try {
    const origen = sucursalRequerida(req);
    const { producto_id, destino_id, cantidad } = req.body || {};
    const qty = producto_id ? await cantidadValida(producto_id, cantidad) : null;
    if (!producto_id || !destino_id || !qty) return res.status(400).json({ error: 'Producto, destino y cantidad son obligatorios' });
    if (Number(destino_id) === origen) return res.status(400).json({ error: 'El destino debe ser otra sucursal' });
    const [so, sd] = [await nombreSucursal(origen), await nombreSucursal(destino_id)];
    if (!sd) throw httpError(400, 'Sucursal destino no existe');
    const r = await withTransaction(async (c) => {
      const salida = await ajustarStock(c, { productoId: producto_id, sucursalId: origen, delta: -qty, motivo: `Traslado a ${sd}`, usuarioId: req.user.id });
      const entrada = await ajustarStock(c, { productoId: producto_id, sucursalId: Number(destino_id), delta: qty, motivo: `Traslado desde ${so}`, usuarioId: req.user.id });
      return { salida, entrada };
    });
    if (r.salida.cruzoMinimo) mailer.alertaStockBajo([r.salida], so);
    audit(req, 'traslado', 'producto', producto_id, { cantidad: qty, origen: so, destino: sd });
    res.status(201).json(r);
  } catch (err) { next(err); }
});

// ---------- Lotes y vencimientos ----------
const VENC_SQL = `
  SELECT l.*, p.codigo AS producto_codigo, p.nombre AS producto, p.unidad, s.nombre AS sucursal,
         (l.vencimiento - (NOW() AT TIME ZONE 'America/Lima')::date) AS dias
    FROM lotes l JOIN productos p ON p.id = l.producto_id JOIN sucursales s ON s.id = l.sucursal_id
   WHERE l.cantidad_actual > 0 AND p.activo AND ($1::int IS NULL OR l.sucursal_id = $1)
     AND l.vencimiento <= (NOW() AT TIME ZONE 'America/Lima')::date + $2::int
   ORDER BY l.vencimiento`;

router.get('/vencimientos', async (req, res, next) => {
  try {
    const dias = Number(req.query.dias) || (await getConfig()).dias_alerta_vencimiento;
    res.json((await query(VENC_SQL, [req.sucursalId, dias])).rows);
  } catch (err) { next(err); }
});

router.get('/lotes', async (req, res, next) => {
  try {
    const params = [req.sucursalId];
    let extra = '';
    if (req.query.producto_id) { params.push(req.query.producto_id); extra = ` AND l.producto_id = $${params.length}`; }
    const { rows } = await query(
      `SELECT l.*, p.nombre AS producto, s.nombre AS sucursal FROM lotes l JOIN productos p ON p.id = l.producto_id
         JOIN sucursales s ON s.id = l.sucursal_id WHERE ($1::int IS NULL OR l.sucursal_id = $1) ${extra}
        ORDER BY (l.cantidad_actual > 0) DESC, l.vencimiento LIMIT 300`, params);
    res.json(rows);
  } catch (err) { next(err); }
});

module.exports = router;
module.exports.VENC_SQL = VENC_SQL;
