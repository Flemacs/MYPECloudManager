// Motor de precios: presentaciones, granel, promociones y descuento manual.
// Lo usan ventas, cotizaciones y la vista previa del POS, así el total es siempre el mismo.
const { httpError, round2, round3 } = require('./errors');

const hoyLima = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());

async function promocionesActivas(c) {
  const hoy = hoyLima();
  const { rows } = await c.query(
    `SELECT * FROM promociones WHERE activo AND (desde IS NULL OR desde <= $1) AND (hasta IS NULL OR hasta >= $1)`,
    [hoy]
  );
  return rows;
}

// Descuento que da una promoción a una línea
function descuentoPromo(promo, linea) {
  if (promo.tipo === 'porcentaje') return round2(linea.bruto * promo.valor / 100);
  // N x M: sólo para unidades enteras de la unidad base (no presentaciones ni granel)
  if (promo.tipo === 'nxm' && !linea.presentacion_id && Number.isInteger(linea.cantidad)) {
    const gratis = Math.floor(linea.cantidad / promo.lleva) * (promo.lleva - promo.paga);
    return round2(gratis * linea.precio_unitario);
  }
  return 0;
}

/**
 * items: [{ producto_id, presentacion_id?, cantidad }]
 * opciones: { descuento_porcentaje, rol, maxDescuentoVendedor }
 * Devuelve { lineas, subtotal_bruto, descuento_promociones, descuento_manual, descuento, total }
 */
async function calcular(c, items, { descuento_porcentaje = 0, rol = 'admin', maxDescuentoVendedor = 100 } = {}) {
  if (!Array.isArray(items) || items.length === 0) throw httpError(400, 'Agrega al menos un producto');
  const pct = Number(descuento_porcentaje || 0);
  if (!(pct >= 0 && pct <= 100)) throw httpError(400, 'Descuento inválido');
  if (rol !== 'admin' && pct > maxDescuentoVendedor) throw httpError(403, `Como vendedor puedes aplicar hasta ${maxDescuentoVendedor}% de descuento`);

  const promos = await promocionesActivas(c);
  const lineas = [];
  for (const it of items) {
    const cantidad = round3(it.cantidad);
    if (!it.producto_id || !(cantidad > 0)) throw httpError(400, 'Cantidad inválida');
    const p = (await c.query('SELECT * FROM productos WHERE id = $1 AND activo', [it.producto_id])).rows[0];
    if (!p) throw httpError(400, `Producto ${it.producto_id} no existe`);
    let pres = null;
    if (it.presentacion_id) {
      pres = (await c.query('SELECT * FROM presentaciones WHERE id = $1 AND producto_id = $2 AND activo', [it.presentacion_id, p.id])).rows[0];
      if (!pres) throw httpError(400, 'Presentación no válida');
    }
    const granel = !pres && p.unidad !== 'UND';
    if (!granel && !Number.isInteger(cantidad)) throw httpError(400, `"${p.nombre}" se vende por unidades enteras`);

    const factor = pres ? pres.factor : 1;
    const precio = pres ? pres.precio : p.precio;
    const linea = {
      producto_id: p.id, presentacion_id: pres?.id || null, codigo: p.codigo, categoria_id: p.categoria_id,
      descripcion: pres ? `${p.nombre} - ${pres.nombre}` : p.nombre,
      unidad: pres ? 'UND' : p.unidad, factor, cantidad, cantidad_base: round3(cantidad * factor),
      precio_unitario: precio, costo_unitario: round2(p.costo * factor), bruto: round2(precio * cantidad),
      descuento_promo: 0, promocion_id: null, promocion: null,
    };
    // Mejor promoción aplicable (del producto o de su categoría)
    for (const pr of promos.filter((x) => x.producto_id === p.id || (x.categoria_id && x.categoria_id === p.categoria_id))) {
      const d = descuentoPromo(pr, linea);
      if (d > linea.descuento_promo) { linea.descuento_promo = d; linea.promocion_id = pr.id; linea.promocion = pr.nombre; }
    }
    lineas.push(linea);
  }

  const neto = round2(lineas.reduce((s, l) => s + l.bruto - l.descuento_promo, 0));
  // Descuento manual: se reparte proporcionalmente entre las líneas (necesario para el comprobante SUNAT)
  const manual = round2(neto * pct / 100);
  let asignado = 0;
  lineas.forEach((l, i) => {
    const base = l.bruto - l.descuento_promo;
    const parte = i === lineas.length - 1 ? round2(manual - asignado) : round2(neto ? (manual * base) / neto : 0);
    asignado = round2(asignado + parte);
    l.descuento = round2(l.descuento_promo + parte);
    l.subtotal = round2(l.bruto - l.descuento);
  });
  const promoTotal = round2(lineas.reduce((s, l) => s + l.descuento_promo, 0));
  const total = round2(lineas.reduce((s, l) => s + l.subtotal, 0));
  return {
    lineas,
    subtotal_bruto: round2(lineas.reduce((s, l) => s + l.bruto, 0)),
    descuento_promociones: promoTotal,
    descuento_manual: manual,
    descuento: round2(promoTotal + manual),
    total,
  };
}

module.exports = { calcular, promocionesActivas };
