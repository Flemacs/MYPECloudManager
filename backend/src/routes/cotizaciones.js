// Cotizaciones / proformas con PDF descargable
const router = require('express').Router();
const PDFDocument = require('pdfkit');
const { query, withTransaction } = require('../db');
const { sucursalRequerida } = require('../middleware/auth');
const { getConfig } = require('../lib/config');
const { calcular } = require('../lib/precios');
const storage = require('../lib/storage');
const { audit } = require('../lib/audit');

const SELECT = `SELECT q.*, c.nombre AS cliente, c.documento, c.tipo_documento, c.telefono AS cliente_telefono, c.direccion AS cliente_direccion,
                       u.nombre AS vendedor, s.nombre AS sucursal, s.direccion AS sucursal_direccion,
                       (q.created_at + (q.validez_dias || ' days')::interval) AS vence_at
                  FROM cotizaciones q LEFT JOIN clientes c ON c.id = q.cliente_id
                  JOIN usuarios u ON u.id = q.usuario_id JOIN sucursales s ON s.id = q.sucursal_id`;

async function detalle(id) {
  const q = (await query(`${SELECT} WHERE q.id = $1`, [id])).rows[0];
  if (!q) return null;
  const items = (await query(
    `SELECT d.*, p.codigo, p.unidad FROM cotizacion_detalle d JOIN productos p ON p.id = d.producto_id WHERE d.cotizacion_id = $1 ORDER BY d.id`, [id]
  )).rows;
  const vencida = q.estado === 'vigente' && new Date(q.vence_at) < new Date();
  return { ...q, items, vencida };
}

router.get('/', async (req, res, next) => {
  try {
    const params = [req.sucursalId];
    let extra = '';
    if (req.user.rol === 'vendedor') { params.push(req.user.id); extra = ` AND q.usuario_id = $${params.length}`; }
    const { rows } = await query(`${SELECT} WHERE ($1::int IS NULL OR q.sucursal_id = $1) ${extra} ORDER BY q.created_at DESC LIMIT 200`, params);
    res.json(rows.map((r) => ({ ...r, vencida: r.estado === 'vigente' && new Date(r.vence_at) < new Date() })));
  } catch (err) { next(err); }
});

router.get('/:id(\\d+)', async (req, res, next) => {
  try {
    const q = await detalle(req.params.id);
    if (!q) return res.status(404).json({ error: 'Cotización no encontrada' });
    res.json(q);
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const sucursalId = sucursalRequerida(req);
    const { cliente_id, items, descuento_porcentaje = 0, observacion, validez_dias } = req.body || {};
    const cfg = await getConfig();
    const id = await withTransaction(async (c) => {
      const calc = await calcular(c, items, { descuento_porcentaje, rol: req.user.rol, maxDescuentoVendedor: cfg.max_descuento_vendedor });
      const { rows } = await c.query(
        `INSERT INTO cotizaciones (sucursal_id, cliente_id, usuario_id, descuento, total, validez_dias, observacion)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [sucursalId, cliente_id || null, req.user.id, calc.descuento, calc.total, Number(validez_dias) || cfg.validez_cotizacion, observacion || null]
      );
      for (const l of calc.lineas) {
        await c.query(
          `INSERT INTO cotizacion_detalle (cotizacion_id, producto_id, presentacion_id, descripcion, cantidad, precio_unitario, descuento, subtotal)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [rows[0].id, l.producto_id, l.presentacion_id, l.descripcion, l.cantidad, l.precio_unitario, l.descuento, l.subtotal]
        );
      }
      return rows[0].id;
    });
    res.status(201).json(await detalle(id));
  } catch (err) { next(err); }
});

router.post('/:id(\\d+)/anular', async (req, res, next) => {
  try {
    const { rows } = await query(`UPDATE cotizaciones SET estado = 'anulada' WHERE id = $1 AND estado = 'vigente' RETURNING id`, [req.params.id]);
    if (!rows[0]) return res.status(400).json({ error: 'Sólo se pueden anular cotizaciones vigentes' });
    audit(req, 'anular_cotizacion', 'cotizacion', req.params.id);
    res.json(await detalle(req.params.id));
  } catch (err) { next(err); }
});

// ---------- PDF ----------
const S = (n) => `S/ ${Number(n).toFixed(2)}`;
const fmtFecha = (d) => new Date(d).toLocaleDateString('es-PE', { timeZone: 'America/Lima' });
const fmtCant = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(3));

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const ch of stream) chunks.push(ch);
  return Buffer.concat(chunks);
}

