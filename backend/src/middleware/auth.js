const jwt = require('jsonwebtoken');
const { httpError } = require('../lib/errors');

const JWT_SECRET = process.env.JWT_SECRET || 'cambia-este-secreto';

function signToken(user) {
  return jwt.sign(
    { id: user.id, nombre: user.nombre, email: user.email, rol: user.rol, sucursal_id: user.sucursal_id },
    JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES || '8h' }
  );
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Token requerido' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
  // Sucursal de trabajo: el vendedor usa la suya; el admin puede elegir (o "all" para reportes consolidados)
  const h = req.headers['x-sucursal-id'];
  if (req.user.rol === 'admin' && h === 'all') req.sucursalId = null;
  else if (req.user.rol === 'admin' && /^\d+$/.test(h || '')) req.sucursalId = Number(h);
  else req.sucursalId = req.user.sucursal_id || 1;
  next();
}

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.rol)) {
    return res.status(403).json({ error: 'No tienes permisos para esta acción' });
  }
  next();
};

// Para operaciones que modifican stock/caja se necesita una sucursal concreta
function sucursalRequerida(req) {
  if (!req.sucursalId) throw httpError(400, 'Selecciona una sucursal específica (no "Todas") para esta operación');
  return req.sucursalId;
}

module.exports = { signToken, requireAuth, requireRole, sucursalRequerida };
