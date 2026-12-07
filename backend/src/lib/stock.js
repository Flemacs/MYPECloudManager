const { httpError, round3 } = require('./errors');

// Ajusta el stock (unidad base) de un producto en una sucursal y registra el movimiento (kardex).
// - delta > 0 entrada; delta < 0 salida. Admite decimales (granel).
// - Salidas consumen lotes por FEFO (primero en vencer, primero en salir).
// - Entradas con `lote` crean un lote con su fecha de vencimiento.
// Debe llamarse dentro de una transacción.
async function ajustarStock(c, { productoId, sucursalId, delta, motivo, usuarioId, ventaId = null, compraId = null, lote = null }) {
  delta = round3(delta);
  if (!delta) throw httpError(400, 'Cantidad inválida');
  await c.query('INSERT INTO inventario (producto_id, sucursal_id, stock) VALUES ($1, $2, 0) ON CONFLICT DO NOTHING', [productoId, sucursalId]);
  const { rows } = await c.query(
    `SELECT i.stock, p.nombre, p.codigo, p.stock_minimo, p.unidad
       FROM inventario i JOIN productos p ON p.id = i.producto_id
      WHERE i.producto_id = $1 AND i.sucursal_id = $2 FOR UPDATE OF i`,
    [productoId, sucursalId]
  );
  if (!rows[0]) throw httpError(404, `Producto ${productoId} no encontrado`);
  const p = rows[0];
  const antes = p.stock;
  const despues = round3(antes + delta);
  if (despues < 0) throw httpError(400, `Stock insuficiente de "${p.nombre}" (disponible: ${antes} ${p.unidad})`);

  await c.query('UPDATE inventario SET stock = $1 WHERE producto_id = $2 AND sucursal_id = $3', [despues, productoId, sucursalId]);
  await c.query(
    `INSERT INTO movimientos_inventario (producto_id, sucursal_id, tipo, cantidad, motivo, venta_id, compra_id, usuario_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [productoId, sucursalId, delta > 0 ? 'entrada' : 'salida', Math.abs(delta), motivo || null, ventaId, compraId, usuarioId]
  );

  if (delta > 0 && lote?.vencimiento) {
    await c.query(
      `INSERT INTO lotes (producto_id, sucursal_id, codigo, vencimiento, cantidad_inicial, cantidad_actual, compra_id)
       VALUES ($1, $2, $3, $4, $5, $5, $6)`,
      [productoId, sucursalId, lote.codigo || null, lote.vencimiento, delta, compraId]
    );
  } else if (delta < 0) {
    // FEFO: descuenta de los lotes que vencen primero
    let pendiente = -delta;
    const lotes = await c.query(
      `SELECT id, cantidad_actual FROM lotes WHERE producto_id = $1 AND sucursal_id = $2 AND cantidad_actual > 0
        ORDER BY vencimiento, id FOR UPDATE`,
      [productoId, sucursalId]
    );
    for (const l of lotes.rows) {
      if (pendiente <= 0) break;
      const usar = Math.min(pendiente, l.cantidad_actual);
      await c.query('UPDATE lotes SET cantidad_actual = cantidad_actual - $1 WHERE id = $2', [usar, l.id]);
      pendiente = round3(pendiente - usar);
    }
  }

  return {
    id: productoId, codigo: p.codigo, nombre: p.nombre, stock_minimo: p.stock_minimo, unidad: p.unidad,
    antes, stock: despues,
    cruzoMinimo: antes > p.stock_minimo && despues <= p.stock_minimo,
  };
}

module.exports = { ajustarStock };