router.get('/:id(\\d+)/pdf', async (req, res, next) => {
  try {
    const q = await detalle(req.params.id);
    if (!q) return res.status(404).json({ error: 'Cotización no encontrada' });
    const cfg = await getConfig();
    const color = cfg.color_primario || '#1f6feb';
    let logo = null;
    if (cfg.logo_key && !cfg.logo_key.endsWith('.webp')) {
      const obj = await storage.get(cfg.logo_key).catch(() => null);
      if (obj) logo = await streamToBuffer(obj.stream).catch(() => null);
    }

    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Cotización N° ${q.id}`, Author: cfg.nombre_negocio } });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="cotizacion-${String(q.id).padStart(6, '0')}.pdf"`);
    doc.pipe(res);

    // Encabezado
    let x = 40;
    if (logo) { try { doc.image(logo, 40, 36, { fit: [70, 70] }); x = 120; } catch { /* logo inválido */ } }
    doc.fillColor('#111').fontSize(16).font('Helvetica-Bold').text(cfg.nombre_negocio, x, 40, { width: 280 });
    doc.font('Helvetica').fontSize(9).fillColor('#555');
    [cfg.razon_social, cfg.ruc && `RUC ${cfg.ruc}`, q.sucursal_direccion || cfg.direccion, cfg.telefono && `Tel. ${cfg.telefono}`, cfg.email]
      .filter(Boolean).forEach((l) => doc.text(l, x, doc.y, { width: 280 }));
    doc.roundedRect(400, 36, 155, 66, 6).lineWidth(1.5).strokeColor(color).stroke();
    doc.fillColor(color).font('Helvetica-Bold').fontSize(13).text('COTIZACIÓN', 400, 48, { width: 155, align: 'center' });
    doc.fillColor('#111').fontSize(12).text(`N° ${String(q.id).padStart(6, '0')}`, 400, 68, { width: 155, align: 'center' });

    // Datos
    doc.moveTo(40, 118).lineTo(555, 118).lineWidth(0.5).strokeColor('#ddd').stroke();
    doc.font('Helvetica').fontSize(9.5).fillColor('#111');
    const y0 = 128;
    doc.text(`Cliente: ${q.cliente || 'Cliente varios'}`, 40, y0);
    if (q.documento) doc.text(`${q.tipo_documento || 'Doc.'}: ${q.documento}`);
    if (q.cliente_direccion) doc.text(`Dirección: ${q.cliente_direccion}`);
    doc.text(`Fecha: ${fmtFecha(q.created_at)}`, 360, y0);
    doc.text(`Válida hasta: ${fmtFecha(q.vence_at)}`, 360);
    doc.text(`Atendido por: ${q.vendedor}`, 360);

    // Tabla
    let y = Math.max(doc.y, 175) + 10;
    const cols = [[40, 'Cant.', 45, 'left'], [85, 'Descripción', 250, 'left'], [335, 'P. unit.', 70, 'right'], [405, 'Desc.', 65, 'right'], [470, 'Importe', 85, 'right']];
    doc.rect(40, y, 515, 20).fill(color);
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(9);
    cols.forEach(([cx, t, w, a]) => doc.text(t, cx + 4, y + 6, { width: w - 8, align: a }));
    y += 24;
    doc.font('Helvetica').fillColor('#111');
    q.items.forEach((it, i) => {
      if (y > 720) { doc.addPage(); y = 50; }
      if (i % 2) doc.rect(40, y - 3, 515, 18).fill('#f5f7fa').fillColor('#111');
      const vals = [fmtCant(it.cantidad), it.descripcion, S(it.precio_unitario), it.descuento ? S(it.descuento) : '-', S(it.subtotal)];
      cols.forEach(([cx, , w, a], j) => doc.text(vals[j], cx + 4, y, { width: w - 8, align: a }));
      y += 18;
    });

    // Totales
    const igvPct = cfg.igv_porcentaje;
    const op = Math.round((q.total / (1 + igvPct / 100)) * 100) / 100;
    y += 8;
    doc.moveTo(330, y).lineTo(555, y).strokeColor('#ddd').stroke();
    y += 8;
    const fila = (l, v, bold) => { doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 9.5).text(l, 330, y, { width: 130 }).text(v, 460, y, { width: 95, align: 'right' }); y += bold ? 20 : 15; };
    if (q.descuento > 0) fila('Descuentos', `- ${S(q.descuento)}`);
    fila('Op. gravada', S(op));
    fila(`IGV (${igvPct}%)`, S(q.total - op));
    fila('TOTAL', S(q.total), true);

    if (q.observacion) { doc.font('Helvetica-Bold').fontSize(9).text('Observaciones:', 40, y + 10); doc.font('Helvetica').text(q.observacion, 40, doc.y, { width: 515 }); }
    doc.fontSize(8).fillColor('#888').text(
      'Documento referencial, no es comprobante de pago. Precios incluyen IGV y están sujetos a disponibilidad de stock.',
      40, 780, { width: 515, align: 'center' }
    );
    doc.end();
  } catch (err) { next(err); }
});

module.exports = router;
