const router = require('express').Router();
const { query } = require('../db');
const { audit } = require('../lib/audit');

const TIPOS = ['DNI', 'RUC', 'CE'];
const inferirTipo = (doc, tipo) => (TIPOS.includes(tipo) ? tipo : doc?.length === 11 ? 'RUC' : doc?.length === 8 ? 'DNI' : doc ? 'CE' : null);

// Lista con métricas de fidelidad (compras, total gastado, última compra)
router.get('/', async (req, res, next) => {
  try {
    const { q, orden } = req.query;
    const params = [];
    let where = '';
    if (q) { params.push(`%${q}%`); where = 'WHERE c.nombre ILIKE $1 OR c.documento ILIKE $1'; }
    const order = orden === 'frecuentes' ? 'total_gastado DESC, c.nombre' : 'c.nombre';
    const { rows } = await query(
      `SELECT c.*, COUNT(v.id)::int AS compras, COALESCE(SUM(v.total), 0) AS total_gastado, MAX(v.created_at) AS ultima_compra,
              COALESCE(SUM(v.saldo), 0) AS deuda
         FROM clientes c LEFT JOIN ventas v ON v.cliente_id = c.id AND v.estado = 'completada'
         ${where} GROUP BY c.id ORDER BY ${order}`,
      params
    );
    res.json(rows);
  } catch (err) { next(err); }
});

router.get('/:id/historial', async (req, res, next) => {
  try {
    const [ventas, productos] = await Promise.all([
      query(
        `SELECT v.id, v.created_at, v.total, v.metodo_pago, v.estado, s.nombre AS sucursal
           FROM ventas v JOIN sucursales s ON s.id = v.sucursal_id WHERE v.cliente_id = $1 ORDER BY v.created_at DESC LIMIT 100`,
        [req.params.id]
      ),
      query(
        `SELECT p.nombre, SUM(d.cantidad * d.factor) AS unidades, SUM(d.subtotal) AS total
           FROM venta_detalle d JOIN ventas v ON v.id = d.venta_id JOIN productos p ON p.id = d.producto_id
          WHERE v.cliente_id = $1 AND v.estado = 'completada' GROUP BY p.nombre ORDER BY unidades DESC LIMIT 5`,
        [req.params.id]
      ),
    ]);
    res.json({ ventas: ventas.rows, productos_favoritos: productos.rows });
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { tipo_documento, documento, nombre, telefono, email, direccion, limite_credito } = req.body || {};
    if (!nombre) return res.status(400).json({ error: 'Nombre obligatorio' });
    const doc = documento?.trim() || null;
    const limite = req.user.rol === 'admin' && limite_credito !== '' && limite_credito != null ? Number(limite_credito) : null;
    const { rows } = await query(
      `INSERT INTO clientes (tipo_documento, documento, nombre, telefono, email, direccion, limite_credito)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [inferirTipo(doc, tipo_documento), doc, nombre.trim(), telefono || null, email || null, direccion || null, limite]
    );
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { tipo_documento, documento, nombre, telefono, email, direccion, limite_credito } = req.body || {};
    const doc = documento?.trim() || null;
    const { rows } = await query(
      `UPDATE clientes SET tipo_documento = $1, documento = $2, nombre = COALESCE($3, nombre), telefono = $4, email = $5, direccion = $6
        WHERE id = $7 RETURNING *`,
      [inferirTipo(doc, tipo_documento), doc, nombre || null, telefono || null, email || null, direccion || null, req.params.id]
    );
    // Sólo el admin define el crédito (fiado)
    if (rows[0] && req.user.rol === 'admin' && 'limite_credito' in (req.body || {})) {
      const limite = limite_credito === '' || limite_credito == null ? null : Number(limite_credito);
      const r = await query('UPDATE clientes SET limite_credito = $1 WHERE id = $2 RETURNING *', [limite, req.params.id]);
      audit(req, 'limite_credito', 'cliente', req.params.id, { limite });
      return res.json(r.rows[0]);
    }
    if (!rows[0]) return res.status(404).json({ error: 'Cliente no encontrado' });
    res.json(rows[0]);
  } catch (err) { next(err); }
});

module.exports = router;
