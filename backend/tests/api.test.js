// Pruebas de integración de la API (Jest + Supertest) contra PostgreSQL real.
// Ejecutar:  DB_NAME=mype_test npm test
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.UPLOADS_DIR = require('os').tmpdir() + '/mype-test-uploads';

const request = require('supertest');
const crypto = require('crypto');
const app = require('../src/app');
const { pool, query } = require('../src/db');

let admin; let vendedor;
const auth = (t, suc = '1') => ({ Authorization: `Bearer ${t}`, 'X-Sucursal-Id': suc });
const prodId = async (codigo) => (await query('SELECT id FROM productos WHERE codigo = $1', [codigo])).rows[0].id;
const stock = async (codigo, suc = 1) => (await query(
  'SELECT i.stock FROM inventario i JOIN productos p ON p.id = i.producto_id WHERE p.codigo = $1 AND i.sucursal_id = $2', [codigo, suc])).rows[0].stock;
const vender = (body, t = admin) => request(app).post('/api/ventas').set(auth(t)).send(body);

beforeAll(async () => {
  const r = await request(app).post('/api/auth/login').send({ email: 'admin@mype.pe', password: 'Admin123!' });
  admin = r.body.token;
  await request(app).post('/api/usuarios').set(auth(admin)).send({ nombre: 'Ana', email: 'ana@mype.pe', password: 'ana123', rol: 'vendedor', sucursal_id: 1 });
  vendedor = (await request(app).post('/api/auth/login').send({ email: 'ana@mype.pe', password: 'ana123' })).body.token;
});
afterAll(() => pool.end());

describe('Salud y autenticación', () => {
  test('health check', async () => {
    const r = await request(app).get('/api/health');
    expect(r.status).toBe(200);
    expect(r.body.db).toBe('ok');
  });

  test('credenciales incorrectas y token requerido', async () => {
    expect((await request(app).post('/api/auth/login').send({ email: 'admin@mype.pe', password: 'x' })).status).toBe(401);
    expect((await request(app).get('/api/productos')).status).toBe(401);
  });

  test('bloquea el login tras varios intentos fallidos (fuerza bruta)', async () => {
    const intentos = [];
    for (let i = 0; i < 6; i++) intentos.push((await request(app).post('/api/auth/login').send({ email: 'victima@mype.pe', password: 'x' })).status);
    expect(intentos.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(intentos[5]).toBe(429);
  });

  test('el vendedor no accede a rutas de administrador', async () => {
    expect((await request(app).get('/api/usuarios').set(auth(vendedor))).status).toBe(403);
    expect((await request(app).get('/api/auditoria').set(auth(vendedor))).status).toBe(403);
  });
});

describe('Caja y ventas', () => {
  test('exige caja abierta para vender', async () => {
    const r = await vender({ items: [{ producto_id: await prodId('ABR-001'), cantidad: 1 }] });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/abrir caja/);
  });

  test('abre caja y vende en efectivo con vuelto', async () => {
    expect((await request(app).post('/api/cajas/abrir').set(auth(admin)).send({ monto_apertura: 100 })).status).toBe(201);
    const antes = await stock('ABR-001');
    const r = await vender({ items: [{ producto_id: await prodId('ABR-001'), cantidad: 2 }], metodo_pago: 'efectivo', monto_recibido: 50 });
    expect(r.status).toBe(201);
    expect(r.body.total).toBe(49);
    expect(r.body.vuelto).toBe(1);
    expect(await stock('ABR-001')).toBe(antes - 2);
  });

  test('rechaza pago insuficiente y stock insuficiente', async () => {
    expect((await vender({ items: [{ producto_id: await prodId('ABR-001'), cantidad: 1 }], monto_recibido: 10 })).status).toBe(400);
    const r = await vender({ items: [{ producto_id: await prodId('LIM-001'), cantidad: 999 }] });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Stock insuficiente/);
  });

  test('presentación (paquete x15) descuenta 15 unidades base', async () => {
    const agua = await prodId('BEB-002');
    const pres = (await query('SELECT id FROM presentaciones WHERE producto_id = $1', [agua])).rows[0].id;
    const antes = await stock('BEB-002');
    const r = await vender({ items: [{ producto_id: agua, presentacion_id: pres, cantidad: 2 }], metodo_pago: 'yape' });
    expect(r.status).toBe(201);
    expect(r.body.total).toBe(48);
    expect(await stock('BEB-002')).toBe(antes - 30);
  });

  test('granel acepta decimales; producto por unidad no', async () => {
    const r = await vender({ items: [{ producto_id: await prodId('GRA-001'), cantidad: 1.5 }], metodo_pago: 'plin' });
    expect(r.status).toBe(201);
    expect(r.body.total).toBe(6.3);
    expect(await stock('GRA-001')).toBe(48.5);
    expect((await vender({ items: [{ producto_id: await prodId('ABR-002'), cantidad: 1.5 }] })).status).toBe(400);
  });

  test('promociones 3x2 y 10% por categoría', async () => {
    const r = await request(app).post('/api/ventas/calcular').set(auth(admin)).send({
      items: [{ producto_id: await prodId('SNK-001'), cantidad: 3 }, { producto_id: await prodId('LIM-001'), cantidad: 1 }],
    });
    expect(r.status).toBe(200);
    expect(r.body.lineas[0].descuento).toBe(6.9);   // 1 gratis
    expect(r.body.lineas[1].descuento).toBe(1.32);  // 10% de 13.20
    expect(r.body.total).toBe(13.8 + 11.88);
  });

  test('descuento manual: el vendedor tiene un tope', async () => {
    await request(app).post('/api/cajas/abrir').set(auth(vendedor)).send({ monto_apertura: 0 });
    const items = [{ producto_id: await prodId('ABR-003'), cantidad: 1 }];
    expect((await vender({ items, descuento_porcentaje: 50 }, vendedor)).status).toBe(403);
    const ok = await vender({ items, descuento_porcentaje: 10 }, vendedor);
    expect(ok.status).toBe(201);
    expect(ok.body.total).toBe(4.32);
  });
});

