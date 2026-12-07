const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { requireRole } = require('../middleware/auth');
const storage = require('../lib/storage');
const { imageUpload, nombreArchivo } = require('../lib/upload');
const { ajustarStock } = require('../lib/stock');
const { audit } = require('../lib/audit');

const conUrl = (p) => ({ ...p, imagen_url: p.imagen_key ? `/api/media/${p.imagen_key}` : null });
const UNIDADES = ['UND', 'KG', 'LT'];

// ---------- Categorías ----------
router.get('/categorias', async (req, res, next) => {
  try { res.json((await query('SELECT * FROM categorias ORDER BY nombre')).rows); } catch (err) { next(err); }
});

router.post('/categorias', requireRole('admin'), async (req, res, next) => {
  try {
    const { nombre } = req.body || {};
    if (!nombre) return res.status(400).json({ error: 'Nombre obligatorio' });
    const { rows } = await query('INSERT INTO categorias (nombre) VALUES ($1) RETURNING *', [nombre.trim()]);
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

// ---------- Productos (stock de la sucursal activa; "Todas" = suma) ----------
router.get('/', async (req, res, next) => {
  try {
    const { q, bajo_stock, barras } = req.query;
    const params = [req.sucursalId];
    let where = 'WHERE p.activo = TRUE';
    if (barras) {
      params.push(barras);
      where += ` AND (p.codigo_barras = $${params.length} OR p.codigo = $${params.length}
                 OR EXISTS (SELECT 1 FROM presentaciones x WHERE x.producto_id = p.id AND x.activo AND x.codigo_barras = $${params.length}))`;
    }
    if (q) { params.push(`%${q}%`); where += ` AND (p.nombre ILIKE $${params.length} OR p.codigo ILIKE $${params.length} OR p.codigo_barras ILIKE $${params.length})`; }
    if (bajo_stock === 'true') where += ' AND COALESCE(i.stock, 0) <= p.stock_minimo';
    const { rows } = await query(
      `SELECT p.*, c.nombre AS categoria, COALESCE(i.stock, 0) AS stock,
              COALESCE((SELECT json_agg(json_build_object('id', x.id, 'nombre', x.nombre, 'factor', x.factor, 'precio', x.precio, 'codigo_barras', x.codigo_barras) ORDER BY x.factor)
                          FROM presentaciones x WHERE x.producto_id = p.id AND x.activo), '[]') AS presentaciones
         FROM productos p
         LEFT JOIN categorias c ON c.id = p.categoria_id
         LEFT JOIN (SELECT producto_id, SUM(stock) AS stock FROM inventario
                     WHERE ($1::int IS NULL OR sucursal_id = $1) GROUP BY producto_id) i ON i.producto_id = p.id
         ${where} ORDER BY p.nombre`,
      params
    );
    res.json(rows.map(conUrl));
  } catch (err) { next(err); }
});

router.get('/:id/stock', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT s.id AS sucursal_id, s.nombre AS sucursal, COALESCE(i.stock, 0) AS stock
         FROM sucursales s LEFT JOIN inventario i ON i.sucursal_id = s.id AND i.producto_id = $1
        WHERE s.activo ORDER BY s.id`,
      [req.params.id]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

function validarUnidad(u) { return !u || UNIDADES.includes(u); }

router.post('/', requireRole('admin'), async (req, res, next) => {
  try {
    const { codigo, codigo_barras, nombre, categoria_id, unidad = 'UND', precio, costo, stock, stock_minimo } = req.body || {};
    if (!codigo || !nombre || precio == null || precio === '') return res.status(400).json({ error: 'Código, nombre y precio son obligatorios' });
    if (!validarUnidad(unidad)) return res.status(400).json({ error: 'Unidad inválida' });
    if (unidad === 'UND' && stock && !Number.isInteger(Number(stock))) return res.status(400).json({ error: 'El stock de productos por unidad debe ser entero' });
    const p = await withTransaction(async (c) => {
      const { rows } = await c.query(
        `INSERT INTO productos (codigo, codigo_barras, nombre, categoria_id, unidad, precio, costo, stock_minimo)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [codigo.trim(), codigo_barras?.trim() || null, nombre.trim(), categoria_id || null, unidad, precio, costo || 0, stock_minimo ?? 5]
      );
      await c.query('INSERT INTO inventario (producto_id, sucursal_id, stock) SELECT $1, id, 0 FROM sucursales', [rows[0].id]);
      if (Number(stock) > 0) {
        await ajustarStock(c, { productoId: rows[0].id, sucursalId: req.sucursalId || req.user.sucursal_id || 1, delta: Number(stock), motivo: 'Stock inicial', usuarioId: req.user.id });
      }
      return rows[0];
    });
    audit(req, 'crear_producto', 'producto', p.id, { codigo: p.codigo, precio: p.precio });
    res.status(201).json(conUrl(p));
  } catch (err) { next(err); }
});

