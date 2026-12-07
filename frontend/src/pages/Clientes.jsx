import { useEffect, useState } from 'react';
import { api, soles, fecha, METODOS } from '../api.js';
import { useApp } from '../context.js';
import Modal from '../components/Modal.jsx';
import { DocLookup } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const vacio = { documento: '', nombre: '', telefono: '', email: '', direccion: '', limite_credito: '' };

// Nivel de fidelidad según número de compras
const nivel = (n) => (n >= 10 ? ['🥇', 'Oro'] : n >= 5 ? ['🥈', 'Plata'] : n >= 2 ? ['🥉', 'Bronce'] : null);

export default function Clientes() {
  const { user } = useApp();
  const [items, setItems] = useState([]);
  const [q, setQ] = useState('');
  const [orden, setOrden] = useState('frecuentes');
  const [form, setForm] = useState(null);
  const [hist, setHist] = useState(null);
  const [error, setError] = useState('');

  const load = () => api.get(`/clientes?q=${encodeURIComponent(q)}&orden=${orden}`).then(setItems);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [q, orden]);

  const save = async (e) => {
    e.preventDefault(); setError('');
    try {
      if (form.id) await api.put(`/clientes/${form.id}`, form); else await api.post('/clientes', form);
      setForm(null); load();
    } catch (err) { setError(err.message); }
  };
  const verHistorial = async (c) => setHist({ cliente: c, ...(await api.get(`/clientes/${c.id}/historial`)) });
  const f = (k) => ({ value: form[k] || '', onChange: (e) => setForm({ ...form, [k]: e.target.value }) });

  return (
    <>
      <div className="page-head">
        <h2>Clientes</h2>
        <div className="row">
          {user.rol === 'admin' && <button className="btn ghost" onClick={() => api.download('/reportes/excel/clientes', 'clientes.xlsx').catch((e) => alert(e.message))}><Icon e="📥" /> Excel</button>}
          <button className="btn primary" onClick={() => { setError(''); setForm(vacio); }}>+ Nuevo cliente</button>
        </div>
      </div>
      <div className="row">
        <input className="search grow" placeholder="Buscar por nombre o DNI/RUC…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="seg small-seg">
          <button className={orden === 'frecuentes' ? 'active' : ''} onClick={() => setOrden('frecuentes')}><Icon e="⭐" /> Frecuentes</button>
          <button className={orden === 'nombre' ? 'active' : ''} onClick={() => setOrden('nombre')}>A-Z</button>
        </div>
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Cliente</th><th>DNI/RUC</th><th>Teléfono</th><th className="num">Fiado</th><th className="num">Compras</th><th className="num">Total gastado</th><th>Última compra</th><th></th></tr></thead>
          <tbody>
            {items.map((c) => {
              const nv = nivel(c.compras);
              return (
                <tr key={c.id}>
                  <td><strong>{c.nombre}</strong>{nv && <span className="tag nivel" title={`Cliente ${nv[1]}`}><Icon e={nv[0]} size={13} /> {nv[1]}</span>}</td>
                  <td className="mono">{c.documento ? `${c.tipo_documento || ''} ${c.documento}` : '—'}</td>
                  <td>{c.telefono ? <a className="link" href={`https://wa.me/${c.telefono.replace(/\D/g, '').length === 9 ? '51' : ''}${c.telefono.replace(/\D/g, '')}`} target="_blank" rel="noreferrer"><Icon e="💬" /> {c.telefono}</a> : '—'}</td>
                  <td className="num">{c.limite_credito == null ? <span className="muted">—</span> : c.deuda > 0 ? <span className="danger">debe {soles(c.deuda)}</span> : <span className="ok-text">{c.limite_credito > 0 ? `hasta ${soles(c.limite_credito)}` : 'sin límite'}</span>}</td>
                  <td className="num">{c.compras}</td><td className="num">{soles(c.total_gastado)}</td>
                  <td className="small">{c.ultima_compra ? fecha(c.ultima_compra) : '—'}</td>
                  <td className="actions">
                    <button className="btn ghost sm" onClick={() => verHistorial(c)}>Historial</button>
                    <button className="btn ghost sm" onClick={() => { setError(''); setForm(c); }}>Editar</button>
                  </td>
                </tr>
              );
            })}
            {items.length === 0 && <tr><td colSpan="8" className="muted center">Sin resultados</td></tr>}
          </tbody>
        </table>
      </div>

      {form && (
        <Modal title={form.id ? 'Editar cliente' : 'Nuevo cliente'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="form-grid">
            <label className="full">DNI / RUC
              <DocLookup value={form.documento} onChange={(v) => setForm({ ...form, documento: v })}
                onFound={(d) => setForm((c) => ({ ...c, nombre: d.nombre, direccion: d.direccion || c.direccion }))} />
            </label>
            <label className="full">Nombre o razón social<input required {...f('nombre')} /></label>
            <label>Celular (WhatsApp)<input {...f('telefono')} /></label>
            <label>Email<input type="email" {...f('email')} /></label>
            <label className="full">Dirección<input {...f('direccion')} /></label>
            {user.rol === 'admin' && (
              <label className="full"><Icon e="📒" /> Límite de fiado (S/)
                <input type="number" min="0" step="1" value={form.limite_credito ?? ''} placeholder="Vacío = no se le fía" onChange={(e) => setForm({ ...form, limite_credito: e.target.value })} />
                <span className="small muted">Vacío: no puede comprar al fiado · 0: sin límite · otro valor: deuda máxima permitida</span>
              </label>
            )}
            {error && <div className="alert error full">{error}</div>}
            <div className="full right"><button className="btn primary">Guardar</button></div>
          </form>
        </Modal>
      )}

      {hist && (
        <Modal title={`Historial · ${hist.cliente.nombre}`} onClose={() => setHist(null)} wide>
          <div className="kpis three">
            <div className="kpi"><span>Compras</span><strong>{hist.cliente.compras}</strong></div>
            <div className="kpi"><span>Total gastado</span><strong>{soles(hist.cliente.total_gastado)}</strong></div>
            <div className="kpi"><span>Ticket promedio</span><strong>{soles(hist.cliente.compras ? hist.cliente.total_gastado / hist.cliente.compras : 0)}</strong></div>
          </div>
          {hist.productos_favoritos.length > 0 && (
            <>
              <h3>Productos favoritos</h3>
              <div className="chips">{hist.productos_favoritos.map((p) => <span key={p.nombre} className="chip">{p.nombre} · {p.unidades} u.</span>)}</div>
            </>
          )}
          <h3>Compras</h3>
          <div className="table-wrap scroll">
            <table>
              <thead><tr><th>#</th><th>Fecha</th><th>Sucursal</th><th>Pago</th><th className="num">Total</th></tr></thead>
              <tbody>{hist.ventas.map((v) => (
                <tr key={v.id} className={v.estado === 'anulada' ? 'striked' : ''}><td>{v.id}</td><td>{fecha(v.created_at)}</td><td>{v.sucursal}</td><td>{METODOS[v.metodo_pago]?.label}</td><td className="num">{soles(v.total)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </Modal>
      )}
    </>
  );
}
