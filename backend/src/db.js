const { Pool, types } = require('pg');

// NUMERIC (1700) -> number de JavaScript (montos y cantidades con decimales)
types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
// DATE (1082) -> texto 'YYYY-MM-DD' (evita desfases de zona horaria)
types.setTypeParser(1082, (v) => v);
// BIGINT (20) -> number (conteos)
types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));

const pool = new Pool({
  host: process.env.DB_HOST || 'db',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || 'mype',
  password: process.env.DB_PASSWORD || 'mype',
  database: process.env.DB_NAME || 'mype_db',
  max: Number(process.env.DB_POOL_MAX || 10),
});

pool.on('error', (err) => console.error('[db] error inesperado en el pool:', err.message));

const query = (text, params) => pool.query(text, params);

async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, withTransaction };
