import { useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';

// Tono (0-360) estable a partir de un texto: cada categoría tiene su color
const HUES = { abarrotes: 28, bebidas: 165, limpieza: 222, snacks: 335, granel: 45 };
export function hueDe(texto = '') {
  const k = texto.toLowerCase();
  if (HUES[k] != null) return HUES[k];
  let h = 0;
  for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}
export const iniciales = (nombre = '') => {
  const p = nombre.replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] || '') + (p[1]?.[0] || p[0]?.[1] || '')).toUpperCase();
};

// Miniatura: foto del producto o, si no hay, iniciales sobre el color de su categoría
export function Thumb({ src, alt, name, cat, size = 40, radius }) {
  const [err, setErr] = useState(false);
  const r = radius ?? Math.max(8, Math.round(size / 4));
  if (src && !err) {
    return <img src={src} alt={alt || name || ''} className="thumb" style={{ width: size, height: size, borderRadius: r }} loading="lazy" onError={() => setErr(true)} />;
  }
  if (name) {
    return (
      <div className="tile" style={{ width: size, height: size, borderRadius: r, fontSize: Math.max(11, size * 0.32), '--h': hueDe(cat || name) }} aria-hidden="true">
        {iniciales(name)}
      </div>
    );
  }
  return <div className="thumb placeholder" style={{ width: size, height: size, borderRadius: r }}><Icon n="package" size={size * 0.45} /></div>;
}

export function Empty({ icon = 'inbox', children }) {
  return (
    <div className="empty">
      <div className="empty-ico"><Icon e={icon} n={icon} size={26} /></div>
      <div>{children}</div>
    </div>
  );
}

// Mini gráfico de línea para los indicadores
export function Sparkline({ data = [], color = 'var(--primary)', width = 96, height = 34 }) {
  if (data.length < 2) return null;
  const max = Math.max(...data), min = Math.min(...data);
  const pts = data.map((v, i) => `${((i * width) / (data.length - 1)).toFixed(1)},${(height - 3 - ((v - min) / (max - min || 1)) * (height - 7)).toFixed(1)}`).join(' ');
  return (
    <svg width={width} height={height} className="spark" aria-hidden="true">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const TONOS = { good: 'green', warn: 'amber', bad: 'red', '': 'blue', info: 'blue', violet: 'violet', slate: 'slate' };
export function Kpi({ label, value, hint, tone = '', icon, spark, trend }) {
  const c = TONOS[tone] || 'blue';
  return (
    <div className={`kpi kpi-${c}`}>
      <div className="kpi-head">
        {icon && <span className="kpi-ico"><Icon e={icon} n={icon} size={16} /></span>}
        <span>{label}</span>
      </div>
      <strong className="num">{value}</strong>
      <div className="kpi-foot">
        {trend != null ? (
          <span className={`pill ${trend >= 0 ? 'pill-green' : 'pill-red'}`}>
            <Icon n="up" size={12} style={{ transform: trend < 0 ? 'scaleY(-1)' : undefined }} />{Math.abs(trend).toFixed(1)}% {hint}
          </span>
        ) : hint ? <small>{hint}</small> : <span />}
        {spark && <Sparkline data={spark} color={`var(--${c})`} />}
      </div>
    </div>
  );
}

// Campo de DNI/RUC con botón de autocompletar (RENIEC/SUNAT)
export function DocLookup({ value, onChange, onFound }) {
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState(null);
  const buscar = async () => {
    setMsg(null); setLoading(true);
    try {
      const d = await api.get(`/consultas/documento/${encodeURIComponent(value || '')}`);
      onFound(d);
      setMsg({ ok: true, text: `${d.tipo} encontrado${d.estado ? ` · ${d.estado}` : ''}` });
    } catch (e) { setMsg({ ok: false, text: e.message }); } finally { setLoading(false); }
  };
  return (
    <div>
      <div className="row nowrap">
        <input value={value || ''} maxLength="15" inputMode="numeric" placeholder="8 dígitos DNI / 11 RUC"
          onChange={(e) => onChange(e.target.value.trim())}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } }} />
        <button type="button" className="btn ghost sm" disabled={loading || !/^(\d{8}|\d{11})$/.test(value || '')} onClick={buscar}>
          <Icon n="search" size={14} /> {loading ? '…' : 'Buscar'}
        </button>
      </div>
      {msg && <div className={`small ${msg.ok ? 'ok-text' : 'muted'}`}>{msg.ok && <Icon n="check" size={12} />} {msg.text}</div>}
    </div>
  );
}

// Rango de fechas "Desde / Hasta" que no permite un rango invertido ni fechas futuras
export const hoyLima = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
export function DateRange({ desde, hasta, setDesde, setHasta, futuro = false }) {
  const max = futuro ? undefined : hoyLima();
  const tope = (v) => (max && v > max ? max : v);
  const cambiarDesde = (v) => {
    if (!v) return setDesde(v);
    v = tope(v); setDesde(v);
    if (hasta && v > hasta) setHasta(v);
  };
  const cambiarHasta = (v) => {
    if (!v) return setHasta(v);
    v = tope(v); setHasta(v);
    if (desde && v < desde) setDesde(v);
  };
  return (
    <>
      <label>Desde<input type="date" value={desde} max={hasta || max} onChange={(e) => cambiarDesde(e.target.value)} /></label>
      <label>Hasta<input type="date" value={hasta} min={desde || undefined} max={max} onChange={(e) => cambiarHasta(e.target.value)} /></label>
    </>
  );
}
