// Modo sin conexión: caché de catálogo y cola de ventas pendientes de sincronizar.
// Cada venta lleva un client_uuid: si se envía dos veces, el servidor la registra una sola vez.
import { api } from './api.js';

const QKEY = 'mype_offline_queue';
const CKEY = 'mype_cache_';
const listeners = new Set();

const read = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* lleno */ } };

// ---------- Caché de lectura ----------
export async function cachedGet(url) {
  const key = CKEY + (localStorage.getItem('mype_sucursal') || '') + url;
  try {
    const data = await api.get(url);
    write(key, data);
    return data;
  } catch (e) {
    if (e.network) {
      const c = read(key, undefined);
      if (c !== undefined) return c;
    }
    throw e;
  }
}

// ---------- Cola de ventas ----------
export const pendientes = () => read(QKEY, []);
const guardar = (q) => { write(QKEY, q); listeners.forEach((fn) => fn(q)); };
export const onQueueChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function encolarVenta(body) {
  const item = { ...body, creado_offline_at: new Date().toISOString(), error: null };
  guardar([...pendientes(), item]);
  return item;
}

export function descartar(uuid) { guardar(pendientes().filter((v) => v.client_uuid !== uuid)); }

let sincronizando = false;
export async function sincronizar() {
  if (sincronizando || !navigator.onLine) return { ok: 0, errores: 0 };
  sincronizando = true;
  let ok = 0, errores = 0;
  try {
    for (const v of pendientes()) {
      if (v.error) { errores++; continue; } // requiere revisión manual
      try {
        const { error, ...body } = v;
        await api.post('/ventas', body);
        guardar(pendientes().filter((x) => x.client_uuid !== v.client_uuid));
        ok++;
      } catch (e) {
        if (e.network) break; // seguimos sin conexión
        guardar(pendientes().map((x) => (x.client_uuid === v.client_uuid ? { ...x, error: e.message } : x)));
        errores++;
      }
    }
  } finally { sincronizando = false; }
  return { ok, errores };
}

export function reintentar(uuid) {
  guardar(pendientes().map((x) => (x.client_uuid === uuid ? { ...x, error: null } : x)));
  return sincronizar();
}
