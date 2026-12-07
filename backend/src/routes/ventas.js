const { validarRango } = require('../lib/rango');
const router = require('express').Router();
router.use(validarRango);
const { query, pool, withTransaction } = require('../db');
const { requireRole, sucursalRequerida } = require('../middleware/auth');
const { ajustarStock } = require('../lib/stock');
const { httpError, round2 } = require('../lib/errors');
const { getConfig } = require('../lib/config');
const { calcular } = require('../lib/precios');
const { audit } = require('../lib/audit');
const mailer = require('../lib/mailer');
const sunat = require('../lib/sunat');

const METODOS = ['efectivo', 'yape', 'plin', 'tarjeta', 'credito'];
const BOLETA_MONTO_IDENTIFICACION = 700; // SUNAT exige identificar al cliente desde S/ 700
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.get('/', async (req, res, next) => {
  try {
    const { desde, hasta, metodo } = req.query;
    const params = [req.sucursalId];
    const cond = ['($1::int IS NULL OR v.sucursal_id = $1)'];
    if (desde) { params.push(desde); cond.push(`v.created_at >= ($${params.length}::date::timestamp AT TIME ZONE 'America/Lima')`); }
    if (hasta) { params.push(hasta); cond.push(`v.created_at < (($${params.length}::date + 1)::timestamp AT TIME ZONE 'America/Lima')`); }
    if (metodo && METODOS.includes(metodo)) { params.push(metodo); cond.push(`v.metodo_pago = $${params.length}`); }
    if (req.user.rol === 'vendedor') { params.push(req.user.id); cond.push(`v.usuario_id = $${params.length}`); }
    const { rows } = await query(
      `SELECT v.*, c.nombre AS cliente, c.telefono AS cliente_telefono, u.nombre AS vendedor, s.nombre AS sucursal,
              cp.tipo AS comp_tipo, cp.serie AS comp_serie, cp.numero AS comp_numero, cp.estado AS comp_estado,
              nc.serie AS nc_serie, nc.numero AS nc_numero
         FROM ventas v
         LEFT JOIN clientes c ON c.id = v.cliente_id
         JOIN usuarios u ON u.id = v.usuario_id
         JOIN sucursales s ON s.id = v.sucursal_id
         LEFT JOIN comprobantes cp ON cp.venta_id = v.id
         LEFT JOIN notas_credito nc ON nc.venta_id = v.id
        WHERE ${cond.join(' AND ')} ORDER BY v.created_at DESC LIMIT 300`,
      params
    );
    res.json(rows);
  } catch (err) { next(err); }
});

async function detalleVenta(id) {
  const { rows } = await query(
    `SELECT v.*, c.nombre AS cliente, c.documento, c.tipo_documento, c.telefono AS cliente_telefono, c.direccion AS cliente_direccion,
            u.nombre AS vendedor, s.nombre AS sucursal, s.direccion AS sucursal_direccion
       FROM ventas v LEFT JOIN clientes c ON c.id = v.cliente_id JOIN usuarios u ON u.id = v.usuario_id
       JOIN sucursales s ON s.id = v.sucursal_id WHERE v.id = $1`,
    [id]
  );
  if (!rows[0]) return null;
  const [det, comp, nc, pagos] = await Promise.all([
    query(`SELECT d.*, p.codigo, p.unidad, pr.nombre AS promocion FROM venta_detalle d JOIN productos p ON p.id = d.producto_id
            LEFT JOIN promociones pr ON pr.id = d.promocion_id WHERE d.venta_id = $1 ORDER BY d.id`, [id]),
    query('SELECT * FROM comprobantes WHERE venta_id = $1', [id]),
    query('SELECT * FROM notas_credito WHERE venta_id = $1', [id]),
    query(`SELECT pc.*, u.nombre AS usuario FROM pagos_credito pc JOIN usuarios u ON u.id = pc.usuario_id WHERE pc.venta_id = $1 ORDER BY pc.id`, [id]),
  ]);
  // Compatibilidad: "producto" = descripción de la línea
  return { ...rows[0], items: det.rows.map((d) => ({ ...d, producto: d.descripcion })), comprobante: comp.rows[0] || null, nota_credito: nc.rows[0] || null, pagos: pagos.rows };
}

router.get('/:id(\\d+)', async (req, res, next) => {
  try {
    const v = await detalleVenta(req.params.id);
    if (!v) return res.status(404).json({ error: 'Venta no encontrada' });
    if (req.user.rol === 'vendedor' && v.usuario_id !== req.user.id) return res.status(403).json({ error: 'No tienes permisos para ver esta venta' });
    res.json(v);
  } catch (err) { next(err); }
});

