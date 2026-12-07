// Sirve imágenes (productos y logo) desde S3 o disco local.
// El bucket permanece privado: la API actúa como intermediario.
const router = require('express').Router();
const storage = require('../lib/storage');

router.get(/^\/((productos|logos)\/[\w.-]+)$/, async (req, res, next) => {
  try {
    const obj = await storage.get(req.params[0]);
    if (!obj) return res.status(404).end();
    res.set('Content-Type', obj.contentType || 'application/octet-stream');
    res.set('Cache-Control', 'public, max-age=86400');
    res.set('Cross-Origin-Resource-Policy', 'same-site');
    obj.stream.on('error', next).pipe(res);
  } catch (err) { next(err); }
});

router.use((req, res) => res.status(404).end());

module.exports = router;
