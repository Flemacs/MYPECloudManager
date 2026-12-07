// Órdenes de compra a proveedores. Al RECIBIRLAS se carga el stock y se actualiza el costo.
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { requireRole, sucursalRequerida } = require('../middleware/auth');
const { ajustarStock } = require('../lib/stock');
const { httpError, round2, round3 } = require('../lib/errors');
const { audit } = require('../lib/audit');

router.use(requireRole('admin'));

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT c.*, p.razon_social AS proveedor, s.nombre AS sucursal, u.nombre AS usuario,
              (SELECT COUNT(*)::int FROM compra_detalle d WHERE d.compra_id = c.id) AS items
         FROM compras c JOIN proveedores p ON p.id = c.proveedor_id JOIN sucursales s ON s.id = c.sucursal_id
         JOIN usuarios u ON u.id = c.usuario_id
        WHERE ($1::int IS NULL OR c.sucursal_id = $1)
        ORDER BY c.created_at DESC LIMIT 200`,
      [req.sucursalId]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT c.*, p.razon_social AS proveedor, p.ruc, s.nombre AS sucursal FROM compras c
         JOIN proveedores p ON p.id = c.proveedor_id JOIN sucursales s ON s.id = c.sucursal_id WHERE c.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Compra no encontrada' });
    const det = await query(
      `SELECT d.*, p.nombre AS producto, p.codigo FROM compra_detalle d JOIN productos p ON p.id = d.producto_id WHERE d.compra_id = $1 ORDER BY d.id`,
      [req.params.id]
    );
    res.json({ ...rows[0], items: det.rows });
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const sucursalId = sucursalRequerida(req);
    const { proveedor_id, documento_ref, observacion, items, recibir } = req.body || {};
    if (!proveedor_id) return res.status(400).json({ error: 'Selecciona un proveedor' });
    if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'Agrega al menos un producto' });
    for (const it of items) {
      if (!it.producto_id || !(Number(it.cantidad) > 0) || !(Number(it.costo_unitario) >= 0)) {
        return res.status(400).json({ error: 'Cantidad o costo inválido en algún producto' });
      }
      if (it.vencimiento && !/^\d{4}-\d{2}-\d{2}$/.test(it.vencimiento)) return res.status(400).json({ error: 'Fecha de vencimiento inválida' });
    }
    const compra = await withTransaction(async (c) => {
      const { rows } = await c.query(
        `INSERT INTO compras (sucursal_id, proveedor_id, usuario_id, documento_ref, observacion) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [sucursalId, proveedor_id, req.user.id, documento_ref || null, observacion || null]
      );
      let total = 0;
      for (const it of items) {
        const sub = round2(Number(it.cantidad) * Number(it.costo_unitario));
        total += sub;
        await c.query(
          `INSERT INTO compra_detalle (compra_id, producto_id, cantidad, costo_unitario, subtotal, lote, vencimiento) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [rows[0].id, it.producto_id, round3(it.cantidad), Number(it.costo_unitario), sub, it.lote || null, it.vencimiento || null]
        );
      }
      await c.query('UPDATE compras SET total = $1 WHERE id = $2', [round2(total), rows[0].id]);
      if (recibir) await recibirCompra(c, rows[0].id, req.user.id);
      audit(req, recibir ? 'compra_recibida' : 'crear_compra', 'compra', rows[0].id, { total: round2(total) });
      return (await c.query('SELECT * FROM compras WHERE id = $1', [rows[0].id])).rows[0];
    });
    res.status(201).json(compra);
  } catch (err) { next(err); }
});

async function recibirCompra(c, compraId, usuarioId) {
  const { rows } = await c.query('SELECT * FROM compras WHERE id = $1 FOR UPDATE', [compraId]);
  if (!rows[0]) throw httpError(404, 'Compra no encontrada');
  if (rows[0].estado !== 'pendiente') throw httpError(400, `La compra ya está ${rows[0].estado}`);
  const det = await c.query('SELECT * FROM compra_detalle WHERE compra_id = $1 ORDER BY producto_id', [compraId]);
  for (const d of det.rows) {
    await ajustarStock(c, {
      productoId: d.producto_id, sucursalId: rows[0].sucursal_id, delta: d.cantidad, usuarioId, compraId,
      motivo: `Compra #${compraId}${rows[0].documento_ref ? ` (${rows[0].documento_ref})` : ''}`,
      lote: d.vencimiento ? { codigo: d.lote, vencimiento: d.vencimiento } : null,
    });
    await c.query('UPDATE productos SET costo = $1 WHERE id = $2', [d.costo_unitario, d.producto_id]); // último costo
  }
  await c.query(`UPDATE compras SET estado = 'recibida', recibida_at = NOW() WHERE id = $1`, [compraId]);
}

router.post('/:id/recibir', async (req, res, next) => {
  try {
    await withTransaction((c) => recibirCompra(c, req.params.id, req.user.id));
    audit(req, 'recibir_compra', 'compra', req.params.id);
    res.json((await query('SELECT * FROM compras WHERE id = $1', [req.params.id])).rows[0]);
  } catch (err) { next(err); }
});

router.post('/:id/anular', async (req, res, next) => {
  try {
    const { rows } = await query(`UPDATE compras SET estado = 'anulada' WHERE id = $1 AND estado = 'pendiente' RETURNING *`, [req.params.id]);
    if (!rows[0]) return res.status(400).json({ error: 'Sólo se pueden anular compras pendientes' });
    audit(req, 'anular_compra', 'compra', req.params.id);
    res.json(rows[0]);
  } catch (err) { next(err); }
});

module.exports = router;
