const multer = require('multer');
const crypto = require('crypto');

const TIPOS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// Imágenes en memoria (máx. 2 MB); el frontend ya las reduce antes de subirlas
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (TIPOS[file.mimetype]) cb(null, true);
    else cb(Object.assign(new Error('Formato no permitido (usa JPG, PNG o WEBP)'), { status: 400 }));
  },
}).single('imagen');

const nombreArchivo = (carpeta, mimetype) => `${carpeta}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${TIPOS[mimetype]}`;

module.exports = { imageUpload, nombreArchivo };
