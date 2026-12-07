// Almacenamiento de archivos (imágenes de productos y logo).
// - Si S3_BUCKET está definido -> Amazon S3 (u Oracle Object Storage con S3_ENDPOINT).
// - Si no -> disco local (/app/uploads, montado como volumen Docker).
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

const BUCKET = process.env.S3_BUCKET;
const LOCAL_DIR = process.env.UPLOADS_DIR || path.join(__dirname, '..', '..', 'uploads');
const PREFIX = process.env.S3_MEDIA_PREFIX || 'media/';

let s3 = null;
let S3;
if (BUCKET) {
  S3 = require('@aws-sdk/client-s3');
  s3 = new S3.S3Client({
    region: process.env.AWS_REGION || 'us-east-1',
    ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT, forcePathStyle: true } : {}),
  });
}

const backend = BUCKET ? `s3://${BUCKET}/${PREFIX}` : `local:${LOCAL_DIR}`;

async function put(key, buffer, contentType) {
  if (s3) {
    await s3.send(new S3.PutObjectCommand({
      Bucket: BUCKET, Key: PREFIX + key, Body: buffer, ContentType: contentType,
      CacheControl: 'public, max-age=86400',
    }));
  } else {
    const file = path.join(LOCAL_DIR, key);
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(file, buffer);
  }
  return key;
}

// Devuelve { stream, contentType } o null si no existe
async function get(key) {
  if (s3) {
    try {
      const r = await s3.send(new S3.GetObjectCommand({ Bucket: BUCKET, Key: PREFIX + key }));
      return { stream: r.Body instanceof Readable ? r.Body : Readable.fromWeb(r.Body), contentType: r.ContentType };
    } catch (e) {
      if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return null;
      throw e;
    }
  }
  const file = path.join(LOCAL_DIR, key);
  if (!fs.existsSync(file)) return null;
  const ext = path.extname(file).toLowerCase();
  const types = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
  return { stream: fs.createReadStream(file), contentType: types[ext] || 'application/octet-stream' };
}

async function remove(key) {
  if (!key) return;
  try {
    if (s3) await s3.send(new S3.DeleteObjectCommand({ Bucket: BUCKET, Key: PREFIX + key }));
    else await fs.promises.unlink(path.join(LOCAL_DIR, key));
  } catch { /* ignorar */ }
}

module.exports = { put, get, remove, backend };
