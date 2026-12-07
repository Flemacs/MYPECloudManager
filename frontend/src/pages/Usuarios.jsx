import { useEffect, useState } from 'react';
import { api, fecha } from '../api.js';
import { useApp } from '../context.js';
import Modal from '../components/Modal.jsx';

export default function Usuarios() {
  const { sucursales } = useApp();
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');

  const load = () => api.get('/usuarios').then(setItems);
  useEffect(() => { load(); }, []);

  const save = async (e) => {
    e.preventDefault(); setError('');
    try {
      const body = { nombre: form.nombre, rol: form.rol, sucursal_id: Number(form.sucursal_id) };
      if (form.id) { if (form.password) body.password = form.password; await api.put(`/usuarios/${form.id}`, body); }
      else await api.post('/usuarios', { ...body, email: form.email, password: form.password });
      setForm(null); load();
    } catch (err) { setError(err.message); }
  };
  const toggle = async (u) => { try { await api.put(`/usuarios/${u.id}`, { activo: !u.activo }); load(); } catch (e) { alert(e.message); } };

  return (
    <>
      <div className="page-head">
        <h2>Usuarios y roles</h2>
        <button className="btn primary" onClick={() => { setError(''); setForm({ nombre: '', email: '', password: '', rol: 'vendedor', sucursal_id: sucursales[0]?.id || 1 }); }}>+ Nuevo usuario</button>
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Usuario</th><th>Rol</th><th>Sucursal</th><th>Estado</th><th>Creado</th><th></th></tr></thead>
          <tbody>{items.map((u) => (
            <tr key={u.id}>
              <td><div className="row nowrap"><div className="avatar sm">{u.nombre.slice(0, 1)}</div><div><strong>{u.nombre}</strong><div className="small muted">{u.email}</div></div></div></td>
              <td><span className={`tag ${u.rol}`}>{u.rol}</span></td>
              <td>{u.sucursal || '—'}</td>
              <td>{u.activo ? <span className="tag completada">Activo</span> : <span className="tag anulada">Inactivo</span>}</td>
              <td className="small">{fecha(u.created_at)}</td>
              <td className="actions">
                <button className="btn ghost sm" onClick={() => { setError(''); setForm({ ...u, password: '', sucursal_id: u.sucursal_id || 1 }); }}>Editar</button>
                <button className="btn ghost sm" onClick={() => toggle(u)}>{u.activo ? 'Desactivar' : 'Activar'}</button>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>

      {form && (
        <Modal title={form.id ? 'Editar usuario' : 'Nuevo usuario'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="form-grid">
            <label>Nombre<input required value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></label>
            <label>Email<input type="email" required disabled={!!form.id} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
            <label>Rol
              <select value={form.rol} onChange={(e) => setForm({ ...form, rol: e.target.value })}>
                <option value="vendedor">Vendedor</option>
                <option value="admin">Administrador</option>
              </select>
            </label>
            <label>Sucursal
              <select value={form.sucursal_id} onChange={(e) => setForm({ ...form, sucursal_id: e.target.value })}>
                {sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
              </select>
            </label>
            <label className="full">{form.id ? 'Nueva contraseña (opcional)' : 'Contraseña'}
              <input type="password" minLength="6" required={!form.id} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </label>
            {error && <div className="alert error full">{error}</div>}
            <div className="full right"><button className="btn primary">Guardar</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
