import { useEffect, useState } from 'react';
import { api, soles } from '../api.js';
import Modal from '../components/Modal.jsx';
import { DocLookup } from '../components/ui.jsx';

const vacio = { ruc: '', razon_social: '', contacto: '', telefono: '', email: '', direccion: '' };

export default function Proveedores() {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');

  const load = () => api.get('/proveedores').then(setItems);
  useEffect(() => { load(); }, []);

  const save = async (e) => {
    e.preventDefault(); setError('');
    try {
      if (form.id) await api.put(`/proveedores/${form.id}`, form); else await api.post('/proveedores', form);
      setForm(null); load();
    } catch (err) { setError(err.message); }
  };
  const remove = async (p) => { if (confirm(`¿Desactivar a ${p.razon_social}?`)) { await api.del(`/proveedores/${p.id}`); load(); } };
  const f = (k) => ({ value: form[k] || '', onChange: (e) => setForm({ ...form, [k]: e.target.value }) });

  return (
    <>
      <div className="page-head">
        <h2>Proveedores</h2>
        <button className="btn primary" onClick={() => { setError(''); setForm(vacio); }}>+ Nuevo proveedor</button>
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>RUC</th><th>Razón social</th><th>Contacto</th><th>Teléfono</th><th className="num">Compras</th><th className="num">Total comprado</th><th></th></tr></thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id}>
                <td className="mono">{p.ruc || '—'}</td><td><strong>{p.razon_social}</strong></td><td>{p.contacto || '—'}</td><td>{p.telefono || '—'}</td>
                <td className="num">{p.compras}</td><td className="num">{soles(p.total_comprado)}</td>
                <td className="actions">
                  <button className="btn ghost sm" onClick={() => { setError(''); setForm(p); }}>Editar</button>
                  <button className="btn ghost sm" onClick={() => remove(p)}>Desactivar</button>
                </td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan="7" className="muted center">Sin proveedores</td></tr>}
          </tbody>
        </table>
      </div>
      {form && (
        <Modal title={form.id ? 'Editar proveedor' : 'Nuevo proveedor'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="form-grid">
            <label className="full">RUC
              <DocLookup value={form.ruc} onChange={(v) => setForm({ ...form, ruc: v })} onFound={(d) => setForm((c) => ({ ...c, razon_social: d.nombre, direccion: d.direccion || c.direccion }))} />
            </label>
            <label className="full">Razón social<input required {...f('razon_social')} /></label>
            <label>Contacto<input {...f('contacto')} /></label>
            <label>Teléfono<input {...f('telefono')} /></label>
            <label>Email<input type="email" {...f('email')} /></label>
            <label>Dirección<input {...f('direccion')} /></label>
            {error && <div className="alert error full">{error}</div>}
            <div className="full right"><button className="btn primary">Guardar</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