// Vista previa de precios (promociones y descuentos) para el POS
router.post('/calcular', async (req, res, next) => {
  try {
    const cfg = await getConfig();
    const r = await calcular(pool, req.body?.items, { descuento_porcentaje: req.body?.descuento_porcentaje, rol: req.user.rol, maxDescuentoVendedor: cfg.max_descuento_vendedor });
    res.json(r);
  } catch (err) { next(err); }
});

// Registrar venta (también sincroniza ventas hechas sin conexión: client_uuid hace la operación idempotente)
router.post('/', async (req, res, next) => {
  try {
    const sucursalId = sucursalRequerida(req);
    const b = req.body || {};
    const { cliente_id, items, metodo_pago = 'efectivo', monto_recibido, comprobante = 'ticket', descuento_porcentaje = 0, cotizacion_id } = b;
    if (!METODOS.includes(metodo_pago)) return res.status(400).json({ error: 'Método de pago inválido' });
    if (!['ticket', 'boleta', 'factura'].includes(comprobante)) return res.status(400).json({ error: 'Tipo de comprobante inválido' });
    const clientUuid = b.client_uuid && UUID_RE.test(b.client_uuid) ? b.client_uuid : null;

    // Idempotencia: si ya se registró esta venta offline, devolverla
    if (clientUuid) {
      const ex = await query('SELECT id FROM ventas WHERE client_uuid = $1', [clientUuid]);
      if (ex.rows[0]) return res.status(200).json({ ...(await detalleVenta(ex.rows[0].id)), duplicada: true });
    }
    // Fecha original de una venta offline (máx. 72 h atrás)
    let creadoAt = null;
    if (b.creado_offline_at) {
      const d = new Date(b.creado_offline_at);
      if (!isNaN(d) && d <= new Date() && Date.now() - d.getTime() < 72 * 3600 * 1000) creadoAt = d;
    }

    const cfg = await getConfig();
    const igvPct = cfg.igv_porcentaje;

    const resultado = await withTransaction(async (c) => {
      const caja = (await c.query(`SELECT id FROM cajas WHERE usuario_id = $1 AND sucursal_id = $2 AND estado = 'abierta'`, [req.user.id, sucursalId])).rows[0];
      if (cfg.requiere_caja && !caja) throw httpError(400, 'Debes abrir caja antes de registrar ventas');

      let cliente = null;
      if (cliente_id) {
        cliente = (await c.query('SELECT * FROM clientes WHERE id = $1 FOR UPDATE', [cliente_id])).rows[0];
        if (!cliente) throw httpError(400, 'Cliente no existe');
      }

      const calc = await calcular(c, items, { descuento_porcentaje, rol: req.user.rol, maxDescuentoVendedor: cfg.max_descuento_vendedor });
      const total = calc.total;

      // Fiado (venta al crédito)
      if (metodo_pago === 'credito') {
        if (!cliente || cliente.nombre === 'Cliente varios') throw httpError(400, 'Para vender al fiado selecciona un cliente');
        if (cliente.limite_credito == null) throw httpError(400, `"${cliente.nombre}" no tiene crédito habilitado (configúralo en Clientes)`);
        if (comprobante === 'factura') throw httpError(400, 'Las ventas al fiado se emiten con ticket o boleta');
        if (cliente.limite_credito > 0) {
          const deuda = (await c.query(`SELECT COALESCE(SUM(saldo), 0) AS d FROM ventas WHERE cliente_id = $1 AND estado = 'completada'`, [cliente.id])).rows[0].d;
          if (deuda + total > cliente.limite_credito) {
            throw httpError(400, `Supera el límite de crédito de ${cliente.nombre}: debe S/ ${deuda.toFixed(2)}, límite S/ ${cliente.limite_credito.toFixed(2)}`);
          }
        }
      }

      const v = await c.query(
        `INSERT INTO ventas (client_uuid, sucursal_id, caja_id, cliente_id, usuario_id, metodo_pago, descuento, total, saldo, offline, cotizacion_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, COALESCE($12, NOW())) RETURNING id`,
        [clientUuid, sucursalId, caja?.id || null, cliente_id || null, req.user.id, metodo_pago, calc.descuento, total,
         metodo_pago === 'credito' ? total : 0, Boolean(clientUuid), cotizacion_id || null, creadoAt]
      );
      const ventaId = v.rows[0].id;
      const alertas = [];

      // Stock: agrupa por producto (varias presentaciones del mismo producto) y bloquea en orden
      const porProducto = new Map();
      for (const l of calc.lineas) porProducto.set(l.producto_id, (porProducto.get(l.producto_id) || 0) + l.cantidad_base);
      for (const l of calc.lineas) {
        await c.query(
          `INSERT INTO venta_detalle (venta_id, producto_id, presentacion_id, descripcion, factor, cantidad, precio_unitario, costo_unitario, descuento, promocion_id, subtotal)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [ventaId, l.producto_id, l.presentacion_id, l.descripcion, l.factor, l.cantidad, l.precio_unitario, l.costo_unitario, l.descuento, l.promocion_id, l.subtotal]
        );
      }
      for (const [productoId, qty] of [...porProducto.entries()].sort((a, b) => a[0] - b[0])) {
        const r = await ajustarStock(c, { productoId, sucursalId, delta: -qty, motivo: `Venta #${ventaId}`, usuarioId: req.user.id, ventaId });
        if (r.cruzoMinimo) alertas.push(r);
      }

      // Pago en efectivo: vuelto
      let recibido = null, vuelto = null;
      if (metodo_pago === 'efectivo' && monto_recibido != null && monto_recibido !== '') {
        recibido = round2(monto_recibido);
        if (recibido < total) throw httpError(400, `El monto recibido (S/ ${recibido.toFixed(2)}) es menor al total (S/ ${total.toFixed(2)})`);
        vuelto = round2(recibido - total);
        await c.query('UPDATE ventas SET monto_recibido = $1, vuelto = $2 WHERE id = $3', [recibido, vuelto, ventaId]);
      }

      // Comprobante electrónico
      let comp = null;
      if (comprobante !== 'ticket') {
        if (comprobante === 'factura' && !(cliente?.documento?.length === 11)) throw httpError(400, 'La factura requiere un cliente con RUC (11 dígitos)');
        if (comprobante === 'boleta' && total >= BOLETA_MONTO_IDENTIFICACION && !cliente?.documento) {
          throw httpError(400, `Boletas desde S/ ${BOLETA_MONTO_IDENTIFICACION} requieren identificar al cliente (DNI)`);
        }
        const serie = (await c.query('SELECT * FROM series WHERE tipo = $1 ORDER BY id LIMIT 1 FOR UPDATE', [comprobante])).rows[0];
        if (!serie) throw httpError(400, `No hay serie configurada para ${comprobante}`);
        const numero = serie.ultimo_numero + 1;
        await c.query('UPDATE series SET ultimo_numero = $1 WHERE id = $2', [numero, serie.id]);
        const { op_gravada, igv } = sunat.desglosarIGV(total, igvPct);
        comp = (await c.query(
          `INSERT INTO comprobantes (venta_id, tipo, serie, numero, cliente_tipo_doc, cliente_doc, cliente_nombre, op_gravada, igv, total)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
          [ventaId, comprobante, serie.serie, numero, cliente?.tipo_documento || null, cliente?.documento || null,
           cliente?.nombre || 'CLIENTES VARIOS', op_gravada, igv, total]
        )).rows[0];
        comp.cliente_direccion = cliente?.direccion;
      }

      if (cotizacion_id) {
        await c.query(`UPDATE cotizaciones SET estado = 'convertida', venta_id = $1 WHERE id = $2 AND estado = 'vigente'`, [ventaId, cotizacion_id]);
      }
      return { ventaId, alertas, comp, lineas: calc.lineas };
    });

    if (resultado.comp) {
      const r = await sunat.enviar(resultado.comp, resultado.lineas, igvPct);
      await query('UPDATE comprobantes SET estado = $1, enlace_pdf = $2, respuesta = $3 WHERE id = $4', [r.estado, r.enlace_pdf, r.respuesta, resultado.comp.id]);
    }
    if (resultado.alertas.length) {
      const suc = (await query('SELECT nombre FROM sucursales WHERE id = $1', [sucursalId])).rows[0]?.nombre;
      mailer.alertaStockBajo(resultado.alertas, suc);
    }
    if (Number(descuento_porcentaje) > 0) audit(req, 'venta_con_descuento', 'venta', resultado.ventaId, { porcentaje: Number(descuento_porcentaje) });
    res.status(201).json(await detalleVenta(resultado.ventaId));
  } catch (err) {
    if (err.code === '23505' && String(err.constraint).includes('client_uuid')) {
      const ex = await query('SELECT id FROM ventas WHERE client_uuid = $1', [req.body.client_uuid]).catch(() => ({ rows: [] }));
      if (ex.rows[0]) return res.status(200).json({ ...(await detalleVenta(ex.rows[0].id)), duplicada: true });
    }
    next(err);
  }
});

router.post('/:id(\\d+)/comprobante/reenviar', requireRole('admin'), async (req, res, next) => {
  try {
    const v = await detalleVenta(req.params.id);
    if (!v?.comprobante) return res.status(404).json({ error: 'La venta no tiene comprobante electrónico' });
    if (v.comprobante.estado === 'aceptado') return res.status(400).json({ error: 'El comprobante ya fue aceptado' });
    const cfg = await getConfig();
    const r = await sunat.enviar({ ...v.comprobante, cliente_direccion: v.cliente_direccion }, v.items, cfg.igv_porcentaje);
    await query('UPDATE comprobantes SET estado = $1, enlace_pdf = $2, respuesta = $3 WHERE id = $4', [r.estado, r.enlace_pdf, r.respuesta, v.comprobante.id]);
    audit(req, 'reenviar_comprobante', 'venta', req.params.id, { estado: r.estado });
    res.json(await detalleVenta(req.params.id));
  } catch (err) { next(err); }
});

// Anular venta (admin): devuelve stock y, si tiene boleta/factura válida, emite NOTA DE CRÉDITO
router.post('/:id(\\d+)/anular', requireRole('admin'), async (req, res, next) => {
  try {
    const motivo = String(req.body?.motivo || 'Anulación de la operación').slice(0, 200);
    const cfg = await getConfig();
    const nc = await withTransaction(async (c) => {
      const { rows } = await c.query('SELECT * FROM ventas WHERE id = $1 FOR UPDATE', [req.params.id]);
      const venta = rows[0];
      if (!venta) throw httpError(404, 'Venta no encontrada');
      if (venta.estado === 'anulada') throw httpError(400, 'La venta ya está anulada');
      const abonos = (await c.query('SELECT COUNT(*)::int AS n FROM pagos_credito WHERE venta_id = $1', [venta.id])).rows[0].n;
      if (abonos > 0) throw httpError(400, 'La venta al fiado ya tiene abonos: devuelve el dinero y registra un ajuste antes de anular');

      const det = await c.query('SELECT producto_id, SUM(cantidad * factor) AS qty FROM venta_detalle WHERE venta_id = $1 GROUP BY producto_id ORDER BY producto_id', [venta.id]);
      for (const d of det.rows) {
        await ajustarStock(c, { productoId: d.producto_id, sucursalId: venta.sucursal_id, delta: d.qty, motivo: `Anulación venta #${venta.id}`, usuarioId: req.user.id, ventaId: venta.id });
      }
      await c.query(`UPDATE ventas SET estado = 'anulada', saldo = 0 WHERE id = $1`, [venta.id]);

      // Nota de crédito si el comprobante es válido ante SUNAT (o en modo demostración)
      const comp = (await c.query('SELECT * FROM comprobantes WHERE venta_id = $1', [venta.id])).rows[0];
      if (!comp || ['rechazado', 'error'].includes(comp.estado)) return null;
      const tipoSerie = comp.tipo === 'factura' ? 'nc_factura' : 'nc_boleta';
      const serie = (await c.query('SELECT * FROM series WHERE tipo = $1 ORDER BY id LIMIT 1 FOR UPDATE', [tipoSerie])).rows[0];
      if (!serie) throw httpError(400, 'Configura la serie de notas de crédito');
      const numero = serie.ultimo_numero + 1;
      await c.query('UPDATE series SET ultimo_numero = $1 WHERE id = $2', [numero, serie.id]);
      const n = (await c.query(
        `INSERT INTO notas_credito (venta_id, comprobante_id, serie, numero, motivo, op_gravada, igv, total, usuario_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [venta.id, comp.id, serie.serie, numero, motivo, comp.op_gravada, comp.igv, comp.total, req.user.id]
      )).rows[0];
      return { nc: n, comp };
    });

    if (nc) {
      const v = await detalleVenta(req.params.id);
      const r = await sunat.enviarNotaCredito(nc.nc, { ...nc.comp, cliente_direccion: v.cliente_direccion }, v.items, cfg.igv_porcentaje);
      await query('UPDATE notas_credito SET estado = $1, enlace_pdf = $2, respuesta = $3 WHERE id = $4', [r.estado, r.enlace_pdf, r.respuesta, nc.nc.id]);
    }
    audit(req, 'anular_venta', 'venta', req.params.id, { motivo, nota_credito: nc ? `${nc.nc.serie}-${nc.nc.numero}` : null });
    res.json(await detalleVenta(req.params.id));
  } catch (err) { next(err); }
});

// Reenviar nota de crédito
router.post('/:id(\\d+)/nota-credito/reenviar', requireRole('admin'), async (req, res, next) => {
  try {
    const v = await detalleVenta(req.params.id);
    if (!v?.nota_credito) return res.status(404).json({ error: 'La venta no tiene nota de crédito' });
    if (v.nota_credito.estado === 'aceptado') return res.status(400).json({ error: 'La nota de crédito ya fue aceptada' });
    const cfg = await getConfig();
    const r = await sunat.enviarNotaCredito(v.nota_credito, { ...v.comprobante, cliente_direccion: v.cliente_direccion }, v.items, cfg.igv_porcentaje);
    await query('UPDATE notas_credito SET estado = $1, enlace_pdf = $2, respuesta = $3 WHERE id = $4', [r.estado, r.enlace_pdf, r.respuesta, v.nota_credito.id]);
    res.json(await detalleVenta(req.params.id));
  } catch (err) { next(err); }
});

module.exports = router;
module.exports.detalleVenta = detalleVenta;
