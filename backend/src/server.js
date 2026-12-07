const bcrypt = require('bcryptjs');
const app = require('./app');
const { pool, query } = require('./db');
const storage = require('./lib/storage');

// Espera a PostgreSQL y crea el administrador inicial si no existe
async function bootstrap() {
  for (let i = 1; i <= 30; i++) {
    try { await query('SELECT 1'); break; } catch {
      console.log(`[db] esperando a PostgreSQL (${i}/30)...`);
      await new Promise((r) => setTimeout(r, 2000));
      if (i === 30) throw new Error('No se pudo conectar a la base de datos');
    }
  }
  const { rows } = await query('SELECT COUNT(*)::int AS n FROM usuarios');
  if (rows[0].n === 0) {
    const email = (process.env.ADMIN_EMAIL || 'admin@mype.pe').toLowerCase();
    await query(
      `INSERT INTO usuarios (nombre, email, password_hash, rol, sucursal_id) VALUES ('Administrador', $1, $2, 'admin', 1)`,
      [email, await bcrypt.hash(process.env.ADMIN_PASSWORD || 'Admin123!', 10)]
    );
    console.log(`[init] usuario administrador creado: ${email}`);
  }
  console.log(`[init] almacenamiento de archivos: ${storage.backend}`);
}

const PORT = Number(process.env.PORT || 4000);
bootstrap()
  .then(() => {
    const server = app.listen(PORT, () => console.log(`[api] MYPE Cloud Manager v3 escuchando en :${PORT}`));
    const shutdown = () => { console.log('[api] cerrando...'); server.close(() => pool.end().then(() => process.exit(0))); };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  })
  .catch((err) => { console.error('[fatal]', err.message); process.exit(1); });
