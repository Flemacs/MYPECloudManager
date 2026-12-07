// Prueba de carga con k6 (no requiere instalar nada, se ejecuta con Docker):
//   docker run --rm -i -e BASE_URL=http://TU_IP -e EMAIL=admin@mype.pe -e PASSWORD='Admin123!' \
//     grafana/k6 run - < scripts/loadtest.js
// Mientras corre, observa CPU/memoria en CloudWatch o con `docker stats`.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost';

export const options = {
  stages: [
    { duration: '30s', target: 10 },  // subida a 10 usuarios
    { duration: '1m', target: 30 },   // carga sostenida de 30 usuarios
    { duration: '30s', target: 60 },  // pico
    { duration: '20s', target: 0 },   // bajada
  ],
  thresholds: {
    http_req_duration: ['p(95)<800'], // 95 % de las peticiones en menos de 800 ms
    http_req_failed: ['rate<0.02'],   // menos del 2 % de errores
  },
};

export function setup() {
  const res = http.post(`${BASE}/api/auth/login`,
    JSON.stringify({ email: __ENV.EMAIL || 'admin@mype.pe', password: __ENV.PASSWORD || 'Admin123!' }),
    { headers: { 'Content-Type': 'application/json' } });
  check(res, { 'login ok': (r) => r.status === 200 });
  return { token: res.json('token') };
}

export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };
  const r1 = http.get(`${BASE}/api/productos`, { headers });
  check(r1, { 'productos 200': (r) => r.status === 200 });
  const r2 = http.get(`${BASE}/api/dashboard`, { headers });
  check(r2, { 'dashboard 200': (r) => r.status === 200 });
  sleep(1);
}
