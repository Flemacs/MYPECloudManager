// Configuración del negocio, sucursales y series de comprobantes
const router = require('express').Router();
const { query, withTransaction } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { getConfig, invalidateConfig } = require('../lib/config');
const storage = require('../lib/storage');
const { imageUpload, nombreArchivo } = require('../lib/upload');
const mailer = require('../lib/mailer');
const sunat = require('../lib/sunat');
const { audit } = require('../lib/audit');

const mediaUrl = (key) => (key ? `/api/media/${key}` : null);

// Público: marca del negocio para la pantalla de login y el tema
router.get('/public', async (req, res, next) => {
  try {
    const c = await getConfig();
    res.json({ nombre_negocio: c.nombre_negocio, color_primario: c.color_primario, logo_url: mediaUrl(c.logo_key) });
  } catch (err) { next(err); }
});

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const c = await getConfig();
    res.json({
      ...c, logo_url: mediaUrl(c.logo_key),
      integraciones: {
        almacenamiento: storage.backend,
        smtp: mailer.configured,
        facturacion_electronica: sunat.enabled,
        consulta_documentos: Boolean(process.env.DOCS_API_TOKEN),
      },
    });
  } catch (err) { next(err); }
});

router.put('/', requireRole('admin'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (b.color_primario && !/^#[0-9a-fA-F]{6}$/.test(b.color_primario)) return res.status(400).json({ error: 'Color inválido (formato #RRGGBB)' });
    if (b.ruc && !/^\d{11}$/.test(b.ruc)) return res.status(400).json({ error: 'El RUC debe tener 11 dígitos' });
    await query(
      `UPDATE configuracion SET
         nombre_negocio = COALESCE($1, nombre_negocio), razon_social = $2, ruc = $3, direccion = $4, telefono = $5,
         email = $6, color_primario = COALESCE($7, color_primario), mensaje_ticket = $8,
         igv_porcentaje = COALESCE($9, igv_porcentaje), alerta_email = $10, requiere_caja = COALESCE($11, requiere_caja),
         max_descuento_vendedor = COALESCE($12, max_descuento_vendedor), dias_alerta_vencimiento = COALESCE($13, dias_alerta_vencimiento),
         validez_cotizacion = COALESCE($14, validez_cotizacion)
       WHERE id = 1`,
      [b.nombre_negocio || null, b.razon_social || null, b.ruc || null, b.direccion || null, b.telefono || null,
       b.email || null, b.color_primario || null, b.mensaje_ticket || null, b.igv_porcentaje ?? null,
       b.alerta_email || null, b.requiere_caja ?? null,
       b.max_descuento_vendedor === '' || b.max_descuento_vendedor == null ? null : Number(b.max_descuento_vendedor),
       b.dias_alerta_vencimiento ? Number(b.dias_alerta_vencimiento) : null, b.validez_cotizacion ? Number(b.validez_cotizacion) : null]
    );
    invalidateConfig();
    audit(req, 'editar_configuracion', 'configuracion', 1);
    res.json(await getConfig());
  } catch (err) { next(err); }
});

router.post('/logo', requireRole('admin'), imageUpload, async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Adjunta una imagen' });
    const anterior = (await getConfig()).logo_key;
    const key = await storage.put(nombreArchivo('logos', req.file.mimetype), req.file.buffer, req.file.mimetype);
    await query('UPDATE configuracion SET logo_key = $1 WHERE id = 1', [key]);
    invalidateConfig();
    await storage.remove(anterior);
    res.json({ logo_url: mediaUrl(key) });
  } catch (err) { next(err); }
});

router.post('/probar-correo', requireRole('admin'), async (req, res, next) => {
  try {
    const c = await getConfig();
    const to = c.alerta_email || process.env.ALERT_EMAIL;
    if (!to) return res.status(400).json({ error: 'Configura primero el correo de alertas' });
    res.json(await mailer.send({ to, subject: `Prueba de correo - ${c.nombre_negocio}`, html: '<p>El envío de correos de MYPE Cloud Manager funciona correctamente ✅</p>' }));
  } catch (err) { next(err); }
});

// ---------- Sucursales ----------
router.get('/sucursales', async (req, res, next) => {
  try { res.json((await query('SELECT * FROM sucursales ORDER BY id')).rows); } catch (err) { next(err); }
});

router.post('/sucursales', requireRole('admin'), async (req, res, next) => {
  try {
    const { nombre, direccion, telefono } = req.body || {};
    if (!nombre) return res.status(400).json({ error: 'Nombre obligatorio' });
    const s = await withTransaction(async (c) => {
      const { rows } = await c.query('INSERT INTO sucursales (nombre, direccion, telefono) VALUES ($1, $2, $3) RETURNING *', [nombre, direccion || null, telefono || null]);
      await c.query('INSERT INTO inventario (producto_id, sucursal_id, stock) SELECT id, $1, 0 FROM productos ON CONFLICT DO NOTHING', [rows[0].id]);
      return rows[0];
    });
    res.status(201).json(s);
  } catch (err) { next(err); }
});

router.put('/sucursales/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const { nombre, direccion, telefono, activo } = req.body || {};
    const { rows } = await query(
      `UPDATE sucursales SET nombre = COALESCE($1, nombre), direccion = $2, telefono = $3, activo = COALESCE($4, activo)
        WHERE id = $5 RETURNING *`,
      [nombre || null, direccion || null, telefono || null, activo ?? null, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Sucursal no encontrada' });
    res.json(rows[0]);
  } catch (err) { next(err); }
});

// ---------- Series de comprobantes ----------
router.get('/series', async (req, res, next) => {
  try { res.json((await query('SELECT * FROM series ORDER BY tipo, serie')).rows); } catch (err) { next(err); }
});

router.put('/series/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const { serie, ultimo_numero } = req.body || {};
    if (serie && !/^[BF][A-Z0-9]{3}$/.test(serie)) return res.status(400).json({ error: 'Serie inválida: 4 caracteres, empieza con B (boleta) o F (factura)' });
    const { rows } = await query(
      'UPDATE series SET serie = COALESCE($1, serie), ultimo_numero = COALESCE($2, ultimo_numero) WHERE id = $3 RETURNING *',
      [serie || null, ultimo_numero ?? null, req.params.id]
    );
    res.json(rows[0]);
  } catch (err) { next(err); }
});

module.exports = router;
