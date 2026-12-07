import { useEffect, useState } from 'react';
import { api, soles, fecha, METODOS, hoyISO } from '../api.js';
import { useApp } from '../context.js';
import { HBars } from '../components/Charts.jsx';
import { Kpi, Empty, DateRange } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

export default function Reportes() {
  const { nombreSucursal } = useApp();
  const [desde, setDesde] = useState(hoyISO().slice(0, 8) + '01');
  const [hasta, setHasta] = useState(hoyISO());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/reportes/resumen?desde=${desde}&hasta=${hasta}`).then(setData).catch((e) => setError(e.message));
  }, [desde, hasta]);

  const exportar = (tipo) => api.download(`/reportes/excel/${tipo}?desde=${desde}&hasta=${hasta}`, `${tipo}.xlsx`).catch((e) => alert(e.message));
  const t = data?.totales;

  return (
    <>
      <div className="page-head">
        <div><h2>Reportes</h2><p className="muted sub">{nombreSucursal}</p></div>
      </div>
      <div className="filters card">
        <DateRange desde={desde} hasta={hasta} setDesde={setDesde} setHasta={setHasta} />
        <div className="export-btns">
          <span className="muted small">Exportar a Excel:</span>
          <button className="btn ghost sm" onClick={() => exportar('ventas')}><Icon e="📥" /> Ventas</button>
          <button className="btn ghost sm" onClick={() => exportar('rentabilidad')}><Icon e="📥" /> Rentabilidad</button>
          <button className="btn ghost sm" onClick={() => exportar('inventario')}><Icon e="📥" /> Inventario</button>
          <button className="btn ghost sm" onClick={() => exportar('clientes')}><Icon e="📥" /> Clientes</button>
        </div>
      </div>
      {error && <div className="alert error">{error}</div>}
      {!data ? <p className="muted">Cargando…</p> : (
        <>
          <div className="kpis">
            <Kpi icon="🧾" label="Ingresos" value={soles(t.ingresos)} hint={`${t.operaciones} ventas`} />
            <Kpi icon="📦" label="Costo de lo vendido" value={soles(t.costo)} />
            <Kpi icon="📈" tone="good" label="Utilidad bruta" value={soles(t.utilidad)} />
            <Kpi icon="％" label="Margen" value={`${t.margen}%`} />
          </div>

          <div className="grid-2">
            <section className="card">
              <h3>Por método de pago</h3>
              <HBars data={data.metodos_pago} valueKey="total" labelFn={(d) => `${METODOS[d.metodo_pago]?.label} (${d.operaciones})`} />
            </section>
            <section className="card">
              <h3>Por vendedor</h3>
              <HBars data={data.vendedores} labelKey="vendedor" valueKey="total" labelFn={(d) => `${d.vendedor} (${d.operaciones})`} />
            </section>
          </div>
          {data.sucursales.length > 1 && (
            <section className="card"><h3>Por sucursal</h3><HBars data={data.sucursales} labelKey="sucursal" valueKey="total" /></section>
          )}

          <section className="card">
            <h3><Icon e="💹" /> Rentabilidad por producto</h3>
            {data.rentabilidad.length === 0 ? <Empty>Sin ventas en el periodo.</Empty> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Producto</th><th className="num">Unidades</th><th className="num">Ingresos</th><th className="num">Costo</th><th className="num">Utilidad</th><th className="num">Margen</th></tr></thead>
                  <tbody>{data.rentabilidad.map((r) => (
                    <tr key={r.codigo}>
                      <td>{r.producto}<div className="small muted">{r.categoria}</div></td>
                      <td className="num">{r.unidades}</td><td className="num">{soles(r.ingresos)}</td><td className="num">{soles(r.costo)}</td>
                      <td className="num ok-text"><strong>{soles(r.utilidad)}</strong></td>
                      <td className="num"><span className={`tag ${Number(r.margen) < 10 ? 'anulada' : 'completada'}`}>{r.margen}%</span></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <h3><Icon e="⭐" /> Mejores clientes</h3>
            {data.top_clientes.length === 0 ? <Empty>No hay ventas con cliente identificado.</Empty> : (
              <table>
                <thead><tr><th>Cliente</th><th>Documento</th><th className="num">Compras</th><th className="num">Total</th><th>Última compra</th></tr></thead>
                <tbody>{data.top_clientes.map((c, i) => (
                  <tr key={i}><td><span className="rank">{i + 1}</span> {c.cliente}</td><td className="mono">{c.documento || '—'}</td><td className="num">{c.compras}</td><td className="num">{soles(c.total)}</td><td>{fecha(c.ultima_compra)}</td></tr>
                ))}</tbody>
              </table>
            )}
          </section>
        </>
      )}
    </>
  );
}
