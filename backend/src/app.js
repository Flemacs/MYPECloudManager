// Aplicación Express (sin escuchar puerto): la usan server.js y las pruebas automáticas
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const os = require('os');
const { query } = require('./db');
const { requireAuth } = require('./middleware/auth');
const storage = require('./lib/storage');

const app = express();
// Detrás de Caddy + Nginx hay 2 proxies: así req.ip es la IP real del cliente
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 2));
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
app.use(cors({ origin: process.env.CORS_ORIGIN || true }));
app.use(express.json({ limit: '2mb' }));
if (process.env.NODE_ENV !== 'test') app.use(morgan(':date[iso] :remote-addr :method :url :status :response-time ms'));

app.get('/api/health', async (req, res) => {
  try {
    await query('SELECT 1');
    res.json({ status: 'ok', db: 'ok', storage: storage.backend, host: os.hostname(), uptime_s: Math.round(process.uptime()), version: '3.0.0' });
  } catch (err) {
    res.status(503).json({ status: 'error', db: 'down', error: err.message });
  }
});

// Públicas
app.use('/api/auth', require('./routes/auth'));
app.use('/api/media', require('./routes/media'));
app.use('/api/config', require('./routes/config'));

// Protegidas
const rutas = {
  usuarios: 'usuarios', productos: 'productos', inventario: 'inventario', clientes: 'clientes',
  proveedores: 'proveedores', compras: 'compras', cajas: 'cajas', ventas: 'ventas', dashboard: 'dashboard',
  reportes: 'reportes', consultas: 'consultas', creditos: 'creditos', promociones: 'promociones',
  cotizaciones: 'cotizaciones', auditoria: 'auditoria',
};
for (const [path, mod] of Object.entries(rutas)) app.use(`/api/${path}`, requireAuth, require(`./routes/${mod}`));

app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));

app.use((err, req, res, next) => {
  if (err.code === '23505') return res.status(409).json({ error: 'Ya existe un registro con ese valor (código, email o serie duplicado)' });
  if (err.code === '23503') return res.status(400).json({ error: 'Referencia inválida a otro registro' });
  if (err.code === '23514') return res.status(400).json({ error: 'Datos fuera de rango permitido' });
  if (err.code === '22P02' || err.code === '22007' || err.code === '22008') return res.status(400).json({ error: 'Formato de dato inválido' });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'La imagen supera 2 MB' });
  const status = err.status || 500;
  if (status >= 500) console.error('[error]', err);
  res.status(status).json({ error: status >= 500 ? 'Error interno del servidor' : err.message });
});

module.exports = app;
