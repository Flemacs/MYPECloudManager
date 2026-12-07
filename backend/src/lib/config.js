const { query } = require('../db');

// Caché corta de la configuración del negocio (se lee en cada venta)
let cache = null;
let cachedAt = 0;

async function getConfig() {
  if (cache && Date.now() - cachedAt < 10_000) return cache;
  const { rows } = await query('SELECT * FROM configuracion WHERE id = 1');
  cache = rows[0];
  cachedAt = Date.now();
  return cache;
}

const invalidateConfig = () => { cache = null; };

module.exports = { getConfig, invalidateConfig };
