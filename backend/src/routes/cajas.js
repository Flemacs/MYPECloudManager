// Apertura y cierre de caja (arqueo). Incluye abonos de fiados cobrados en la caja.
const router = require('express').Router();
const { query } = require('../db');
const { sucursalRequerida } = require('../middleware/auth');
const { round2 } = require('../lib/errors');
const { audit } = require('../lib/audit');

async function resumenCaja(cajaId) {
  const [ventas, abonos] = await Promise.all([
    query(`SELECT metodo_pago, COUNT(*)::int AS operaciones, COALESCE(SUM(total), 0) AS total
             FROM ventas WHERE caja_id = $1 AND estado = 'completada' GROUP BY metodo_pago ORDER BY metodo_pago`, [cajaId]),
    query(`SELECT metodo_pago, COUNT(*)::int AS operaciones, COALESCE(SUM(monto), 0) AS total
             FROM pagos_credito WHERE caja_id = $1 GROUP BY metodo_pago ORDER BY metodo_pago`, [cajaId]),
  ]);
  const total = ventas.rows.reduce((s, r) => s + r.total, 0);
  const efectivo = ventas.rows.find((r) => r.metodo_pago === 'efectivo')?.total || 0;
  const abonosEfectivo = abonos.rows.find((r) => r.metodo_pago === 'efectivo')?.total || 0;
  return {
    por_metodo: ventas.rows,
    abonos: abonos.rows,
    total_ventas: round2(total),
    total_abonos: round2(abonos.rows.reduce((s, r) => s + r.total, 0)),
    ventas_efectivo: round2(efectivo),
    abonos_efectivo: round2(abonosEfectivo),
  };
}

const SELECT = `SELECT c.*, u.nombre AS usuario, s.nombre AS sucursal FROM cajas c
                  JOIN usuarios u ON u.id = c.usuario_id JOIN sucursales s ON s.id = c.sucursal_id`;

router.get('/actual', async (req, res, next) => {
  try {
    if (!req.sucursalId) return res.json(null);
    const { rows } = await query(`${SELECT} WHERE c.usuario_id = $1 AND c.sucursal_id = $2 AND c.estado = 'abierta'`, [req.user.id, req.sucursalId]);
    if (!rows[0]) return res.json(null);
    const r = await resumenCaja(rows[0].id);
    res.json({ ...rows[0], ...r, esperado_efectivo: round2(rows[0].monto_apertura + r.ventas_efectivo + r.abonos_efectivo) });
  } catch (err) { next(err); }
});

router.get('/', async (req, res, next) => {
  try {
    const params = [req.sucursalId];
    let extra = '';
    if (req.user.rol === 'vendedor') { params.push(req.user.id); extra = ` AND c.usuario_id = $${params.length}`; }
    const { rows } = await query(`${SELECT} WHERE ($1::int IS NULL OR c.sucursal_id = $1) ${extra} ORDER BY c.abierta_at DESC LIMIT 100`, params);
    res.json(rows);
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const { rows } = await query(`${SELECT} WHERE c.id = $1`, [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Caja no encontrada' });
    if (req.user.rol === 'vendedor' && rows[0].usuario_id !== req.user.id) return res.status(403).json({ error: 'Sin permisos' });
    res.json({ ...rows[0], ...(await resumenCaja(rows[0].id)) });
  } catch (err) { next(err); }
});

router.post('/abrir', async (req, res, next) => {
  try {
    const sucursalId = sucursalRequerida(req);
    const monto = Number(req.body?.monto_apertura || 0);
    if (!(monto >= 0)) return res.status(400).json({ error: 'Monto de apertura inválido' });
    const { rows } = await query('INSERT INTO cajas (sucursal_id, usuario_id, monto_apertura) VALUES ($1, $2, $3) RETURNING *', [sucursalId, req.user.id, monto]);
    audit(req, 'abrir_caja', 'caja', rows[0].id, { monto_apertura: monto });
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Ya tienes una caja abierta en esta sucursal' });
    next(err);
  }
});

router.post('/:id/cerrar', async (req, res, next) => {
  try {
    const { monto_contado, observacion } = req.body || {};
    const contado = Number(monto_contado);
    if (monto_contado === '' || monto_contado == null || !(contado >= 0)) return res.status(400).json({ error: 'Ingresa el efectivo contado' });
    const caja = (await query('SELECT * FROM cajas WHERE id = $1', [req.params.id])).rows[0];
    if (!caja) return res.status(404).json({ error: 'Caja no encontrada' });
    if (caja.estado !== 'abierta') return res.status(400).json({ error: 'La caja ya está cerrada' });
    if (req.user.rol !== 'admin' && caja.usuario_id !== req.user.id) return res.status(403).json({ error: 'Sólo puedes cerrar tu propia caja' });
    const r = await resumenCaja(caja.id);
    const esperado = round2(caja.monto_apertura + r.ventas_efectivo + r.abonos_efectivo);
    const dif = round2(contado - esperado);
    const { rows: upd } = await query(
      `UPDATE cajas SET estado = 'cerrada', cerrada_at = NOW(), esperado_efectivo = $1, monto_contado = $2, diferencia = $3, observacion = $4
        WHERE id = $5 AND estado = 'abierta' RETURNING *`,
      [esperado, contado, dif, observacion || null, caja.id]
    );
    if (!upd[0]) return res.status(409).json({ error: 'La caja ya fue cerrada' });
    audit(req, 'cerrar_caja', 'caja', caja.id, { esperado, contado, diferencia: dif });
    res.json({ ...upd[0], ...r });
  } catch (err) { next(err); }
});

module.exports = router;
