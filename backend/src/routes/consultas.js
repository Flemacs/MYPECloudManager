// Autocompletar datos por DNI (RENIEC) o RUC (SUNAT) mediante un proveedor de datos abiertos.
// Por defecto Decolecta (https://decolecta.com, token Bearer). Las URL son configurables
// para usar otro proveedor: {numero} se reemplaza por el documento.
const router = require('express').Router();

const URL_DNI = process.env.DOCS_API_URL_DNI || 'https://api.decolecta.com/v1/reniec/dni?numero={numero}';
const URL_RUC = process.env.DOCS_API_URL_RUC || 'https://api.decolecta.com/v1/sunat/ruc?numero={numero}';
const TOKEN = process.env.DOCS_API_TOKEN;

// Normaliza respuestas de distintos proveedores a { nombre, direccion }
function normalizar(d, tipo) {
  const unir = (...p) => p.filter(Boolean).join(' ').trim();
  const nombre =
    d.razon_social || d.razonSocial || d.nombre_o_razon_social ||
    d.full_name || d.nombre_completo || d.nombreCompleto ||
    unir(d.first_name || d.nombres, d.first_last_name || d.apellidoPaterno || d.apellido_paterno, d.second_last_name || d.apellidoMaterno || d.apellido_materno) ||
    d.nombre;
  return { tipo, nombre: nombre || null, direccion: d.direccion || d.address || null, estado: d.estado || null, condicion: d.condicion || null };
}

router.get('/documento/:numero', async (req, res, next) => {
  try {
    const n = req.params.numero.trim();
    const tipo = /^\d{8}$/.test(n) ? 'DNI' : /^\d{11}$/.test(n) ? 'RUC' : null;
    if (!tipo) return res.status(400).json({ error: 'Ingresa un DNI de 8 dígitos o un RUC de 11 dígitos' });
    if (!TOKEN) return res.status(501).json({ error: 'Consulta de DNI/RUC no configurada (define DOCS_API_TOKEN)' });
    const url = (tipo === 'DNI' ? URL_DNI : URL_RUC).replace('{numero}', n);
    const r = await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return res.status(404).json({ error: 'Documento no encontrado' });
    if (!r.ok) return res.status(502).json({ error: `El servicio de consulta respondió ${r.status}` });
    const data = normalizar(await r.json(), tipo);
    if (!data.nombre) return res.status(404).json({ error: 'Documento no encontrado' });
    res.json({ documento: n, ...data });
  } catch (err) {
    if (err.name === 'TimeoutError') return res.status(504).json({ error: 'El servicio de consulta no respondió a tiempo' });
    next(err);
  }
});

module.exports = router;
