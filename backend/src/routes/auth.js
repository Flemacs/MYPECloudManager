const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { query } = require('../db');
const { signToken, requireAuth } = require('../middleware/auth');
const { audit } = require('../lib/audit');

const publicUser = (u) => ({ id: u.id, nombre: u.nombre, email: u.email, rol: u.rol, sucursal_id: u.sucursal_id, sucursal: u.sucursal });
const msg = { error: 'Demasiados intentos de inicio de sesión. Espera 15 minutos e inténtalo de nuevo.' };

// Protección contra fuerza bruta: por IP+correo y por IP
const porCuenta = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_MAX_INTENTOS || 5),
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}|${String(req.body?.email || '').toLowerCase()}`,
  validate: false,
  handler: (req, res) => { audit(req, 'login_bloqueado', 'usuario', null, { email: req.body?.email }); res.status(429).json(msg); },
});
const porIp = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: 'draft-7', legacyHeaders: false, message: msg });

router.post('/login', porIp, porCuenta, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Email y contraseña son obligatorios' });
    const { rows } = await query(
      `SELECT u.*, s.nombre AS sucursal FROM usuarios u LEFT JOIN sucursales s ON s.id = u.sucursal_id
        WHERE u.email = $1 AND u.activo = TRUE`,
      [String(email).toLowerCase().trim()]
    );
    const user = rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      audit(req, 'login_fallido', 'usuario', user?.id, { email });
      return res.status(401).json({ error: 'Credenciales incorrectas' });
    }
    req.user = user;
    audit(req, 'login', 'usuario', user.id);
    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (err) { next(err); }
});

router.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

module.exports = router;
