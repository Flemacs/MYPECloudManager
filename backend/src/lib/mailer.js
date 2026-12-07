// Envío de correos por SMTP: Amazon SES (SMTP), Gmail, Oracle Email Delivery, etc.
const nodemailer = require('nodemailer');
const { getConfig } = require('./config');

const configured = Boolean(process.env.SMTP_HOST);
const transporter = configured
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    })
  : null;

async function send({ to, subject, html }) {
  if (!transporter) {
    console.log(`[mail] SMTP no configurado. Se habría enviado "${subject}" a ${to}`);
    return { sent: false, reason: 'SMTP no configurado' };
  }
  await transporter.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject, html });
  console.log(`[mail] enviado "${subject}" a ${to}`);
  return { sent: true };
}

// Alerta de stock bajo (no bloquea la operación que la dispara)
async function alertaStockBajo(productos, sucursal) {
  try {
    const cfg = await getConfig();
    const to = cfg.alerta_email || process.env.ALERT_EMAIL;
    if (!to || productos.length === 0) return { sent: false, reason: 'Sin destinatario configurado' };
    const filas = productos
      .map((p) => `<tr><td>${p.codigo}</td><td>${p.nombre}</td><td style="color:#c62f2f;text-align:right"><b>${p.stock}</b></td><td style="text-align:right">${p.stock_minimo}</td></tr>`)
      .join('');
    return await send({
      to,
      subject: `⚠️ Stock bajo en ${cfg.nombre_negocio} - ${sucursal || ''} (${productos.length} producto/s)`,
      html: `<h2>${cfg.nombre_negocio}</h2><p>Los siguientes productos están en o por debajo del stock mínimo${sucursal ? ` en <b>${sucursal}</b>` : ''}:</p>
             <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;font-family:sans-serif">
             <tr style="background:#eee"><th>Código</th><th>Producto</th><th>Stock</th><th>Mínimo</th></tr>${filas}</table>
             <p style="color:#888">Enviado automáticamente por MYPE Cloud Manager.</p>`,
    });
  } catch (err) {
    console.error('[mail] error enviando alerta:', err.message);
    return { sent: false, reason: err.message };
  }
}

async function alertaVencimientos(lotes) {
  try {
    const cfg = await getConfig();
    const to = cfg.alerta_email || process.env.ALERT_EMAIL;
    if (!to || !lotes.length) return { sent: false, reason: 'Sin destinatario configurado' };
    const filas = lotes.map((l) => `<tr><td>${l.producto}</td><td>${l.codigo || '-'}</td><td>${l.sucursal}</td><td style="text-align:right">${l.cantidad_actual}</td><td style="color:${l.dias < 0 ? '#c62f2f' : '#b25e00'}"><b>${l.vencimiento}</b> (${l.dias < 0 ? 'vencido' : `${l.dias} días`})</td></tr>`).join('');
    return await send({
      to,
      subject: `⏰ Productos por vencer en ${cfg.nombre_negocio} (${lotes.length} lote/s)`,
      html: `<h2>${cfg.nombre_negocio}</h2><p>Lotes próximos a vencer o vencidos:</p>
             <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;font-family:sans-serif">
             <tr style="background:#eee"><th>Producto</th><th>Lote</th><th>Sucursal</th><th>Cantidad</th><th>Vence</th></tr>${filas}</table>`,
    });
  } catch (err) {
    console.error('[mail] error enviando alerta de vencimientos:', err.message);
    return { sent: false, reason: err.message };
  }
}

module.exports = { send, alertaStockBajo, alertaVencimientos, configured };
