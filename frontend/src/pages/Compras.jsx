import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, soles, fecha } from '../api.js';
import { useApp } from '../context.js';
import Modal from '../components/Modal.jsx';
import Icon from '../components/Icon.jsx';

export default function Compras() {
  const { sucursal, nombreSucursal } = useApp();
  const [items, setItems] = useState([]);
  const [proveedores, setProveedores] = useState([]);
  const [productos, setProductos] = useState([]);
  const [form, setForm] = useState(null);
  const [detalle, setDetalle] = useState(null);
  const [error, setError] = useState('');

  const load = () => api.get('/compras').then(setItems);
  useEffect(() => {
    load();
    api.get('/proveedores').then(setProveedores);
    api.get('/productos').then(setProductos);
  }, []);

  const nueva = () => { setError(''); setForm({ proveedor_id: '', documento_ref: '', observacion: '', items: [{ producto_id: '', cantidad: 1, costo_unitario: '', lote: '', vencimiento: '' }] }); };
  const setItem = (i, k, v) => setForm((f) => {
    const its = f.items.map((it, j) => (j === i ? { ...it, [k]: v } : it));
    if (k === 'producto_id') { const p = productos.find((x) => String(x.id) === String(v)); if (p) its[i].costo_unitario = p.costo; }
    return { ...f, items: its };
  });
  const total = form ? form.items.reduce((s, it) => s + Number(it.cantidad || 0) * Number(it.costo_unitario || 0), 0) : 0;

  const guardar = async (recibir) => {
    setError('');
    try {
      await api.post('/compras', { ...form, recibir, items: form.items.filter((i) => i.producto_id).map((i) => ({ ...i, cantidad: Number(i.cantidad), costo_unitario: Number(i.costo_unitario) })) });
      setForm(null); load(); api.get('/productos').then(setProductos);
    } catch (e) { setError(e.message); }
  };
  const accion = async (id, a) => {
    try { await api.post(`/compras/${id}/${a}`); setDetalle(await api.get(`/compras/${id}`)); load(); } catch (e) { alert(e.message); }
  };

  return (
    <>
      <div className="page-head">
        <div><h2>Compras a proveedores</h2><p className="muted sub">{nombreSucursal}</p></div>
        <div className="row">
          <Link to="/proveedores" className="btn ghost"><Icon e="🏭" /> Proveedores</Link>
          <button className="btn primary" disabled={sucursal === 'all'} onClick={nueva}>+ Nueva compra</button>
        </div>
      </div>
      {sucursal === 'all' && <div className="alert warn">Selecciona una sucursal para registrar compras.</div>}
      <div className="card table-wrap">
        <table>
          <thead><tr><th>#</th><th>Fecha</th><th>Proveedor</th><th>Doc. proveedor</th><th>Sucursal</th><th className="num">Ítems</th><th className="num">Total</th><th>Estado</th><th></th></tr></thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.id}>
                <td>{c.id}</td><td>{fecha(c.created_at)}</td><td>{c.proveedor}</td><td className="mono">{c.documento_ref || '—'}</td><td>{c.sucursal}</td>
                <td className="num">{c.items}</td><td className="num">{soles(c.total)}</td>
                <td><span className={`tag compra-${c.estado}`}>{c.estado}</span></td>
                <td className="actions"><button className="btn ghost sm" onClick={async () => setDetalle(await api.get(`/compras/${c.id}`))}>Ver</button></td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan="9" className="muted center">Sin compras registradas</td></tr>}
          </tbody>
        </table>
      </div>

      {form && (
        <Modal title={`Nueva compra · ${nombreSucursal}`} onClose={() => setForm(null)} wide>
          <div className="form-grid">
            <label>Proveedor
              <select required value={form.proveedor_id} onChange={(e) => setForm({ ...form, proveedor_id: e.target.value })}>
                <option value="">Selecciona…</option>
                {proveedores.map((p) => <option key={p.id} value={p.id}>{p.razon_social}</option>)}
              </select>
            </label>
            <label>Factura/guía del proveedor<input value={form.documento_ref} onChange={(e) => setForm({ ...form, documento_ref: e.target.value })} placeholder="F001-000123" /></label>
          </div>
          <table className="edit-table">
            <thead><tr><th>Producto</th><th>Cantidad</th><th>Costo unit.</th><th>Lote</th><th>Vence</th><th className="num">Subtotal</th><th></th></tr></thead>
            <tbody>
              {form.items.map((it, i) => (
                <tr key={i}>
                  <td><select value={it.producto_id} onChange={(e) => setItem(i, 'producto_id', e.target.value)}>
                    <option value="">Selecciona…</option>
                    {productos.map((p) => <option key={p.id} value={p.id}>{p.codigo} — {p.nombre} (stock {p.stock})</option>)}
                  </select></td>
                  <td><input type="number" min="0.001" step="any" value={it.cantidad} onChange={(e) => setItem(i, 'cantidad', e.target.value)} style={{ width: 80 }} /></td>
                  <td><input type="number" min="0" step="0.01" value={it.costo_unitario} onChange={(e) => setItem(i, 'costo_unitario', e.target.value)} style={{ width: 90 }} /></td>
                  <td><input value={it.lote} placeholder="Opcional" onChange={(e) => setItem(i, 'lote', e.target.value)} style={{ width: 90 }} /></td>
                  <td><input type="date" value={it.vencimiento} onChange={(e) => setItem(i, 'vencimiento', e.target.value)} style={{ width: 140 }} /></td>
                  <td className="num">{soles(Number(it.cantidad || 0) * Number(it.costo_unitario || 0))}</td>
                  <td><button className="icon-btn" onClick={() => setForm((f) => ({ ...f, items: f.items.filter((_, j) => j !== i) }))}><Icon e="✕" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn ghost sm" onClick={() => setForm((f) => ({ ...f, items: [...f.items, { producto_id: '', cantidad: 1, costo_unitario: '', lote: '', vencimiento: '' }] }))}>+ Agregar producto</button>
          <div className="total"><span>Total de la compra</span><strong>{soles(total)}</strong></div>
          <label>Observación<input value={form.observacion} onChange={(e) => setForm({ ...form, observacion: e.target.value })} /></label>
          {error && <div className="alert error">{error}</div>}
          <p className="small muted">Al <b>recibir</b> la compra se suma el stock, se actualiza el costo y, si indicas fecha de vencimiento, se crea el lote para las alertas.</p>
          <div className="row right">
            <button className="btn ghost" onClick={() => guardar(false)}>Guardar como pendiente</button>
            <button className="btn primary" onClick={() => guardar(true)}>Guardar y recibir mercadería</button>
          </div>
        </Modal>
      )}

      {detalle && (
        <Modal title={`Compra #${detalle.id}`} onClose={() => setDetalle(null)}>
          <div className="detail-grid">
            <div><span className="muted small">Proveedor</span><div>{detalle.proveedor}{detalle.ruc && ` (${detalle.ruc})`}</div></div>
            <div><span className="muted small">Sucursal</span><div>{detalle.sucursal}</div></div>
            <div><span className="muted small">Documento</span><div>{detalle.documento_ref || '—'}</div></div>
            <div><span className="muted small">Estado</span><div><span className={`tag compra-${detalle.estado}`}>{detalle.estado}</span>{detalle.recibida_at && <span className="small muted"> · {fecha(detalle.recibida_at)}</span>}</div></div>
          </div>
          <table>
            <thead><tr><th>Producto</th><th className="num">Cant.</th><th className="num">Costo</th><th className="num">Subtotal</th></tr></thead>
            <tbody>{detalle.items.map((d) => <tr key={d.id}><td>{d.producto}{d.vencimiento && <div className="small muted">Lote {d.lote || '—'} · vence {d.vencimiento}</div>}</td><td className="num">{d.cantidad}</td><td className="num">{soles(d.costo_unitario)}</td><td className="num">{soles(d.subtotal)}</td></tr>)}</tbody>
          </table>
          <div className="total"><span>Total</span><strong>{soles(detalle.total)}</strong></div>
          {detalle.estado === 'pendiente' && (
            <div className="row right">
              <button className="btn ghost danger-text" onClick={() => accion(detalle.id, 'anular')}>Anular</button>
              <button className="btn primary" onClick={() => accion(detalle.id, 'recibir')}><Icon e="📦" /> Recibir mercadería</button>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
