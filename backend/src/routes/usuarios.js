const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { requireRole } = require('../middleware/auth');
const { audit } = require('../lib/audit');

router.use(requireRole('admin'));

const SELECT = `SELECT u.id, u.nombre, u.email, u.rol, u.activo, u.created_at, u.sucursal_id, s.nombre AS sucursal
                  FROM usuarios u LEFT JOIN sucursales s ON s.id = u.sucursal_id`;

router.get('/', async (req, res, next) => {
  try { res.json((await query(`${SELECT} ORDER BY u.id`)).rows); } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { nombre, email, password, rol, sucursal_id } = req.body || {};
    if (!nombre || !email || !password || !['admin', 'vendedor'].includes(rol)) {
      return res.status(400).json({ error: 'Datos incompletos o rol inválido' });
    }
    if (password.length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
    const { rows } = await query(
      `INSERT INTO usuarios (nombre, email, password_hash, rol, sucursal_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [nombre, email.toLowerCase().trim(), await bcrypt.hash(password, 10), rol, sucursal_id || 1]
    );
    audit(req, 'crear_usuario', 'usuario', rows[0].id, { email, rol });
    res.status(201).json((await query(`${SELECT} WHERE u.id = $1`, [rows[0].id])).rows[0]);
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { nombre, rol, activo, password, sucursal_id } = req.body || {};
    if (Number(req.params.id) === req.user.id && activo === false) {
      return res.status(400).json({ error: 'No puedes desactivar tu propio usuario' });
    }
    if (password && password.length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
    const hash = password ? await bcrypt.hash(password, 10) : null;
    const { rowCount } = await query(
      `UPDATE usuarios SET nombre = COALESCE($1, nombre), rol = COALESCE($2, rol), activo = COALESCE($3, activo),
              password_hash = COALESCE($4, password_hash), sucursal_id = COALESCE($5, sucursal_id)
        WHERE id = $6`,
      [nombre ?? null, rol ?? null, activo ?? null, hash, sucursal_id || null, req.params.id]
    );
    if (!rowCount) return res.status(404).json({ error: 'Usuario no encontrado' });
    audit(req, 'editar_usuario', 'usuario', req.params.id, { rol, activo, sucursal_id, cambio_password: Boolean(password) });
    res.json((await query(`${SELECT} WHERE u.id = $1`, [req.params.id])).rows[0]);
  } catch (err) { next(err); }
});

module.exports = router;
