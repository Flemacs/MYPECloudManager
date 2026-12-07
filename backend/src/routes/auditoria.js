const { validarRango } = require('../lib/rango');
const router = require('express').Router();
router.use(validarRango);
const { query } = require('../db');
const { requireRole } = require('../middleware/auth');

router.use(requireRole('admin'));

router.get('/', async (req, res, next) => {
  try {
    const { accion, usuario_id, desde, hasta } = req.query;
    const params = [];
    const cond = [];
    if (accion) { params.push(accion); cond.push(`accion = $${params.length}`); }
    if (usuario_id) { params.push(usuario_id); cond.push(`usuario_id = $${params.length}`); }
    if (desde) { params.push(desde); cond.push(`created_at >= ($${params.length}::date::timestamp AT TIME ZONE 'America/Lima')`); }
    if (hasta) { params.push(hasta); cond.push(`created_at < (($${params.length}::date + 1)::timestamp AT TIME ZONE 'America/Lima')`); }
    const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
    const [rows, acciones] = await Promise.all([
      query(`SELECT * FROM auditoria ${where} ORDER BY created_at DESC LIMIT 500`, params),
      query('SELECT DISTINCT accion FROM auditoria ORDER BY accion'),
    ]);
    res.json({ registros: rows.rows, acciones: acciones.rows.map((r) => r.accion) });
  } catch (err) { next(err); }
});

module.exports = router;