describe('Fiados (cuentas por cobrar)', () => {
  let rosa;
  beforeAll(async () => { rosa = (await query(`SELECT id FROM clientes WHERE documento = '45678912'`)).rows[0].id; });

  test('requiere cliente con crédito habilitado y respeta el límite', async () => {
    const items = [{ producto_id: await prodId('ABR-002'), cantidad: 1 }];
    expect((await vender({ items, metodo_pago: 'credito' })).status).toBe(400);
    const varios = (await query(`SELECT id FROM clientes WHERE nombre = 'Cliente varios'`)).rows[0].id;
    expect((await vender({ items, metodo_pago: 'credito', cliente_id: varios })).status).toBe(400);
    const ok = await vender({ items: [{ producto_id: await prodId('ABR-001'), cantidad: 4 }], metodo_pago: 'credito', cliente_id: rosa });
    expect(ok.status).toBe(201);
    expect(ok.body.saldo).toBe(98);
    const excede = await vender({ items: [{ producto_id: await prodId('ABR-001'), cantidad: 5 }], metodo_pago: 'credito', cliente_id: rosa });
    expect(excede.status).toBe(400);
    expect(excede.body.error).toMatch(/límite/);
  });

  test('abono parcial reduce la deuda y suma al efectivo esperado de caja', async () => {
    const antes = (await request(app).get('/api/cajas/actual').set(auth(admin))).body.esperado_efectivo;
    const r = await request(app).post(`/api/creditos/${rosa}/abonos`).set(auth(admin)).send({ monto: 40, metodo_pago: 'efectivo' });
    expect(r.status).toBe(201);
    expect(r.body.deuda_restante).toBe(58);
    expect((await request(app).post(`/api/creditos/${rosa}/abonos`).set(auth(admin)).send({ monto: 500 })).status).toBe(400);
    const despues = (await request(app).get('/api/cajas/actual').set(auth(admin))).body.esperado_efectivo;
    expect(despues).toBe(antes + 40);
    const lista = await request(app).get('/api/creditos').set(auth(admin));
    expect(lista.body.total).toBe(58);
  });
});

describe('Comprobantes y nota de crédito', () => {
  test('boleta numerada y anulación con nota de crédito', async () => {
    const antes = await stock('BEB-001');
    const v = await vender({ items: [{ producto_id: await prodId('BEB-001'), cantidad: 2 }], comprobante: 'boleta', metodo_pago: 'tarjeta' });
    expect(v.status).toBe(201);
    expect(v.body.comprobante.serie).toBe('B001');
    expect(v.body.comprobante.op_gravada + v.body.comprobante.igv).toBeCloseTo(15, 2);
    const a = await request(app).post(`/api/ventas/${v.body.id}/anular`).set(auth(admin)).send({ motivo: 'Error en el pedido' });
    expect(a.status).toBe(200);
    expect(a.body.estado).toBe('anulada');
    expect(a.body.nota_credito.serie).toBe('BC01');
    expect(a.body.nota_credito.numero).toBe(1);
    expect(await stock('BEB-001')).toBe(antes);
  });

  test('factura exige RUC', async () => {
    const r = await vender({ items: [{ producto_id: await prodId('ABR-003'), cantidad: 1 }], comprobante: 'factura' });
    expect(r.status).toBe(400);
  });
});

