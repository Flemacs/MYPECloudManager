// Registro de auditoría: quién hizo qué, cuándo y desde dónde.
const { query } = require('../db');

async function audit(req, accion, entidad = null, entidadId = null, detalle = null) {
  try {
    await query(
      `INSERT INTO auditoria (usuario_id, usuario_nombre, accion, entidad, entidad_id, detalle, ip)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [req.user?.id || null, req.user?.nombre || detalle?.email || null, accion, entidad,
       entidadId == null ? null : String(entidadId), detalle ? JSON.stringify(detalle) : null, req.ip || null]
    );
  } catch (err) {
    console.error('[audit] no se pudo registrar:', err.message); // nunca bloquea la operación
  }
}

module.exports = { audit };
