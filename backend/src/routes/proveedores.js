const router = require('express').Router();
const { query } = require('../db');
const { requireRole } = require('../middleware/auth');

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT pr.*, COUNT(c.id) FILTER (WHERE c.estado = 'recibida')::int AS compras,
              COALESCE(SUM(c.total) FILTER (WHERE c.estado = 'recibida'), 0) AS total_comprado
         FROM proveedores pr LEFT JOIN compras c ON c.proveedor_id = pr.id
        WHERE pr.activo GROUP BY pr.id ORDER BY pr.razon_social`
    );
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', requireRole('admin'), async (req, res, next) => {
  try {
    const { ruc, razon_social, contacto, telefono, email, direccion } = req.body || {};
    if (!razon_social) return res.status(400).json({ error: 'Razón social obligatoria' });
    if (ruc && !/^\d{11}$/.test(ruc)) return res.status(400).json({ error: 'El RUC debe tener 11 dígitos' });
    const { rows } = await query(
      `INSERT INTO proveedores (ruc, razon_social, contacto, telefono, email, direccion) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [ruc || null, razon_social.trim(), contacto || null, telefono || null, email || null, direccion || null]
    );
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

router.put('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const { ruc, razon_social, contacto, telefono, email, direccion } = req.body || {};
    if (ruc && !/^\d{11}$/.test(ruc)) return res.status(400).json({ error: 'El RUC debe tener 11 dígitos' });
    const { rows } = await query(
      `UPDATE proveedores SET ruc = $1, razon_social = COALESCE($2, razon_social), contacto = $3, telefono = $4, email = $5, direccion = $6
        WHERE id = $7 RETURNING *`,
      [ruc || null, razon_social || null, contacto || null, telefono || null, email || null, direccion || null, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Proveedor no encontrado' });
    res.json(rows[0]);
  } catch (err) { next(err); }
});

router.delete('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    await query('UPDATE proveedores SET activo = FALSE WHERE id = $1', [req.params.id]);
    res.status(204).end();
  } catch (err) { next(err); }
});

module.exports = router;
