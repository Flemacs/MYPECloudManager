import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, fecha, cant } from '../api.js';
import { useApp } from '../context.js';
import { Empty } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

export default function Inventario() {
  const { user, sucursal, sucursales, nombreSucursal } = useApp();
  const isAdmin = user.rol === 'admin';
  const [productos, setProductos] = useState([]);
  const [movs, setMovs] = useState([]);
  const [alertas, setAlertas] = useState([]);
  const [matriz, setMatriz] = useState([]);
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') || (isAdmin ? 'movimiento' : 'vencimientos'));
  const [venc, setVenc] = useState([]);
  const [form, setForm] = useState({ producto_id: '', tipo: 'entrada', cantidad: 1, motivo: '', lote: '', vencimiento: '' });
  const [tras, setTras] = useState({ producto_id: '', destino_id: '', cantidad: 1 });
  const [msg, setMsg] = useState(null);

  const load = () => {
    api.get('/productos').then(setProductos);
    api.get('/inventario/movimientos').then(setMovs);
    api.get('/inventario/alertas').then(setAlertas);
    api.get('/inventario/vencimientos').then(setVenc);
    if (isAdmin) api.get('/inventario/stock').then(setMatriz);
  };
  useEffect(load, []);

  const run = async (fn, ok) => {
    setMsg(null);
    try { await fn(); setMsg({ ok: true, text: ok }); load(); return true; } catch (err) { setMsg({ ok: false, text: err.message }); return false; }
  };

  const submitMov = (e) => { e.preventDefault(); run(() => api.post('/inventario/movimientos', { ...form, cantidad: Number(form.cantidad) }), 'Movimiento registrado y stock actualizado.').then((ok) => ok && setForm((f) => ({ ...f, cantidad: 1, motivo: '', lote: '', vencimiento: '' }))); };
  const submitTras = (e) => { e.preventDefault(); run(() => api.post('/inventario/traslados', { ...tras, cantidad: Number(tras.cantidad) }), 'Traslado registrado en ambas sucursales.'); };
  const enviarAlerta = async () => {
    try { const r = await api.post('/inventario/alertas/enviar'); alert(r.sent ? `Reporte enviado (${r.productos} productos).` : `No enviado: ${r.reason}`); }
    catch (e) { alert(e.message); }
  };

  const activas = sucursales.filter((s) => s.activo);
  const opcionesProd = productos.map((p) => <option key={p.id} value={p.id}>{p.codigo} — {p.nombre} (stock: {cant(p.stock, p.unidad)})</option>);

  return (
    <>
      <div className="page-head">
        <div><h2>Inventario</h2><p className="muted sub">{nombreSucursal}</p></div>
        {isAdmin && <button className="btn ghost" onClick={() => api.download('/reportes/excel/inventario', 'inventario.xlsx').catch((e) => alert(e.message))}><Icon e="📥" /> Exportar Excel</button>}
      </div>
      {alertas.length > 0 && (
        <div className="alert warn row between">
          <span><Icon e="⚠️" /> <strong>{alertas.length}</strong> producto(s) con stock bajo: {alertas.slice(0, 5).map((a) => `${a.nombre} (${a.stock}${sucursal === 'all' ? ` · ${a.sucursal}` : ''})`).join(', ')}{alertas.length > 5 ? '…' : ''}</span>
          {isAdmin && <button className="btn ghost sm" onClick={enviarAlerta}><Icon e="📧" /> Enviar por correo</button>}
        </div>
      )}

      <section className="card">
          <div className="seg">
            {isAdmin && <button className={tab === 'movimiento' ? 'active' : ''} onClick={() => setTab('movimiento')}>Entrada / salida</button>}
            {isAdmin && <button className={tab === 'traslado' ? 'active' : ''} onClick={() => setTab('traslado')}>Traslado</button>}
            {isAdmin && <button className={tab === 'matriz' ? 'active' : ''} onClick={() => setTab('matriz')}>Stock por sucursal</button>}
            <button className={tab === 'vencimientos' ? 'active' : ''} onClick={() => setTab('vencimientos')}>⏰ Vencimientos {venc.length > 0 && <span className="badge red">{venc.length}</span>}</button>
          </div>
          {sucursal === 'all' && ['movimiento', 'traslado'].includes(tab) ? <div className="alert warn">Selecciona una sucursal para registrar movimientos.</div> : null}
          {tab === 'movimiento' && sucursal !== 'all' && (
            <form onSubmit={submitMov} className="form-grid cols-4">
              <label className="span-2">Producto<select required value={form.producto_id} onChange={(e) => setForm({ ...form, producto_id: e.target.value })}><option value="">Selecciona…</option>{opcionesProd}</select></label>
              <label>Tipo
                <select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })}>
                  <option value="entrada"><Icon e="➕" /> Entrada (ajuste/reposición)</option>
                  <option value="salida"><Icon e="➖" /> Salida (merma/uso interno)</option>
                </select>
              </label>
              <label>Cantidad<input type="number" min="0.001" step="any" required value={form.cantidad} onChange={(e) => setForm({ ...form, cantidad: e.target.value })} /></label>
              <label className={form.tipo === 'entrada' ? 'span-2' : 'span-3'}>Motivo<input value={form.motivo} onChange={(e) => setForm({ ...form, motivo: e.target.value })} placeholder="Ej.: producto vencido, conteo físico…" /></label>
              {form.tipo === 'entrada' && <label>Lote / vence (opcional)<div className="row nowrap"><input placeholder="Lote" value={form.lote} onChange={(e) => setForm({ ...form, lote: e.target.value })} /><input type="date" value={form.vencimiento} onChange={(e) => setForm({ ...form, vencimiento: e.target.value })} /></div></label>}
              <div className="align-end"><button className="btn primary block">Registrar</button></div>
            </form>
          )}
          {tab === 'traslado' && sucursal !== 'all' && (
            <form onSubmit={submitTras} className="form-grid cols-4">
              <label className="span-2">Producto (desde {nombreSucursal})<select required value={tras.producto_id} onChange={(e) => setTras({ ...tras, producto_id: e.target.value })}><option value="">Selecciona…</option>{opcionesProd}</select></label>
              <label>Destino
                <select required value={tras.destino_id} onChange={(e) => setTras({ ...tras, destino_id: e.target.value })}>
                  <option value="">Selecciona…</option>
                  {activas.filter((s) => String(s.id) !== String(sucursal)).map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                </select>
              </label>
              <label>Cantidad<input type="number" min="0.001" step="any" required value={tras.cantidad} onChange={(e) => setTras({ ...tras, cantidad: e.target.value })} /></label>
              <div className="span-3" /><div className="align-end"><button className="btn primary block">Trasladar</button></div>
            </form>
          )}
          {tab === 'matriz' && (
            <div className="table-wrap scroll">
              <table>
                <thead><tr><th>Producto</th>{activas.map((s) => <th key={s.id} className="num">{s.nombre}</th>)}<th className="num">Total</th></tr></thead>
                <tbody>{matriz.map((p) => (
                  <tr key={p.id}>
                    <td>{p.nombre}</td>
                    {activas.map((s) => { const v = p.por_sucursal?.[s.id] ?? 0; return <td key={s.id} className={`num ${v <= p.stock_minimo ? 'danger' : ''}`}>{v}</td>; })}
                    <td className="num"><strong>{p.total}</strong></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {tab === 'vencimientos' && (
            venc.length === 0 ? <Empty icon="✅">No hay lotes por vencer en los próximos días.</Empty> : (
              <div className="table-wrap scroll">
                <table>
                  <thead><tr><th>Producto</th><th>Lote</th><th>Sucursal</th><th className="num">Cantidad</th><th>Vence</th><th>Sugerencia</th></tr></thead>
                  <tbody>{venc.map((l) => (
                    <tr key={l.id}>
                      <td>{l.producto}</td><td className="mono">{l.codigo || '—'}</td><td>{l.sucursal}</td>
                      <td className="num">{cant(l.cantidad_actual, l.unidad)}</td>
                      <td className={l.dias < 0 ? 'danger' : l.dias <= 7 ? 'danger' : ''}>{l.vencimiento}<div className="small">{l.dias < 0 ? `vencido hace ${-l.dias} días` : l.dias === 0 ? 'vence hoy' : `en ${l.dias} días`}</div></td>
                      <td className="small">{l.dias < 0 ? 'Retirar y registrar salida (merma)' : l.dias <= 7 ? 'Crear promoción para rotarlo' : 'Ubicar adelante en el anaquel'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )
          )}
          {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      </section>

      <div className="grid-2">
        <section className="card">
          <h3>Existencias · {nombreSucursal}</h3>
          <div className="table-wrap scroll">
            <table>
              <thead><tr><th>Producto</th><th className="num">Stock</th><th className="num">Mín.</th><th>Nivel</th></tr></thead>
              <tbody>{productos.map((p) => {
                const pct = Math.min(100, (p.stock / Math.max(1, p.stock_minimo * 3)) * 100);
                return (
                  <tr key={p.id}><td>{p.nombre}</td><td className={`num ${p.stock <= p.stock_minimo ? 'danger' : ''}`}>{cant(p.stock, p.unidad)}</td><td className="num">{cant(p.stock_minimo)}</td>
                    <td><div className="level"><div className={`level-fill ${p.stock <= p.stock_minimo ? 'low' : ''}`} style={{ width: `${pct}%` }} /></div></td></tr>
                );
              })}</tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <h3>Kardex · últimos movimientos</h3>
          <div className="table-wrap scroll">
            <table>
              <thead><tr><th>Fecha</th><th>Producto</th><th>Tipo</th><th className="num">Cant.</th><th>Motivo</th></tr></thead>
              <tbody>
                {movs.map((m) => (
                  <tr key={m.id}>
                    <td className="small">{fecha(m.created_at)}</td><td>{m.producto}{sucursal === 'all' && <div className="small muted">{m.sucursal}</div>}</td>
                    <td><span className={`tag ${m.tipo}`}>{m.tipo}</span></td>
                    <td className="num">{cant(m.cantidad)}</td><td className="small">{m.motivo || '—'}<div className="muted">{m.usuario}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {movs.length === 0 && <Empty>Sin movimientos</Empty>}
          </div>
        </section>
      </div>
    </>
  );
}
