import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, soles, cant, METODOS } from '../api.js';
import { useApp } from '../context.js';
import { AreaChart, Donut, BarChart } from '../components/Charts.jsx';
import { Kpi, Empty, Thumb } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const COLORES_PAGO = ['var(--blue)', 'var(--teal)', 'var(--amber)', 'var(--violet)', 'var(--orange)'];
const pct = (a, b) => (b > 0 ? ((a - b) / b) * 100 : null);

export default function Dashboard() {
  const { user, nombreSucursal, sucursal } = useApp();
  const [data, setData] = useState(null);
  const [alertas, setAlertas] = useState([]);
  const [venc, setVenc] = useState([]);
  const [deudas, setDeudas] = useState([]);
  const [error, setError] = useState('');
  const isAdmin = user.rol === 'admin';

  useEffect(() => {
    api.get('/dashboard').then(setData).catch((e) => setError(e.message));
    api.get('/inventario/alertas').then(setAlertas).catch(() => {});
    api.get('/inventario/vencimientos').then(setVenc).catch(() => {});
    api.get('/creditos').then((d) => setDeudas(d.clientes)).catch(() => {});
  }, []);

  if (error) return <div className="alert error">{error}</div>;
  if (!data) return <div className="skeleton-page"><div className="sk" /><div className="sk" /><div className="sk tall" /></div>;
  const r = data.resumen;
  const d14 = data.ventas_diarias;
  const actual = d14.reduce((s, d) => s + d.total, 0);
  const previo = d14.reduce((s, d) => s + d.anterior, 0);
  const hora = new Date().getHours();
  const saludo = hora < 12 ? 'Buenos días' : hora < 19 ? 'Buenas tardes' : 'Buenas noches';
  const hoy = new Date().toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
  const totalPagos = data.metodos_pago.reduce((s, m) => s + m.total, 0);
  const digital = data.metodos_pago.filter((m) => ['yape', 'plin', 'tarjeta'].includes(m.metodo_pago)).reduce((s, m) => s + m.total, 0);

  const pendientes = [
    ...alertas.slice(0, 3).map((a) => ({ k: `s${a.id}${a.sucursal_id}`, tono: 'amber', icon: 'alert', titulo: a.nombre, sub: `Quedan ${cant(a.stock)} · mínimo ${cant(a.stock_minimo)}${sucursal === 'all' ? ` · ${a.sucursal}` : ''}`, link: '/inventario', accion: 'Reponer' })),
    ...venc.slice(0, 2).map((l) => ({ k: `v${l.id}`, tono: 'red', icon: 'clock', titulo: `${l.producto}${l.codigo ? ` · lote ${l.codigo}` : ''}`, sub: l.dias < 0 ? `Vencido hace ${-l.dias} días` : `${cant(l.cantidad_actual)} und. vencen en ${l.dias} días`, link: '/inventario?tab=vencimientos', accion: l.dias < 0 ? 'Retirar' : 'Crear promo' })),
    ...deudas.slice(0, 2).map((c) => ({ k: `d${c.id}`, tono: 'blue', icon: 'fiado', titulo: `${c.nombre} debe ${soles(c.deuda)}`, sub: `Deuda desde hace ${c.dias_antiguedad} días`, link: '/creditos', accion: 'Cobrar' })),
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{hoy} · {nombreSucursal}</div>
          <h2>{saludo}, {user.nombre.split(' ')[0]}</h2>
        </div>
        {sucursal !== 'all' && <Link to="/nueva-venta" className="btn primary"><Icon n="plus" size={16} strokeWidth={2.4} /> Nueva venta</Link>}
      </div>

      <div className="kpis">
        <Kpi icon="cash" label="Ventas de hoy" value={soles(r.ventas_hoy)} trend={pct(r.ventas_hoy, r.ventas_ayer)} hint="vs. ayer" spark={d14.slice(-7).map((d) => d.total)} />
        {isAdmin
          ? <Kpi icon="chart" tone="good" label="Utilidad del mes" value={soles(r.utilidad_mes)} hint={`Margen ${r.margen_mes}%`} spark={d14.map((d) => d.total)} />
          : <Kpi icon="receipt" tone="violet" label="Operaciones de hoy" value={r.operaciones_hoy} hint={`${r.operaciones_mes} en el mes`} />}
        <Kpi icon="fiado" tone="warn" label="Fiados por cobrar" value={soles(r.por_cobrar)} hint={`${r.deudores} cliente(s)`} />
        <Kpi icon="receipt" tone="slate" label="Ticket promedio" value={soles(r.ticket_promedio)} hint={`${r.operaciones_mes} ventas este mes`} />
      </div>

      <div className="grid-dash">
        <section className="card">
          <div className="card-head">
            <div><h3>Ventas diarias</h3><p>Últimos 14 días comparados con los 14 anteriores</p></div>
            {pct(actual, previo) != null && <span className={`pill ${actual >= previo ? 'pill-green' : 'pill-red'}`}><Icon n="up" size={12} />{pct(actual, previo).toFixed(1)}%</span>}
          </div>
          <AreaChart data={d14} />
          <div className="legend">
            <span><i className="lg-main" />Este periodo · {soles(actual)}</span>
            <span><i className="lg-prev" />Periodo anterior · {soles(previo)}</span>
          </div>
        </section>
        <section className="card">
          <div className="card-head"><div><h3>Métodos de pago</h3><p>Este mes</p></div></div>
          {data.metodos_pago.length === 0 ? <Empty icon="card">Aún no hay ventas este mes.</Empty> : (
            <>
              <div className="donut-row">
                <Donut data={data.metodos_pago} colors={COLORES_PAGO} sub="Este mes" center={soles(totalPagos).replace('S/ ', 'S/')} />
                <div className="donut-legend">
                  {data.metodos_pago.map((m, i) => (
                    <div key={m.metodo_pago}><i style={{ background: COLORES_PAGO[i] }} /><span>{METODOS[m.metodo_pago]?.label}</span><b className="num">{Math.round((m.total / totalPagos) * 100)}%</b></div>
                  ))}
                </div>
              </div>
              <div className="insight"><Icon n="idea" size={15} /> El <b>{Math.round((digital / (totalPagos || 1)) * 100)}%</b> de tus ventas ya es digital (Yape, Plin, tarjeta).</div>
            </>
          )}
        </section>
      </div>

      <div className="grid-dash">
        <section className="card">
          <div className="card-head">
            <div><h3>Productos más vendidos</h3><p>Últimos 30 días</p></div>
            {isAdmin && <Link to="/reportes" className="link">Ver reporte <Icon n="arrow" size={14} /></Link>}
          </div>
          {data.top_productos.length === 0 ? <Empty>Aún no hay ventas registradas.</Empty> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Producto</th><th className="num">Unid.</th><th className="hide-sm" /><th className="num">Ingresos</th>{isAdmin && <th className="num">Utilidad</th>}</tr></thead>
                <tbody>{data.top_productos.map((p) => (
                  <tr key={p.nombre}>
                    <td><div className="cell-prod"><Thumb name={p.nombre} size={36} /><span>{p.nombre}</span></div></td>
                    <td className="num">{cant(p.unidades)}</td>
                    <td className="hide-sm"><div className="mini-bar"><i style={{ width: `${(p.unidades / data.top_productos[0].unidades) * 100}%` }} /></div></td>
                    <td className="num strong">{soles(p.ingresos)}</td>
                    {isAdmin && <td className="num ok-text">{soles(p.utilidad)}</td>}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
        <section className="card">
          <div className="card-head"><div><h3>Requiere tu atención</h3><p>{pendientes.length ? `${pendientes.length} pendientes` : 'Todo en orden'}</p></div></div>
          {pendientes.length === 0 ? <Empty icon="ok">Sin alertas de stock, vencimientos ni fiados.</Empty> : (
            <div className="attention">
              {pendientes.map((p) => (
                <Link key={p.k} to={p.link} className="att-item">
                  <span className={`att-ico tone-${p.tono}`}><Icon n={p.icon} size={18} /></span>
                  <span className="grow"><b>{p.titulo}</b><span>{p.sub}</span></span>
                  <span className="att-go">{p.accion} <Icon n="arrow" size={13} /></span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      {data.por_sucursal.length > 0 ? (
        <section className="card">
          <div className="card-head"><div><h3>Ventas por sucursal</h3><p>Este mes</p></div></div>
          <div className="suc-grid">
            {data.por_sucursal.map((s) => <div key={s.nombre} className="suc-stat"><Icon n="store" size={16} /><span>{s.nombre}</span><b className="num">{soles(s.ventas_mes)}</b></div>)}
          </div>
        </section>
      ) : (
        <section className="card">
          <div className="card-head"><div><h3>Ventas mensuales</h3><p>Últimos 6 meses</p></div></div>
          <BarChart data={data.ventas_mensuales} labelKey="mes" valueKey="total" />
        </section>
      )}
    </>
  );
}
