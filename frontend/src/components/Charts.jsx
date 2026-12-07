import { useState } from 'react';
import { soles } from '../api.js';

const curva = (pts) => pts.reduce((d, [x, y], i) => {
  if (!i) return `M${x},${y}`;
  const [x0, y0] = pts[i - 1];
  const cx = (x0 + x) / 2;
  return `${d} C${cx},${y0} ${cx},${y} ${x},${y}`;
}, '');
const corto = (v) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1).replace('.0', '')}k` : String(Math.round(v)));

// Gráfico de área: periodo actual (línea sólida) vs. anterior (punteada), con detalle al pasar el mouse
export function AreaChart({ data, labelKey = 'dia', valueKey = 'total', prevKey = 'anterior', height = 230 }) {
  const [hover, setHover] = useState(null);
  const W = 680, top = 28, bot = height - 26;
  const max = Math.max(10, ...data.map((d) => Math.max(d[valueKey], d[prevKey] || 0))) * 1.12;
  const paso = W / Math.max(1, data.length - 1);
  const y = (v) => bot - (v / max) * (bot - top);
  const P = data.map((d, i) => [+(i * paso).toFixed(1), +y(d[valueKey]).toFixed(1)]);
  const Q = data.map((d, i) => [+(i * paso).toFixed(1), +y(d[prevKey] || 0).toFixed(1)]);
  const h = hover ?? data.length - 1;
  const [hx, hy] = P[h] || [0, 0];
  const marcas = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max / 1.12);
  const tipX = Math.min(Math.max(hx - 60, 0), W - 124);
  return (
    <svg viewBox={`-4 0 ${W + 44} ${height}`} className="area-chart" role="img" aria-label="Ventas diarias del periodo y del periodo anterior"
      onMouseLeave={() => setHover(null)}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * (W + 48) - 4;
        setHover(Math.max(0, Math.min(data.length - 1, Math.round(x / paso))));
      }}>
      <defs>
        <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--primary)" stopOpacity=".22" />
          <stop offset="1" stopColor="var(--primary)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {marcas.map((m) => (
        <g key={m}>
          <line x1="0" x2={W} y1={y(m)} y2={y(m)} className="grid" />
          <text x={W + 8} y={y(m) + 4} className="axis">{corto(m)}</text>
        </g>
      ))}
      <path d={curva(Q)} className="prev-line" />
      <path d={`${curva(P)} L${W},${bot} L0,${bot} Z`} fill="url(#areaFill)" />
      <path d={curva(P)} className="main-line" />
      {data.map((d, i) => (i % 2 === 1 || i === data.length - 1) && (
        <text key={i} x={i * paso} y={bot + 20} className="axis" textAnchor="middle">{String(d[labelKey]).slice(-2)}</text>
      ))}
      <line x1={hx} x2={hx} y1={top} y2={bot} className="cursor" />
      <circle cx={hx} cy={hy} r="5" className="dot" />
      <g transform={`translate(${tipX},${Math.max(hy - 64, 0)})`}>
        <rect width="120" height="48" rx="9" className="tip" />
        <text x="11" y="19" className="tip-label">{new Date(`${data[h][labelKey]}T12:00:00`).toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' })}</text>
        <text x="11" y="38" className="tip-value">{soles(data[h][valueKey])}</text>
      </g>
    </svg>
  );
}

// Dona de participación
export function Donut({ data, valueKey = 'total', colors, center, sub }) {
  const total = data.reduce((s, d) => s + d[valueKey], 0) || 1;
  const r = 58, C = 2 * Math.PI * r;
  let off = 0;
  return (
    <svg width="160" height="160" viewBox="0 0 160 160" role="img" aria-label="Distribución por método de pago">
      <circle cx="80" cy="80" r={r} className="donut-track" />
      {data.map((d, i) => {
        const L = (d[valueKey] / total) * C;
        const el = <circle key={i} cx="80" cy="80" r={r} fill="none" stroke={colors[i % colors.length]} strokeWidth="20"
          strokeDasharray={`${Math.max(L - 2, 0.1)} ${C - L + 2}`} strokeDashoffset={-off} transform="rotate(-90 80 80)" />;
        off += L;
        return el;
      })}
      <text x="80" y="75" textAnchor="middle" className="donut-sub">{sub}</text>
      <text x="80" y="98" textAnchor="middle" className="donut-center">{center}</text>
    </svg>
  );
}

// Columnas simples (reportes mensuales)
export function BarChart({ data, labelKey, valueKey, format = soles, height = 180 }) {
  const max = Math.max(1, ...data.map((d) => Number(d[valueKey])));
  const w = 100 / Math.max(1, data.length);
  const h2 = height / 2;
  return (
    <div className="chart">
      <svg viewBox={`0 0 100 ${h2}`} preserveAspectRatio="none" style={{ height }}>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2="100" y1={h2 * g} y2={h2 * g} className="grid" />)}
        {data.map((d, i) => {
          const h = (Number(d[valueKey]) / max) * (h2 - 2);
          return (
            <rect key={i} x={i * w + w * 0.2} y={h2 - h} width={w * 0.6} height={Math.max(h, 0.3)} rx="1" className="bar">
              <title>{`${d[labelKey]}: ${format(d[valueKey])}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="chart-labels">
        {data.map((d, i) => <span key={i} style={{ width: `${w}%` }}>{String(d[labelKey]).slice(-5)}</span>)}
      </div>
    </div>
  );
}

// Barras horizontales con etiqueta y porcentaje
export function HBars({ data, labelKey, valueKey, format = soles, labelFn, colors }) {
  const total = data.reduce((s, d) => s + Number(d[valueKey]), 0) || 1;
  const max = Math.max(1, ...data.map((d) => Number(d[valueKey])));
  if (!data.length) return <p className="muted">Sin datos en el periodo.</p>;
  return (
    <div className="hbars">
      {data.map((d, i) => (
        <div key={i} className="hbar">
          <div className="hbar-head">
            <span>{labelFn ? labelFn(d) : d[labelKey]}</span>
            <span><strong className="num">{format(d[valueKey])}</strong> <span className="muted small">{Math.round((Number(d[valueKey]) / total) * 100)}%</span></span>
          </div>
          <div className="hbar-track"><div className="hbar-fill" style={{ width: `${(Number(d[valueKey]) / max) * 100}%`, background: colors?.[i % colors.length] }} /></div>
        </div>
      ))}
    </div>
  );
}
