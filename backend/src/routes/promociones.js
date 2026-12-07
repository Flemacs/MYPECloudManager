const router = require('express').Router();
const { query, pool } = require('../db');
const { requireRole } = require('../middleware/auth');
const { promocionesActivas } = require('../lib/precios');
const { audit } = require('../lib/audit');

const SELECT = `SELECT pr.*, p.nombre AS producto, c.nombre AS categoria FROM promociones pr
                  LEFT JOIN productos p ON p.id = pr.producto_id LEFT JOIN categorias c ON c.id = pr.categoria_id`;

router.get('/', async (req, res, next) => {
  try { res.json((await query(`${SELECT} ORDER BY pr.activo DESC, pr.created_at DESC`)).rows); } catch (err) { next(err); }
});

// Promociones vigentes hoy (para el POS)
router.get('/activas', async (req, res, next) => {
  try { res.json(await promocionesActivas(pool)); } catch (err) { next(err); }
});

function validar(b) {
  if (!b.nombre) return 'Nombre obligatorio';
  if (!['porcentaje', 'nxm'].includes(b.tipo)) return 'Tipo inválido';
  if (!b.producto_id && !b.categoria_id) return 'Elige un producto o una categoría';
  if (b.tipo === 'porcentaje' && !(Number(b.valor) > 0 && Number(b.valor) <= 100)) return 'El porcentaje debe estar entre 1 y 100';
  if (b.tipo === 'nxm' && !(Number(b.lleva) > Number(b.paga) && Number(b.paga) >= 1)) return 'En N x M, "lleva" debe ser mayor que "paga" (ej. 3x2)';
  if (b.desde && b.hasta && b.desde > b.hasta) return 'La fecha de inicio es posterior al fin';
  return null;
}
const valores = (b) => [b.nombre, b.tipo, b.producto_id || null, b.producto_id ? null : b.categoria_id || null,
  b.tipo === 'porcentaje' ? Number(b.valor) : null, b.tipo === 'nxm' ? Number(b.lleva) : null, b.tipo === 'nxm' ? Number(b.paga) : null,
  b.desde || null, b.hasta || null, b.activo ?? true];

router.post('/', requireRole('admin'), async (req, res, next) => {
  try {
    const e = validar(req.body || {}); if (e) return res.status(400).json({ error: e });
    const { rows } = await query(
      `INSERT INTO promociones (nombre, tipo, producto_id, categoria_id, valor, lleva, paga, desde, hasta, activo)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`, valores(req.body));
    audit(req, 'crear_promocion', 'promocion', rows[0].id, { nombre: req.body.nombre });
    res.status(201).json((await query(`${SELECT} WHERE pr.id = $1`, [rows[0].id])).rows[0]);
  } catch (err) { next(err); }
});

router.put('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const e = validar(req.body || {}); if (e) return res.status(400).json({ error: e });
    const { rowCount } = await query(
      `UPDATE promociones SET nombre = $1, tipo = $2, producto_id = $3, categoria_id = $4, valor = $5, lleva = $6, paga = $7,
              desde = $8, hasta = $9, activo = $10 WHERE id = $11`, [...valores(req.body), req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Promoción no encontrada' });
    audit(req, 'editar_promocion', 'promocion', req.params.id, { activo: req.body.activo });
    res.json((await query(`${SELECT} WHERE pr.id = $1`, [req.params.id])).rows[0]);
  } catch (err) { next(err); }
});

router.delete('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    await query('UPDATE promociones SET activo = FALSE WHERE id = $1', [req.params.id]);
    audit(req, 'desactivar_promocion', 'promocion', req.params.id);
    res.status(204).end();
  } catch (err) { next(err); }
});

module.exports = router;
