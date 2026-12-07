const router = require('express').Router();
const { query } = require('../db');
const { getConfig } = require('../lib/config');

const TZ = process.env.TZ_NEGOCIO || 'America/Lima';
// $1 = zona horaria, $2 = sucursal (NULL = todas)
const SUC = '($2::int IS NULL OR v.sucursal_id = $2)';
const HOY = `(v.created_at AT TIME ZONE $1)::date = (NOW() AT TIME ZONE $1)::date`;
const MES = `date_trunc('month', v.created_at AT TIME ZONE $1) = date_trunc('month', NOW() AT TIME ZONE $1)`;

router.get('/', async (req, res, next) => {
  try {
    const p = [TZ, req.sucursalId];
    const diasVenc = (await getConfig()).dias_alerta_vencimiento;
    const [resumen, utilidad, diario, mensual, top, metodos, sucursales, alertas, extra] = await Promise.all([
      query(
        `SELECT COALESCE(SUM(total) FILTER (WHERE ${HOY}), 0) AS ventas_hoy,
                COALESCE(SUM(total) FILTER (WHERE (v.created_at AT TIME ZONE $1)::date = (NOW() AT TIME ZONE $1)::date - 1), 0) AS ventas_ayer, COUNT(*) FILTER (WHERE ${HOY})::int AS operaciones_hoy,
                COALESCE(SUM(total) FILTER (WHERE ${MES}), 0) AS ventas_mes, COUNT(*) FILTER (WHERE ${MES})::int AS operaciones_mes,
                ROUND(COALESCE(AVG(total) FILTER (WHERE ${MES}), 0), 2) AS ticket_promedio
           FROM ventas v WHERE v.estado = 'completada' AND ${SUC}`, p),
      query(
        `SELECT COALESCE(SUM(d.subtotal - d.costo_unitario * d.cantidad) FILTER (WHERE ${HOY}), 0) AS utilidad_hoy,
                COALESCE(SUM(d.subtotal - d.costo_unitario * d.cantidad) FILTER (WHERE ${MES}), 0) AS utilidad_mes,
                COALESCE(SUM(d.subtotal) FILTER (WHERE ${MES}), 0) AS ingresos_mes
           FROM venta_detalle d JOIN ventas v ON v.id = d.venta_id WHERE v.estado = 'completada' AND ${SUC}`, p),
      query(
        `SELECT to_char(d, 'YYYY-MM-DD') AS dia, COALESCE(SUM(v.total), 0) AS total,
                COALESCE((SELECT SUM(p.total) FROM ventas p WHERE p.estado = 'completada' AND ($2::int IS NULL OR p.sucursal_id = $2)
                           AND (p.created_at AT TIME ZONE $1)::date = d::date - 14), 0) AS anterior
           FROM generate_series(((NOW() AT TIME ZONE $1)::date - 13)::timestamp, (NOW() AT TIME ZONE $1)::date::timestamp, INTERVAL '1 day') d
           LEFT JOIN ventas v ON (v.created_at AT TIME ZONE $1)::date = d::date AND v.estado = 'completada' AND ${SUC}
          GROUP BY d ORDER BY d`, p),
      query(
        `SELECT to_char(m, 'YYYY-MM') AS mes, COALESCE(SUM(v.total), 0) AS total
           FROM generate_series(date_trunc('month', NOW() AT TIME ZONE $1) - INTERVAL '5 months', date_trunc('month', NOW() AT TIME ZONE $1), INTERVAL '1 month') m
           LEFT JOIN ventas v ON date_trunc('month', v.created_at AT TIME ZONE $1) = m AND v.estado = 'completada' AND ${SUC}
          GROUP BY m ORDER BY m`, p),
      query(
        `SELECT pr.nombre, SUM(d.cantidad * d.factor) AS unidades, SUM(d.subtotal) AS ingresos,
                SUM(d.subtotal - d.costo_unitario * d.cantidad) AS utilidad
           FROM venta_detalle d JOIN ventas v ON v.id = d.venta_id JOIN productos pr ON pr.id = d.producto_id
          WHERE v.estado = 'completada' AND v.created_at >= NOW() - INTERVAL '30 days' AND ${SUC} AND $1::text IS NOT NULL
          GROUP BY pr.nombre ORDER BY unidades DESC LIMIT 5`, p),
      query(
        `SELECT v.metodo_pago, COUNT(*)::int AS operaciones, SUM(v.total) AS total
           FROM ventas v WHERE v.estado = 'completada' AND ${MES} AND ${SUC} GROUP BY v.metodo_pago ORDER BY total DESC`, p),
      query(
        `SELECT s.nombre, COALESCE(SUM(v.total) FILTER (WHERE ${MES}), 0) AS ventas_mes
           FROM sucursales s LEFT JOIN ventas v ON v.sucursal_id = s.id AND v.estado = 'completada'
          WHERE s.activo AND $2::int IS NULL GROUP BY s.id ORDER BY s.id`, p),
      query(
        `SELECT COUNT(*) FILTER (WHERE i.stock <= pr.stock_minimo)::int AS bajo_stock, COUNT(DISTINCT pr.id)::int AS productos
           FROM productos pr JOIN inventario i ON i.producto_id = pr.id
          WHERE pr.activo AND ($1::int IS NULL OR i.sucursal_id = $1)`, [req.sucursalId]),
      query(
        `SELECT (SELECT COALESCE(SUM(saldo), 0) FROM ventas WHERE estado = 'completada' AND saldo > 0 AND ($1::int IS NULL OR sucursal_id = $1)) AS por_cobrar,
                (SELECT COUNT(DISTINCT cliente_id)::int FROM ventas WHERE estado = 'completada' AND saldo > 0 AND ($1::int IS NULL OR sucursal_id = $1)) AS deudores,
                (SELECT COUNT(*)::int FROM lotes WHERE cantidad_actual > 0 AND ($1::int IS NULL OR sucursal_id = $1)
                    AND vencimiento <= (NOW() AT TIME ZONE 'America/Lima')::date + $2::int) AS por_vencer`, [req.sucursalId, diasVenc]),
    ]);
    const u = utilidad.rows[0];
    res.json({
      resumen: {
        ...resumen.rows[0], ...u, ...alertas.rows[0], ...extra.rows[0],
        margen_mes: u.ingresos_mes > 0 ? Math.round((u.utilidad_mes / u.ingresos_mes) * 1000) / 10 : 0,
      },
      ventas_diarias: diario.rows,
      ventas_mensuales: mensual.rows,
      top_productos: top.rows,
      metodos_pago: metodos.rows,
      por_sucursal: sucursales.rows,
    });
  } catch (err) { next(err); }
});

module.exports = router;
