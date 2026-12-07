// Cliente HTTP para la API REST
const K = { token: 'mype_token', user: 'mype_user', suc: 'mype_sucursal' };
const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* */ } },
};

export const session = {
  get token() { return ls.get(K.token); },
  get user() { try { return JSON.parse(ls.get(K.user)); } catch { return null; } },
  // Sucursal de trabajo: id numérico o 'all' (sólo admin)
  get sucursal() { return ls.get(K.suc); },
  set sucursal(v) { ls.set(K.suc, String(v)); },
  save(token, user) { ls.set(K.token, token); ls.set(K.user, JSON.stringify(user)); ls.set(K.suc, String(user.sucursal_id || 1)); },
  clear() { ls.del(K.token); ls.del(K.user); ls.del(K.suc); },
};

function headers(json = true) {
  const h = {};
  if (json) h['Content-Type'] = 'application/json';
  if (session.token) h.Authorization = `Bearer ${session.token}`;
  if (session.sucursal) h['X-Sucursal-Id'] = session.sucursal;
  return h;
}

async function handle(res, url) {
  if (res.status === 401 && !url.startsWith('/auth/')) {
    session.clear();
    window.location.href = '/login';
    throw new Error('Sesión expirada');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

async function request(method, url, body) {
  let res;
  try {
    res = await fetch(`/api${url}`, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    // Sin conexión con el servidor
    throw Object.assign(new Error('Sin conexión con el servidor'), { network: true });
  }
  if (res.status >= 502 && res.status <= 504) throw Object.assign(new Error('Servidor no disponible'), { network: true });
  return handle(res, url);
}

export const api = {
  get: (u) => request('GET', u),
  post: (u, b) => request('POST', u, b),
  put: (u, b) => request('PUT', u, b),
  del: (u) => request('DELETE', u),
  // Subida de archivos (multipart)
  async upload(u, file, field = 'imagen') {
    const fd = new FormData();
    fd.append(field, file, file.name || 'imagen.jpg');
    const res = await fetch(`/api${u}`, { method: 'POST', headers: headers(false), body: fd });
    return handle(res, u);
  },
  // Descarga de archivos (Excel)
  async download(u, nombre) {
    const res = await fetch(`/api${u}`, { headers: headers(false) });
    if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || `Error ${res.status}`); }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = cd.match(/filename="(.+)"/)?.[1] || nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
};

// Reduce la imagen en el navegador antes de subirla (ahorra almacenamiento y datos)
export function resizeImage(file, max = 800, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((b) => (b ? resolve(new File([b], 'imagen.jpg', { type: 'image/jpeg' })) : reject(new Error('No se pudo procesar la imagen'))), 'image/jpeg', quality);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error('Archivo de imagen inválido'));
    img.src = URL.createObjectURL(file);
  });
}

export const soles = (n) => `S/ ${Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fecha = (d) => (d ? new Date(d).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' }) : '—');
export const hoyISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());

export const METODOS = {
  efectivo: { label: 'Efectivo', icon: '💵' },
  yape: { label: 'Yape', icon: '📱' },
  plin: { label: 'Plin', icon: '📲' },
  tarjeta: { label: 'Tarjeta', icon: '💳' },
  credito: { label: 'Fiado', icon: '📒' },
};
// Métodos para cobrar abonos de fiados
export const METODOS_ABONO = ['efectivo', 'yape', 'plin', 'tarjeta'];

// Cantidad con su unidad (granel con decimales)
export const cant = (n, unidad = 'UND') => {
  const v = Number(n || 0);
  const t = Number.isInteger(v) ? String(v) : v.toLocaleString('es-PE', { maximumFractionDigits: 3 });
  return unidad && unidad !== 'UND' ? `${t} ${unidad.toLowerCase()}` : t;
};

export const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); }));

export const numeroComprobante = (c) => (c ? `${c.serie}-${String(c.numero).padStart(8, '0')}` : null);

// Abre un PDF protegido (requiere token) en una pestaña nueva
export async function abrirPdf(url) {
  const w = window.open('', '_blank');
  try {
    const res = await fetch(`/api${url}`, { headers: headers(false) });
    if (!res.ok) throw new Error(`Error ${res.status}`);
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    if (w) w.location.href = href; else window.location.href = href;
  } catch (e) { w?.close(); alert(e.message); }
}

// Mensaje de WhatsApp con el resumen de la venta
export function whatsappLink(venta, negocio, telefono) {
  const lineas = venta.items.map((i) => `• ${cant(i.cantidad, i.presentacion_id ? 'UND' : i.unidad)} x ${i.producto} = ${soles(i.subtotal)}`).join('\n');
  const comp = venta.comprobante ? `${venta.comprobante.tipo === 'factura' ? 'Factura' : 'Boleta'} ${numeroComprobante(venta.comprobante)}` : `Venta N° ${venta.id}`;
  const texto = `*${negocio}*\n${comp}\n${fecha(venta.created_at)}\n\n${lineas}${venta.descuento > 0 ? `\nAhorro: ${soles(venta.descuento)}` : ''}\n\n*Total: ${soles(venta.total)}*\nPago: ${METODOS[venta.metodo_pago]?.label || venta.metodo_pago}${venta.saldo > 0 ? `\nSaldo pendiente: ${soles(venta.saldo)}` : ''}\n${venta.comprobante?.enlace_pdf ? `\nComprobante: ${venta.comprobante.enlace_pdf}\n` : ''}\n¡Gracias por su compra!`;
  const tel = String(telefono || '').replace(/\D/g, '');
  const num = tel ? (tel.length === 9 ? `51${tel}` : tel) : '';
  return `https://wa.me/${num}?text=${encodeURIComponent(texto)}`;
}
