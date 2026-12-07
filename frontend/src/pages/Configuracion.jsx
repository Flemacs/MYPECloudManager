import { useEffect, useState } from 'react';
import { api, resizeImage } from '../api.js';
import { useApp, applyTheme } from '../context.js';
import { Thumb } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const COLORES = ['#1f6feb', '#0f9d58', '#d93025', '#f29900', '#8e24aa', '#00897b', '#e8710a', '#3949ab'];

export default function Configuracion() {
  const { reloadBrand, reloadSucursales, sucursales } = useApp();
  const [cfg, setCfg] = useState(null);
  const [series, setSeries] = useState([]);
  const [msg, setMsg] = useState(null);
  const [nuevaSuc, setNuevaSuc] = useState({ nombre: '', direccion: '' });

  const load = () => { api.get('/config').then(setCfg); api.get('/config/series').then(setSeries); };
  useEffect(load, []);

  const flash = (ok, text) => { setMsg({ ok, text }); setTimeout(() => setMsg(null), 3500); };
  const set = (k) => ({ value: cfg[k] ?? '', onChange: (e) => setCfg({ ...cfg, [k]: e.target.value }) });

  const guardar = async (e) => {
    e.preventDefault();
    try { await api.put('/config', cfg); await reloadBrand(); flash(true, 'Configuración guardada'); } catch (err) { flash(false, err.message); }
  };
  const subirLogo = async (file) => {
    if (!file) return;
    try { const r = await api.upload('/config/logo', await resizeImage(file, 400, 0.9)); setCfg({ ...cfg, logo_url: r.logo_url }); reloadBrand(); flash(true, 'Logo actualizado'); }
    catch (err) { flash(false, err.message); }
  };
  const probarCorreo = async () => {
    try { await api.put('/config', cfg); const r = await api.post('/config/probar-correo'); flash(r.sent, r.sent ? 'Correo de prueba enviado' : `No enviado: ${r.reason}`); }
    catch (err) { flash(false, err.message); }
  };
  const guardarSerie = async (s) => {
    try { await api.put(`/config/series/${s.id}`, { serie: s.serie, ultimo_numero: Number(s.ultimo_numero) }); flash(true, `Serie ${s.serie} guardada`); load(); }
    catch (err) { flash(false, err.message); }
  };
  const crearSucursal = async (e) => {
    e.preventDefault();
    try { await api.post('/config/sucursales', nuevaSuc); setNuevaSuc({ nombre: '', direccion: '' }); reloadSucursales(); flash(true, 'Sucursal creada'); }
    catch (err) { flash(false, err.message); }
  };
  const toggleSuc = async (s) => { await api.put(`/config/sucursales/${s.id}`, { ...s, activo: !s.activo }); reloadSucursales(); };

  if (!cfg) return <p className="muted">Cargando…</p>;
  const integ = cfg.integraciones;

  return (
    <>
      <h2>Configuración</h2>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'} toast`}>{msg.text}</div>}

      <form onSubmit={guardar}>
        <div className="grid-2">
          <section className="card">
            <h3><Icon e="🏪" /> Datos del negocio</h3>
            <div className="form-grid">
              <label className="full">Nombre comercial<input required {...set('nombre_negocio')} /></label>
              <label className="full">Razón social<input {...set('razon_social')} /></label>
              <label>RUC<input maxLength="11" {...set('ruc')} /></label>
              <label>Teléfono<input {...set('telefono')} /></label>
              <label className="full">Dirección fiscal<input {...set('direccion')} /></label>
              <label className="full">Email<input type="email" {...set('email')} /></label>
              <label className="full">Mensaje al pie del ticket<input {...set('mensaje_ticket')} /></label>
            </div>
          </section>

          <section className="card">
            <h3><Icon e="🎨" /> Marca y apariencia</h3>
            <div className="logo-row">
              {cfg.logo_url ? <img src={cfg.logo_url} alt="logo" className="logo-preview" /> : <Thumb size={80} />}
              <label className="btn ghost sm file-btn">Subir logo<input type="file" accept="image/*" hidden onChange={(e) => subirLogo(e.target.files[0])} /></label>
            </div>
            <div className="field-label">Color principal</div>
            <div className="colors">
              {COLORES.map((c) => (
                <button type="button" key={c} className={`swatch ${cfg.color_primario === c ? 'active' : ''}`} style={{ background: c }}
                  onClick={() => { setCfg({ ...cfg, color_primario: c }); applyTheme({ color: c }); }} />
              ))}
              <input type="color" value={cfg.color_primario} onChange={(e) => { setCfg({ ...cfg, color_primario: e.target.value }); applyTheme({ color: e.target.value }); }} />
            </div>
            <p className="small muted">El modo oscuro lo elige cada usuario con el botón <Icon e="🌙" /> del menú.</p>

            <h3 style={{ marginTop: 22 }}><Icon e="⚙️" /> Operación</h3>
            <label className="check"><input type="checkbox" checked={cfg.requiere_caja} onChange={(e) => setCfg({ ...cfg, requiere_caja: e.target.checked })} /> Exigir caja abierta para vender</label>
            <div className="form-grid">
              <label>IGV (%)<input type="number" step="0.01" min="0" {...set('igv_porcentaje')} /></label>
              <label>Descuento máx. vendedor (%)<input type="number" step="1" min="0" max="100" {...set('max_descuento_vendedor')} /></label>
              <label>Alertar vencimientos (días antes)<input type="number" min="1" {...set('dias_alerta_vencimiento')} /></label>
              <label>Validez de cotizaciones (días)<input type="number" min="1" {...set('validez_cotizacion')} /></label>
            </div>
            <label>Correo para alertas de stock bajo
              <div className="row nowrap"><input type="email" {...set('alerta_email')} placeholder="dueño@negocio.pe" /><button type="button" className="btn ghost sm" onClick={probarCorreo}>Probar</button></div>
            </label>
          </section>
        </div>
        <div className="right sticky-save"><button className="btn primary lg">Guardar configuración</button></div>
      </form>

      <div className="grid-2">
        <section className="card">
          <h3><Icon e="🏬" /> Sucursales</h3>
          <table>
            <tbody>{sucursales.map((s) => (
              <tr key={s.id}><td><strong>{s.nombre}</strong><div className="small muted">{s.direccion}</div></td>
                <td>{s.activo ? <span className="tag completada">Activa</span> : <span className="tag anulada">Inactiva</span>}</td>
                <td className="actions"><button className="btn ghost sm" onClick={() => toggleSuc(s)}>{s.activo ? 'Desactivar' : 'Activar'}</button></td></tr>
            ))}</tbody>
          </table>
          <form onSubmit={crearSucursal} className="row nowrap" style={{ marginTop: 12 }}>
            <input required placeholder="Nombre" value={nuevaSuc.nombre} onChange={(e) => setNuevaSuc({ ...nuevaSuc, nombre: e.target.value })} />
            <input placeholder="Dirección" value={nuevaSuc.direccion} onChange={(e) => setNuevaSuc({ ...nuevaSuc, direccion: e.target.value })} />
            <button className="btn primary sm">Agregar</button>
          </form>
        </section>

        <section className="card">
          <h3><Icon e="🧾" /> Series de comprobantes</h3>
          <table>
            <thead><tr><th>Tipo</th><th>Serie</th><th>Último N°</th><th></th></tr></thead>
            <tbody>{series.map((s, i) => (
              <tr key={s.id}>
                <td>{{ boleta: 'Boleta', factura: 'Factura', nc_boleta: 'N. crédito (boleta)', nc_factura: 'N. crédito (factura)' }[s.tipo]}</td>
                <td><input value={s.serie} maxLength="4" style={{ width: 80 }} onChange={(e) => setSeries(series.map((x, j) => (j === i ? { ...x, serie: e.target.value.toUpperCase() } : x)))} /></td>
                <td><input type="number" min="0" value={s.ultimo_numero} style={{ width: 100 }} onChange={(e) => setSeries(series.map((x, j) => (j === i ? { ...x, ultimo_numero: e.target.value } : x)))} /></td>
                <td><button className="btn ghost sm" onClick={() => guardarSerie(s)}>Guardar</button></td>
              </tr>
            ))}</tbody>
          </table>
          <p className="small muted">En la cuenta demo de Nubefact usa las series de prueba que te asignen.</p>
        </section>
      </div>

      <section className="card">
        <h3><Icon e="☁️" /> Integraciones en la nube</h3>
        <div className="integ-grid">
          <div className="integ ok"><span><Icon e="🗄️" /></span><div><strong>Almacenamiento de imágenes</strong><div className="small muted mono">{integ.almacenamiento}</div></div></div>
          <div className={`integ ${integ.smtp ? 'ok' : 'off'}`}><span><Icon e="📧" /></span><div><strong>Correo (SMTP / Amazon SES)</strong><div className="small muted">{integ.smtp ? 'Configurado' : 'No configurado: define SMTP_HOST en .env'}</div></div></div>
          <div className={`integ ${integ.facturacion_electronica ? 'ok' : 'off'}`}><span><Icon e="🧾" /></span><div><strong>Facturación electrónica SUNAT</strong><div className="small muted">{integ.facturacion_electronica ? 'Conectado a Nubefact' : 'Modo demostración: define NUBEFACT_URL y NUBEFACT_TOKEN'}</div></div></div>
          <div className={`integ ${integ.consulta_documentos ? 'ok' : 'off'}`}><span><Icon e="🔍" /></span><div><strong>Consulta DNI / RUC</strong><div className="small muted">{integ.consulta_documentos ? 'Configurado' : 'No configurado: define DOCS_API_TOKEN'}</div></div></div>
        </div>
      </section>
    </>
  );
}
