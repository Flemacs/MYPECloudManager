import { useEffect, useState } from 'react';
import { api, soles, fecha, METODOS, METODOS_ABONO } from '../api.js';
import { useApp } from '../context.js';
import Modal from '../components/Modal.jsx';
import { Kpi, Empty } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

// Fiados / cuentas por cobrar
export default function Creditos() {
  const { brand, sucursal } = useApp();
  const [data, setData] = useState(null);
  const [cuenta, setCuenta] = useState(null);
  const [abono, setAbono] = useState({ monto: '', metodo_pago: 'efectivo' });
  const [msg, setMsg] = useState(null);

  const load = () => api.get('/creditos').then(setData);
  useEffect(() => { load(); }, []);

  const abrir = async (id) => { setMsg(null); setAbono({ monto: '', metodo_pago: 'efectivo' }); setCuenta(await api.get(`/creditos/${id}`)); };
  const registrar = async (e) => {
    e.preventDefault(); setMsg(null);
    try {
      const r = await api.post(`/creditos/${cuenta.cliente.id}/abonos`, { monto: Number(abono.monto), metodo_pago: abono.metodo_pago });
      setMsg({ ok: true, text: `Abono de ${soles(r.monto)} registrado. Saldo: ${soles(r.deuda_restante)}` });
      setCuenta(await api.get(`/creditos/${cuenta.cliente.id}`)); load(); setAbono({ ...abono, monto: '' });
    } catch (err) { setMsg({ ok: false, text: err.message }); }
  };
  const recordatorio = (c, deuda) => {
    const tel = String(c.telefono || '').replace(/\D/g, '');
    const texto = `Hola ${c.nombre.split(' ')[0]}, te saluda ${brand.nombre_negocio}. Te recordamos que tienes un saldo pendiente de *${soles(deuda)}*. ¡Gracias por tu preferencia!`;
    return `https://wa.me/${tel.length === 9 ? `51${tel}` : tel}?text=${encodeURIComponent(texto)}`;
  };

  if (!data) return <p className="muted">Cargando…</p>;
  const vencidos = data.clientes.filter((c) => c.dias_antiguedad > 30);

  return (
    <>
      <h2>Fiados · cuentas por cobrar</h2>
      <div className="kpis three">
        <Kpi icon="📒" tone="warn" label="Total por cobrar" value={soles(data.total)} hint={`${data.clientes.length} clientes`} />
        <Kpi icon="⏰" label="Deudas de más de 30 días" value={vencidos.length} hint={soles(vencidos.reduce((s, c) => s + c.deuda, 0))} />
        <Kpi icon="💡" label="Cómo fiar" value="Método Fiado" hint="Habilita el límite en Clientes" />
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Cliente</th><th>Teléfono</th><th className="num">Deuda</th><th className="num">Límite</th><th>Desde</th><th>Último abono</th><th></th></tr></thead>
          <tbody>
            {data.clientes.map((c) => (
              <tr key={c.id}>
                <td><strong>{c.nombre}</strong><div className="small muted">{c.ventas_pendientes} venta(s) pendientes</div></td>
                <td>{c.telefono || '—'}</td>
                <td className="num danger">{soles(c.deuda)}</td>
                <td className="num">{c.limite_credito > 0 ? soles(c.limite_credito) : 'Sin límite'}</td>
                <td className="small">{fecha(c.desde)}<div className={c.dias_antiguedad > 30 ? 'danger' : 'muted'}>{c.dias_antiguedad} días</div></td>
                <td className="small">{c.ultimo_abono ? fecha(c.ultimo_abono) : '—'}</td>
                <td className="actions">
                  {c.telefono && <a className="btn whatsapp sm" href={recordatorio(c, c.deuda)} target="_blank" rel="noreferrer"><Icon e="💬" /> Recordar</a>}
                  <button className="btn primary sm" onClick={() => abrir(c.id)}>Cobrar</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data.clientes.length === 0 && <Empty icon="🎉">Nadie te debe. ¡Todas las cuentas al día!</Empty>}
      </div>

      {cuenta && (
        <Modal title={`Estado de cuenta · ${cuenta.cliente.nombre}`} onClose={() => setCuenta(null)} wide>
          <div className="kpis three">
            <div className="kpi warn"><span>Deuda actual</span><strong>{soles(cuenta.deuda)}</strong></div>
            <div className="kpi"><span>Límite</span><strong>{cuenta.cliente.limite_credito > 0 ? soles(cuenta.cliente.limite_credito) : 'Sin límite'}</strong></div>
            <div className="kpi good"><span>Disponible</span><strong>{cuenta.disponible != null ? soles(cuenta.disponible) : '—'}</strong></div>
          </div>
          {cuenta.deuda > 0 && (sucursal === 'all' ? <div className="alert warn">Selecciona una sucursal para registrar cobros.</div> : (
            <form onSubmit={registrar} className="abono-form">
              <label>Monto a abonar (S/)
                <input type="number" min="0.10" step="0.10" max={cuenta.deuda} required autoFocus value={abono.monto} onChange={(e) => setAbono({ ...abono, monto: e.target.value })} />
              </label>
              <div className="chips">
                <button type="button" className="chip" onClick={() => setAbono({ ...abono, monto: String(cuenta.deuda) })}>Todo ({soles(cuenta.deuda)})</button>
                <button type="button" className="chip" onClick={() => setAbono({ ...abono, monto: (cuenta.deuda / 2).toFixed(2) })}>La mitad</button>
              </div>
              <div className="pay-methods">
                {METODOS_ABONO.map((k) => <button type="button" key={k} className={`pay ${abono.metodo_pago === k ? 'active' : ''}`} onClick={() => setAbono({ ...abono, metodo_pago: k })}><Icon e={METODOS[k].icon} size={20} />{METODOS[k].label}</button>)}
              </div>
              <button className="btn primary block">Registrar abono</button>
            </form>
          ))}
          {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
          <div className="grid-2">
            <div>
              <h3>Ventas al fiado</h3>
              <table><thead><tr><th>#</th><th>Fecha</th><th className="num">Total</th><th className="num">Saldo</th></tr></thead>
                <tbody>{cuenta.ventas.map((v) => <tr key={v.id}><td>{v.id}</td><td className="small">{fecha(v.created_at)}</td><td className="num">{soles(v.total)}</td><td className={`num ${v.saldo > 0 ? 'danger' : 'ok-text'}`}>{v.saldo > 0 ? soles(v.saldo) : 'Pagado'}</td></tr>)}</tbody>
              </table>
            </div>
            <div>
              <h3>Abonos</h3>
              {cuenta.pagos.length === 0 ? <p className="muted small">Sin abonos todavía.</p> : (
                <table><thead><tr><th>Fecha</th><th>Venta</th><th>Medio</th><th className="num">Monto</th></tr></thead>
                  <tbody>{cuenta.pagos.map((p) => <tr key={p.id}><td className="small">{fecha(p.created_at)}</td><td>#{p.venta_id}</td><td><Icon e={METODOS[p.metodo_pago]?.icon} /></td><td className="num ok-text">{soles(p.monto)}</td></tr>)}</tbody>
                </table>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
