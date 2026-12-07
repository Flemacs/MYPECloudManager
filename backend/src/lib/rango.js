// Valida los filtros ?desde=YYYY-MM-DD&hasta=YYYY-MM-DD de los listados y reportes
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const valida = (s) => FECHA.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

function validarRango(req, res, next) {
  const { desde, hasta } = req.query;
  if (desde && !valida(desde)) return res.status(400).json({ error: 'Fecha "desde" inválida (formato AAAA-MM-DD)' });
  if (hasta && !valida(hasta)) return res.status(400).json({ error: 'Fecha "hasta" inválida (formato AAAA-MM-DD)' });
  if (desde && hasta && desde > hasta) return res.status(400).json({ error: 'La fecha "Desde" no puede ser posterior a "Hasta"' });
  next();
}
module.exports = { validarRango };