describe('Ventas sin conexión', () => {
  test('la misma venta offline enviada dos veces se registra una sola vez', async () => {
    const uuid = crypto.randomUUID();
    const body = { client_uuid: uuid, creado_offline_at: new Date(Date.now() - 3600e3).toISOString(), items: [{ producto_id: await prodId('ABR-003'), cantidad: 1 }] };
    const antes = await stock('ABR-003');
    const r1 = await vender(body);
    const r2 = await vender(body);
    expect(r1.status).toBe(201);
    expect(r1.body.offline).toBe(true);
    expect(r2.status).toBe(200);
    expect(r2.body.duplicada).toBe(true);
    expect(r2.body.id).toBe(r1.body.id);
    expect(await stock('ABR-003')).toBe(antes - 1);
  });
});

describe('Compras, lotes y vencimientos', () => {
  test('compra recibida crea lote y suma stock; venta consume FEFO', async () => {
    const papas = await prodId('SNK-001');
    const antes = await stock('SNK-001');
    const venc = new Date(Date.now() + 5 * 86400e3).toISOString().slice(0, 10);
    const r = await request(app).post('/api/compras').set(auth(admin)).send({
      proveedor_id: 1, recibir: true, items: [{ producto_id: papas, cantidad: 10, costo_unitario: 4.8, lote: 'L-NEW', vencimiento: venc }],
    });
    expect(r.status).toBe(201);
    expect(r.body.estado).toBe('recibida');
    expect(await stock('SNK-001')).toBe(antes + 10);
    const v = await request(app).get('/api/inventario/vencimientos?dias=30').set(auth(admin));
    expect(v.body.some((l) => l.codigo === 'L-NEW')).toBe(true);
    await vender({ items: [{ producto_id: papas, cantidad: 4 }] });
    const lote = (await query(`SELECT cantidad_actual FROM lotes WHERE codigo = 'L-NEW'`)).rows[0];
    expect(lote.cantidad_actual).toBe(6); // vence primero -> se consume primero
  });
});

describe('Cotizaciones', () => {
  test('crea cotización, genera PDF y se convierte en venta', async () => {
    const q = await request(app).post('/api/cotizaciones').set(auth(admin)).send({ items: [{ producto_id: await prodId('ABR-002'), cantidad: 3 }] });
    expect(q.status).toBe(201);
    expect(q.body.total).toBe(35.7);
    const pdf = await request(app).get(`/api/cotizaciones/${q.body.id}/pdf`).set(auth(admin)).buffer(true).parse((res, cb) => {
      const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
    expect(pdf.body.slice(0, 4).toString()).toBe('%PDF');
    const v = await vender({ items: [{ producto_id: await prodId('ABR-002'), cantidad: 3 }], cotizacion_id: q.body.id });
    expect(v.status).toBe(201);
    expect((await request(app).get(`/api/cotizaciones/${q.body.id}`).set(auth(admin))).body.estado).toBe('convertida');
  });
});

describe('Reportes y auditoría', () => {
  test('cierre de caja calcula diferencia', async () => {
    const caja = (await request(app).get('/api/cajas/actual').set(auth(admin))).body;
    const r = await request(app).post(`/api/cajas/${caja.id}/cerrar`).set(auth(admin)).send({ monto_contado: caja.esperado_efectivo - 2 });
    expect(r.status).toBe(200);
    expect(r.body.diferencia).toBe(-2);
  });

  test('dashboard incluye por cobrar y por vencer', async () => {
    const r = await request(app).get('/api/dashboard').set(auth(admin));
    expect(r.status).toBe(200);
    expect(r.body.resumen.por_cobrar).toBe(58);
    expect(r.body.resumen.por_vencer).toBeGreaterThan(0);
  });

  test('exporta Excel', async () => {
    const r = await request(app).get('/api/reportes/excel/ventas').set(auth(admin));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/spreadsheetml/);
  });

  test('auditoría registra acciones sensibles', async () => {
    const r = await request(app).get('/api/auditoria').set(auth(admin));
    const acciones = r.body.registros.map((x) => x.accion);
    for (const a of ['login', 'login_fallido', 'login_bloqueado', 'anular_venta', 'abono_fiado', 'cerrar_caja', 'venta_con_descuento']) {
      expect(acciones).toContain(a);
    }
  });
  test('rechaza rangos de fechas invertidos', async () => {
    for (const url of ['/api/ventas', '/api/reportes/resumen', '/api/auditoria']) {
      const r = await request(app).get(`${url}?desde=2026-11-22&hasta=2026-11-18`).set(auth(admin));
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(/posterior/);
    }
    const bad = await request(app).get('/api/ventas?desde=22-11-2026').set(auth(admin));
    expect(bad.status).toBe(400);
  });
});
