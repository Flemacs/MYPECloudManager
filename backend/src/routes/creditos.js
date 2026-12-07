// Fiados / cuentas por cobrar
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { sucursalRequerida } = require('../middleware/auth');
const { httpError, round2 } = require('../lib/errors');
const { getConfig } = require('../lib/config');
const { audit } = require('../lib/audit');

// Clientes con deuda pendiente
router.get('/', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT c.id, c.nombre, c.documento, c.telefono, c.limite_credito,
              SUM(v.saldo) AS deuda, COUNT(v.id)::int AS ventas_pendientes, MIN(v.created_at) AS desde,
              (NOW()::date - MIN(v.created_at)::date) AS dias_antiguedad,
              (SELECT MAX(pc.created_at) FROM pagos_credito pc WHERE pc.cliente_id = c.id) AS ultimo_abono
         FROM clientes c JOIN ventas v ON v.cliente_id = c.id AND v.saldo > 0 AND v.estado = 'completada'
        GROUP BY c.id ORDER BY deuda DESC`
    );
    res.json({ clientes: rows, total: round2(rows.reduce((s, r) => s + r.deuda, 0)) });
  } catch (err) { next(err); }
});

// Estado de cuenta de un cliente
router.get('/:clienteId', async (req, res, next) => {
  try {
    const c = (await query('SELECT * FROM clientes WHERE id = $1', [req.params.clienteId])).rows[0];
    if (!c) return res.status(404).json({ error: 'Cliente no encontrado' });
    const [ventas, pagos] = await Promise.all([
      query(`SELECT v.id, v.created_at, v.total, v.saldo, s.nombre AS sucursal FROM ventas v JOIN sucursales s ON s.id = v.sucursal_id
              WHERE v.cliente_id = $1 AND v.metodo_pago = 'credito' AND v.estado = 'completada' ORDER BY v.created_at DESC LIMIT 100`, [c.id]),
      query(`SELECT pc.*, u.nombre AS usuario FROM pagos_credito pc JOIN usuarios u ON u.id = pc.usuario_id
              WHERE pc.cliente_id = $1 ORDER BY pc.created_at DESC LIMIT 100`, [c.id]),
    ]);
    const deuda = round2(ventas.rows.reduce((s, v) => s + v.saldo, 0));
    res.json({ cliente: c, deuda, disponible: c.limite_credito > 0 ? round2(c.limite_credito - deuda) : null, ventas: ventas.rows, pagos: pagos.rows });
  } catch (err) { next(err); }
});

// Registrar abono: se aplica a las ventas más antiguas primero
router.post('/:clienteId/abonos', async (req, res, next) => {
  try {
    const sucursalId = sucursalRequerida(req);
    const monto = round2(req.body?.monto);
    const metodo = req.body?.metodo_pago || 'efectivo';
    if (!(monto > 0)) return res.status(400).json({ error: 'Monto inválido' });
    if (!['efectivo', 'yape', 'plin', 'tarjeta'].includes(metodo)) return res.status(400).json({ error: 'Método de pago inválido' });
    const cfg = await getConfig();

    const r = await withTransaction(async (c) => {
      const caja = (await c.query(`SELECT id FROM cajas WHERE usuario_id = $1 AND sucursal_id = $2 AND estado = 'abierta'`, [req.user.id, sucursalId])).rows[0];
      if (cfg.requiere_caja && !caja) throw httpError(400, 'Abre tu caja para registrar cobros');
      const pendientes = (await c.query(
        `SELECT id, saldo FROM ventas WHERE cliente_id = $1 AND saldo > 0 AND estado = 'completada' ORDER BY created_at, id FOR UPDATE`,
        [req.params.clienteId]
      )).rows;
      const deuda = round2(pendientes.reduce((s, v) => s + v.saldo, 0));
      if (!pendientes.length) throw httpError(400, 'El cliente no tiene deuda pendiente');
      if (monto > deuda) throw httpError(400, `El abono (S/ ${monto.toFixed(2)}) supera la deuda (S/ ${deuda.toFixed(2)})`);
      let resto = monto;
      const aplicado = [];
      for (const v of pendientes) {
        if (resto <= 0) break;
        const parte = round2(Math.min(resto, v.saldo));
        await c.query('UPDATE ventas SET saldo = saldo - $1 WHERE id = $2', [parte, v.id]);
        await c.query(
          `INSERT INTO pagos_credito (venta_id, cliente_id, monto, metodo_pago, caja_id, sucursal_id, usuario_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [v.id, req.params.clienteId, parte, metodo, caja?.id || null, sucursalId, req.user.id]
        );
        aplicado.push({ venta_id: v.id, monto: parte });
        resto = round2(resto - parte);
      }
      return { monto, aplicado, deuda_restante: round2(deuda - monto) };
    });
    audit(req, 'abono_fiado', 'cliente', req.params.clienteId, { monto, metodo_pago: metodo });
    res.status(201).json(r);
  } catch (err) { next(err); }
});

module.exports = router;
