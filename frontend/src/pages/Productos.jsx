import { useEffect, useState } from 'react';
import { api, soles, cant, resizeImage } from '../api.js';
import { useApp } from '../context.js';
import Modal from '../components/Modal.jsx';
import BarcodeScanner from '../components/BarcodeScanner.jsx';
import { Thumb, Empty } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const vacio = { codigo: '', codigo_barras: '', nombre: '', categoria_id: '', unidad: 'UND', precio: '', costo: '', stock: 0, stock_minimo: 5 };
const presVacia = { nombre: '', factor: '', precio: '', codigo_barras: '' };

export default function Productos() {
  const { user, nombreSucursal } = useApp();
  const isAdmin = user.rol === 'admin';
  const [items, setItems] = useState([]);
  const [cats, setCats] = useState([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState(null);
  const [stockSuc, setStockSuc] = useState([]);
  const [error, setError] = useState('');
  const [nuevaCat, setNuevaCat] = useState('');
  const [subiendo, setSubiendo] = useState(false);
  const [scan, setScan] = useState(false);
  const [vista, setVista] = useState('tabla');
  const [pres, setPres] = useState([]);
  const [nuevaPres, setNuevaPres] = useState(presVacia);

  const load = () => api.get(`/productos?q=${encodeURIComponent(q)}`).then(setItems).catch((e) => setError(e.message));
  useEffect(() => { api.get('/productos/categorias').then(setCats); }, []);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [q]);

  const abrir = (p) => {
    setError('');
    setForm(p ? { ...p, categoria_id: p.categoria_id || '', codigo_barras: p.codigo_barras || '' } : vacio);
    setStockSuc([]); setPres([]); setNuevaPres(presVacia);
    if (p) { api.get(`/productos/${p.id}/stock`).then(setStockSuc); api.get(`/productos/${p.id}/presentaciones`).then(setPres); }
  };

  const save = async (e) => {
    e.preventDefault(); setError('');
    try {
      const body = { ...form, precio: Number(form.precio), costo: Number(form.costo || 0), stock: Number(form.stock || 0), stock_minimo: Number(form.stock_minimo || 0) };
      const p = form.id ? await api.put(`/productos/${form.id}`, body) : await api.post('/productos', body);
      if (form._file) await api.upload(`/productos/${p.id}/imagen`, form._file);
      setForm(null); load();
    } catch (err) { setError(err.message); }
  };

  const elegirImagen = async (file) => {
    if (!file) return;
    setSubiendo(true); setError('');
    try {
      const small = await resizeImage(file);
      if (form.id) {
        const p = await api.upload(`/productos/${form.id}/imagen`, small);
        setForm((f) => ({ ...f, imagen_url: p.imagen_url })); load();
      } else {
        setForm((f) => ({ ...f, _file: small, imagen_url: URL.createObjectURL(small) }));
      }
    } catch (err) { setError(err.message); } finally { setSubiendo(false); }
  };

  const quitarImagen = async () => {
    if (form.id) { await api.del(`/productos/${form.id}/imagen`); load(); }
    setForm((f) => ({ ...f, imagen_url: null, _file: null }));
  };

  const remove = async (p) => {
    if (!confirm(`¿Dar de baja "${p.nombre}"?`)) return;
    await api.del(`/productos/${p.id}`); setForm(null); load();
  };

  const addCat = async () => {
    if (!nuevaCat.trim()) return;
    try { const c = await api.post('/productos/categorias', { nombre: nuevaCat }); setCats([...cats, c]); setForm({ ...form, categoria_id: c.id }); setNuevaCat(''); }
    catch (err) { setError(err.message); }
  };

  const agregarPres = async () => {
    setError('');
    try {
      const r = await api.post(`/productos/${form.id}/presentaciones`, { ...nuevaPres, factor: Number(nuevaPres.factor), precio: Number(nuevaPres.precio) });
      setPres([...pres, r]); setNuevaPres(presVacia); load();
    } catch (e) { setError(e.message); }
  };
  const quitarPres = async (pr) => { await api.del(`/productos/${form.id}/presentaciones/${pr.id}`); setPres(pres.filter((x) => x.id !== pr.id)); load(); };

  const margen = form && Number(form.precio) > 0 ? Math.round(((Number(form.precio) - Number(form.costo || 0)) / Number(form.precio)) * 1000) / 10 : null;

  return (
    <>
      <div className="page-head">
        <div><h2>Productos</h2><p className="muted sub">Stock mostrado: {nombreSucursal}</p></div>
        <div className="row">
          <div className="seg small-seg">
            <button className={vista === 'tabla' ? 'active' : ''} onClick={() => setVista('tabla')}><Icon e="☰" /></button>
            <button className={vista === 'grid' ? 'active' : ''} onClick={() => setVista('grid')}><Icon e="▦" /></button>
          </div>
          {isAdmin && <button className="btn primary" onClick={() => abrir(null)}>+ Nuevo producto</button>}
        </div>
      </div>
      <input className="search" placeholder="Buscar por nombre, código o código de barras…" value={q} onChange={(e) => setQ(e.target.value)} />
      {error && !form && <div className="alert error">{error}</div>}

      {vista === 'grid' ? (
        <div className="catalog-grid">
          {items.map((p) => (
            <div key={p.id} className="catalog-card" onClick={() => isAdmin && abrir(p)}>
              <Thumb src={p.imagen_url} name={p.nombre} cat={p.categoria} size={120} />
              <div className="catalog-body">
                <div className="small muted mono">{p.codigo}</div>
                <strong>{p.nombre}</strong>
                <div className="row between"><span className="price">{soles(p.precio)}{p.unidad !== 'UND' && `/${p.unidad.toLowerCase()}`}</span><span className={`small ${p.stock <= p.stock_minimo ? 'danger' : 'muted'}`}>Stock {cant(p.stock, p.unidad)}</span></div>
              </div>
            </div>
          ))}
          {items.length === 0 && <Empty>Sin resultados</Empty>}
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead><tr><th></th><th>Código</th><th>Nombre</th><th>Categoría</th><th className="num">Precio</th>{isAdmin && <th className="num">Margen</th>}<th className="num">Stock</th>{isAdmin && <th></th>}</tr></thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td><Thumb src={p.imagen_url} name={p.nombre} cat={p.categoria} size={38} radius={10} /></td>
                  <td className="mono">{p.codigo}{p.codigo_barras && <div className="small muted">▮▯▮ {p.codigo_barras}</div>}</td>
                  <td>{p.nombre}</td><td>{p.categoria || '—'}</td>
                  <td className="num">{soles(p.precio)}</td>
                  {isAdmin && <td className="num muted">{Number(p.precio) > 0 ? `${Math.round(((p.precio - p.costo) / p.precio) * 100)}%` : '—'}</td>}
                  <td className={`num ${p.stock <= p.stock_minimo ? 'danger' : ''}`}>{cant(p.stock, p.unidad)}{p.presentaciones?.length > 0 && <div className="small muted">+{p.presentaciones.length} present.</div>}</td>
                  {isAdmin && <td className="actions"><button className="btn ghost sm" onClick={() => abrir(p)}>Editar</button></td>}
                </tr>
              ))}
              {items.length === 0 && <tr><td colSpan="8" className="muted center">Sin resultados</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <Modal title={form.id ? 'Editar producto' : 'Nuevo producto'} onClose={() => setForm(null)} wide>
          <form onSubmit={save} className="product-form">
            <div className="img-box">
              <Thumb src={form.imagen_url} name={form.nombre} cat={form.categoria} size={150} />
              <label className="btn ghost sm file-btn">
                {subiendo ? 'Subiendo…' : 'Foto'}
                <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => elegirImagen(e.target.files[0])} />
              </label>
              {form.imagen_url && <button type="button" className="btn ghost sm" onClick={quitarImagen}>Quitar foto</button>}
              <p className="small muted center">Se guarda en Amazon S3</p>
            </div>
            <div className="form-grid">
              <label>Código interno<input required value={form.codigo} onChange={(e) => setForm({ ...form, codigo: e.target.value })} /></label>
              <label>Código de barras
                <div className="row nowrap">
                  <input value={form.codigo_barras} onChange={(e) => setForm({ ...form, codigo_barras: e.target.value })} placeholder="EAN-13 / UPC" />
                  <button type="button" className="btn ghost sm" onClick={() => setScan(true)}><Icon e="📷" /></button>
                </div>
              </label>
              <label className="full">Nombre<input required value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></label>
              <label>Categoría
                <select value={form.categoria_id} onChange={(e) => setForm({ ...form, categoria_id: e.target.value })}>
                  <option value="">— Sin categoría —</option>
                  {cats.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </label>
              <label>Nueva categoría
                <div className="row nowrap"><input value={nuevaCat} onChange={(e) => setNuevaCat(e.target.value)} placeholder="Opcional" /><button type="button" className="btn ghost sm" onClick={addCat}>Añadir</button></div>
              </label>
              <label>Unidad de venta
                <select value={form.unidad} onChange={(e) => setForm({ ...form, unidad: e.target.value })}>
                  <option value="UND">Unidad (enteros)</option>
                  <option value="KG">Kilogramo (granel)</option>
                  <option value="LT">Litro (granel)</option>
                </select>
              </label>
              <label>Precio de venta {form.unidad === 'UND' ? '(inc. IGV)' : `por ${form.unidad.toLowerCase()}`}<input type="number" step="0.01" min="0" required value={form.precio} onChange={(e) => setForm({ ...form, precio: e.target.value })} /></label>
              <label>Costo<input type="number" step="0.01" min="0" value={form.costo} onChange={(e) => setForm({ ...form, costo: e.target.value })} /></label>
              {margen !== null && <div className={`full small ${margen < 10 ? 'danger' : 'ok-text'}`}>Margen: {margen}% · Ganancia por unidad: {soles(Number(form.precio) - Number(form.costo || 0))}</div>}
              {!form.id && <label>Stock inicial ({nombreSucursal})<input type="number" min="0" step={form.unidad === 'UND' ? 1 : 0.001} value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} /></label>}
              <label>Stock mínimo (alerta)<input type="number" min="0" value={form.stock_minimo} onChange={(e) => setForm({ ...form, stock_minimo: e.target.value })} /></label>
              {form.id && (
                <div className="full pres-editor">
                  <div className="field-label">Presentaciones (paquete, caja, six-pack…)</div>
                  {pres.map((pr) => (
                    <div key={pr.id} className="pres-row">
                      <strong>{pr.nombre}</strong><span>{cant(pr.factor)} {form.unidad.toLowerCase()}</span><span>{soles(pr.precio)}</span>
                      <span className="small muted">{pr.codigo_barras || ''}</span>
                      <span className="small ok-text">{Number(form.precio) * pr.factor > pr.precio ? `ahorra ${soles(Number(form.precio) * pr.factor - pr.precio)}` : ''}</span>
                      <button type="button" className="icon-btn" onClick={() => quitarPres(pr)}><Icon e="✕" /></button>
                    </div>
                  ))}
                  <div className="pres-row new">
                    <input placeholder="Nombre (Caja x12)" value={nuevaPres.nombre} onChange={(e) => setNuevaPres({ ...nuevaPres, nombre: e.target.value })} />
                    <input type="number" min="0.001" step="any" placeholder="Unid." value={nuevaPres.factor} onChange={(e) => setNuevaPres({ ...nuevaPres, factor: e.target.value })} />
                    <input type="number" min="0" step="0.01" placeholder="Precio S/" value={nuevaPres.precio} onChange={(e) => setNuevaPres({ ...nuevaPres, precio: e.target.value })} />
                    <input placeholder="Cód. barras" value={nuevaPres.codigo_barras} onChange={(e) => setNuevaPres({ ...nuevaPres, codigo_barras: e.target.value })} />
                    <button type="button" className="btn ghost sm" disabled={!nuevaPres.nombre || !nuevaPres.factor || nuevaPres.precio === ''} onClick={agregarPres}>Agregar</button>
                  </div>
                </div>
              )}
              {stockSuc.length > 0 && (
                <div className="full stock-suc">
                  {stockSuc.map((s) => <span key={s.sucursal_id} className="chip"><Icon e="🏪" /> {s.sucursal}: <strong>{cant(s.stock, form.unidad)}</strong></span>)}
                </div>
              )}
              {error && <div className="alert error full">{error}</div>}
              <div className="full row between">
                {form.id ? <button type="button" className="btn ghost danger-text" onClick={() => remove(form)}>Dar de baja</button> : <span />}
                <button className="btn primary">Guardar</button>
              </div>
            </div>
          </form>
        </Modal>
      )}
      {scan && <BarcodeScanner onDetected={(c) => { setScan(false); setForm((f) => ({ ...f, codigo_barras: c })); }} onClose={() => setScan(false)} />}
    </>
  );
}