router.put('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const { codigo, codigo_barras, nombre, categoria_id, unidad, precio, costo, stock_minimo } = req.body || {};
    if (!validarUnidad(unidad)) return res.status(400).json({ error: 'Unidad inválida' });
    const antes = (await query('SELECT precio, costo FROM productos WHERE id = $1', [req.params.id])).rows[0];
    if (!antes) return res.status(404).json({ error: 'Producto no encontrado' });
    const { rows } = await query(
      `UPDATE productos SET codigo = COALESCE($1, codigo), codigo_barras = $2, nombre = COALESCE($3, nombre), categoria_id = $4,
              unidad = COALESCE($5, unidad), precio = COALESCE($6, precio), costo = COALESCE($7, costo), stock_minimo = COALESCE($8, stock_minimo)
        WHERE id = $9 RETURNING *`,
      [codigo || null, codigo_barras?.trim() || null, nombre || null, categoria_id || null, unidad || null, precio ?? null, costo ?? null, stock_minimo ?? null, req.params.id]
    );
    const p = rows[0];
    if (antes.precio !== p.precio || antes.costo !== p.costo) {
      audit(req, 'cambio_precio', 'producto', p.id, { producto: p.nombre, precio: [antes.precio, p.precio], costo: [antes.costo, p.costo] });
    }
    res.json(conUrl(p));
  } catch (err) { next(err); }
});

// ---------- Presentaciones ----------
router.get('/:id/presentaciones', async (req, res, next) => {
  try { res.json((await query('SELECT * FROM presentaciones WHERE producto_id = $1 AND activo ORDER BY factor', [req.params.id])).rows); } catch (err) { next(err); }
});

router.post('/:id/presentaciones', requireRole('admin'), async (req, res, next) => {
  try {
    const { nombre, factor, precio, codigo_barras } = req.body || {};
    if (!nombre || !(Number(factor) > 0) || !(Number(precio) >= 0)) return res.status(400).json({ error: 'Nombre, factor (> 0) y precio son obligatorios' });
    const { rows } = await query(
      `INSERT INTO presentaciones (producto_id, nombre, factor, precio, codigo_barras) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [req.params.id, nombre.trim(), Number(factor), Number(precio), codigo_barras?.trim() || null]
    );
    audit(req, 'crear_presentacion', 'producto', req.params.id, { nombre, factor, precio });
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

router.put('/:id/presentaciones/:pid', requireRole('admin'), async (req, res, next) => {
  try {
    const { nombre, factor, precio, codigo_barras } = req.body || {};
    const { rows } = await query(
      `UPDATE presentaciones SET nombre = COALESCE($1, nombre), factor = COALESCE($2, factor), precio = COALESCE($3, precio), codigo_barras = $4
        WHERE id = $5 AND producto_id = $6 RETURNING *`,
      [nombre || null, factor ? Number(factor) : null, precio != null ? Number(precio) : null, codigo_barras?.trim() || null, req.params.pid, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Presentación no encontrada' });
    res.json(rows[0]);
  } catch (err) { next(err); }
});

router.delete('/:id/presentaciones/:pid', requireRole('admin'), async (req, res, next) => {
  try {
    await query('UPDATE presentaciones SET activo = FALSE, codigo_barras = NULL WHERE id = $1 AND producto_id = $2', [req.params.pid, req.params.id]);
    res.status(204).end();
  } catch (err) { next(err); }
});

// ---------- Imagen (Amazon S3 o disco local) ----------
router.post('/:id/imagen', requireRole('admin'), imageUpload, async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Adjunta una imagen' });
    const actual = await query('SELECT imagen_key FROM productos WHERE id = $1', [req.params.id]);
    if (!actual.rows[0]) return res.status(404).json({ error: 'Producto no encontrado' });
    const key = await storage.put(nombreArchivo('productos', req.file.mimetype), req.file.buffer, req.file.mimetype);
    const { rows } = await query('UPDATE productos SET imagen_key = $1 WHERE id = $2 RETURNING *', [key, req.params.id]);
    await storage.remove(actual.rows[0].imagen_key);
    res.json(conUrl(rows[0]));
  } catch (err) { next(err); }
});

router.delete('/:id/imagen', requireRole('admin'), async (req, res, next) => {
  try {
    const { rows } = await query('SELECT imagen_key FROM productos WHERE id = $1', [req.params.id]);
    await storage.remove(rows[0]?.imagen_key);
    await query('UPDATE productos SET imagen_key = NULL WHERE id = $1', [req.params.id]);
    res.status(204).end();
  } catch (err) { next(err); }
});

router.delete('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const { rows } = await query('UPDATE productos SET activo = FALSE, codigo_barras = NULL WHERE id = $1 RETURNING nombre', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Producto no encontrado' });
    audit(req, 'baja_producto', 'producto', req.params.id, { producto: rows[0].nombre });
    res.status(204).end();
  } catch (err) { next(err); }
});

module.exports = router;
