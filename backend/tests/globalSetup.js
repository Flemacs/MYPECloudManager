// Prepara una base de datos de pruebas limpia: borra el esquema, carga init.sql y crea el admin.
// Variables: DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME (usa una BD exclusiva para pruebas).
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const bcrypt = require('bcryptjs');

module.exports = async () => {
  process.env.NODE_ENV = 'test';
  const c = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'mype',
    password: process.env.DB_PASSWORD || 'mype',
    database: process.env.DB_NAME || 'mype_test',
  });
  await c.connect();
  if (!/test/i.test(c.database) && process.env.ALLOW_RESET_DB !== '1') {
    await c.end();
    throw new Error(`Por seguridad las pruebas sólo borran bases cuyo nombre contenga "test" (actual: ${c.database})`);
  }
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'init.sql'), 'utf8'));
  await c.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol, sucursal_id) VALUES ('Administrador', 'admin@mype.pe', $1, 'admin', 1)`,
    [await bcrypt.hash('Admin123!', 4)]
  );
  await c.end();
};
