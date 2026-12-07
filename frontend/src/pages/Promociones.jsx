import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Modal from '../components/Modal.jsx';
import { Empty } from '../components/ui.jsx';

const vacio = { nombre: '', tipo: 'porcentaje', alcance: 'producto', producto_id: '', categoria_id: '', valor: 10, lleva: 3, paga: 2, desde: '', hasta: '', activo: true };
const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());

function estado(p) {
  if (!p.activo) return ['Inactiva', 'anulada'];
  if (p.hasta && p.hasta < hoy()) return ['Vencida', 'anulada'];
  if (p.desde && p.desde > hoy()) return ['Programada', 'salida'];
  return ['Vigente', 'completada'];
}

export default function Promociones() {
  const [items, setItems] = useState([]);
  const [productos, setProductos] = useState([]);
  const [cats, setCats] = useState([]);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');

  const load = () => api.get('/promociones').then(setItems);
  useEffect(() => { load(); api.get('/productos').then(setProductos); api.get('/productos/categorias').then(setCats); }, []);

  const abrir = (p) => {
    setError('');
    setForm(p ? { ...p, alcance: p.producto_id ? 'producto' : 'categoria', producto_id: p.producto_id || '', categoria_id: p.categoria_id || '', valor: p.valor ?? 10, lleva: p.lleva ?? 3, paga: p.paga ?? 2, desde: p.desde || '', hasta: p.hasta || '' } : vacio);
  };
  const save = async (e) => {
    e.preventDefault(); setError('');
    if (form.desde && form.hasta && form.desde > form.hasta) return setError('La fecha "Desde" no puede ser posterior a "Hasta"');
    const body = { ...form, producto_id: form.alcance === 'producto' ? form.producto_id : null, categoria_id: form.alcance === 'categoria' ? form.categoria_id : null };
    try { if (form.id) await api.put(`/promociones/${form.id}`, body); else await api.post('/promociones', body); setForm(null); load(); }
    catch (err) { setError(err.message); }
  };
  const toggle = async (p) => { await api.put(`/promociones/${p.id}`, { ...p, activo: !p.activo }); load(); };
  const f = (k) => ({ value: form[k] ?? '', onChange: (e) => setForm({ ...form, [k]: e.target.value }) });
  const regla = (p) => (p.tipo === 'porcentaje' ? `${p.valor}% de descuento` : `Lleva ${p.lleva}, paga ${p.paga}`);

  return (
    <>
      <div className="page-head">
        <h2>Promociones</h2>
        <button className="btn primary" onClick={() => abrir(null)}>+ Nueva promoción</button>
      </div>
      <div className="promo-grid">
        {items.map((p) => {
          const [et, cls] = estado(p);
          return (
            <div key={p.id} className={`promo-card ${!p.activo ? 'off' : ''}`}>
              <div className="row between"><span className={`tag ${cls}`}>{et}</span><span className="promo-rule">{p.tipo === 'porcentaje' ? `−${p.valor}%` : `${p.lleva}x${p.paga}`}</span></div>
              <strong>{p.nombre}</strong>
              <div className="small muted">{regla(p)} · {p.producto ? `Producto: ${p.producto}` : `Categoría: ${p.categoria}`}</div>
              <div className="small muted">{p.desde || p.hasta ? `${p.desde || '…'} → ${p.hasta || '…'}` : 'Sin fecha límite'}</div>
              <div className="row">
                <button className="btn ghost sm" onClick={() => abrir(p)}>Editar</button>
                <button className="btn ghost sm" onClick={() => toggle(p)}>{p.activo ? 'Desactivar' : 'Activar'}</button>
              </div>
            </div>
          );
        })}
        {items.length === 0 && <Empty icon="🏷️">Crea tu primera promoción: 3x2, 10% en bebidas…</Empty>}
      </div>
      <p className="small muted">Las promociones se aplican automáticamente en el punto de venta y en las cotizaciones. Si un producto tiene varias, se aplica la que más ahorra.</p>

      {form && (
        <Modal title={form.id ? 'Editar promoción' : 'Nueva promoción'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="form-grid">
            <label className="full">Nombre<input required {...f('nombre')} placeholder="Ej.: 3x2 en gaseosas" /></label>
            <div className="full">
              <div className="field-label">Tipo</div>
              <div className="seg">
                <button type="button" className={form.tipo === 'porcentaje' ? 'active' : ''} onClick={() => setForm({ ...form, tipo: 'porcentaje' })}>% de descuento</button>
                <button type="button" className={form.tipo === 'nxm' ? 'active' : ''} onClick={() => setForm({ ...form, tipo: 'nxm' })}>Lleva N, paga M</button>
              </div>
            </div>
            {form.tipo === 'porcentaje'
              ? <label>Porcentaje (%)<input type="number" min="1" max="100" required {...f('valor')} /></label>
              : <><label>Lleva<input type="number" min="2" required {...f('lleva')} /></label><label>Paga<input type="number" min="1" required {...f('paga')} /></label></>}
            <div className="full">
              <div className="field-label">Aplica a</div>
              <div className="seg">
                <button type="button" className={form.alcance === 'producto' ? 'active' : ''} onClick={() => setForm({ ...form, alcance: 'producto' })}>Un producto</button>
                <button type="button" className={form.alcance === 'categoria' ? 'active' : ''} onClick={() => setForm({ ...form, alcance: 'categoria' })}>Una categoría</button>
              </div>
            </div>
            {form.alcance === 'producto' ? (
              <label className="full">Producto<select required {...f('producto_id')}><option value="">Selecciona…</option>{productos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
            ) : (
              <label className="full">Categoría<select required {...f('categoria_id')}><option value="">Selecciona…</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
            )}
            <label>Desde (opcional)<input type="date" {...f('desde')} max={form.hasta || undefined} /></label>
            <label>Hasta (opcional)<input type="date" {...f('hasta')} min={form.desde || undefined} /></label>
            {form.tipo === 'nxm' && <p className="full small muted">N x M aplica a unidades sueltas (no a paquetes ni granel).</p>}
            {error && <div className="alert error full">{error}</div>}
            <div className="full right"><button className="btn primary">Guardar</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
