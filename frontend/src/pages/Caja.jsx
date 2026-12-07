import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, soles, fecha, METODOS } from '../api.js';
import { useApp } from '../context.js';
import Modal from '../components/Modal.jsx';
import { Kpi, Empty } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

export default function Caja() {
  const { user, sucursal } = useApp();
  const [actual, setActual] = useState(undefined);
  const [historial, setHistorial] = useState([]);
  const [apertura, setApertura] = useState('');
  const [cierre, setCierre] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [detalle, setDetalle] = useState(null);
  const [error, setError] = useState('');

  const load = () => {
    api.get('/cajas/actual').then(setActual).catch(() => setActual(null));
    api.get('/cajas').then(setHistorial);
  };
  useEffect(load, []);

  const abrir = async () => {
    setError('');
    try { await api.post('/cajas/abrir', { monto_apertura: Number(apertura || 0) }); setApertura(''); load(); } catch (e) { setError(e.message); }
  };

  const cerrar = async (e) => {
    e.preventDefault(); setError('');
    try {
      const r = await api.post(`/cajas/${actual.id}/cerrar`, cierre);
      setResultado(r); setCierre(null); load();
    } catch (err) { setError(err.message); }
  };

  const contado = Number(cierre?.monto_contado || 0);
  const dif = cierre ? Math.round((contado - Number(actual.esperado_efectivo)) * 100) / 100 : 0;

  return (
    <>
      <h2>Caja</h2>
      {error && <div className="alert error">{error}</div>}
      {sucursal === 'all' ? <div className="alert warn">Selecciona una sucursal para operar la caja.</div> : actual === undefined ? <p className="muted">Cargando…</p> : !actual ? (
        <div className="card center-box">
          <div className="big-ico"><Icon e="🔒" /></div>
          <h3>No tienes una caja abierta</h3>
          <div className="row center-row">
            <input type="number" min="0" step="0.10" placeholder="Monto inicial S/" value={apertura} onChange={(e) => setApertura(e.target.value)} style={{ maxWidth: 200 }} />
            <button className="btn primary" onClick={abrir}>Abrir caja</button>
          </div>
        </div>
      ) : (
        <>
          <div className="card caja-head">
            <div>
              <span className="tag completada">● Abierta</span>
              <h3 style={{ margin: '8px 0 2px' }}>Caja #{actual.id} · {actual.sucursal}</h3>
              <div className="muted small">Abierta {fecha(actual.abierta_at)} por {actual.usuario}</div>
            </div>
            <div className="row">
              <Link to="/nueva-venta" className="btn ghost"><Icon e="🛒" /> Vender</Link>
              <button className="btn primary" onClick={() => setCierre({ monto_contado: '', observacion: '' })}>Cerrar caja</button>
            </div>
          </div>
          <div className="kpis">
            <Kpi icon="🔓" label="Monto inicial" value={soles(actual.monto_apertura)} />
            <Kpi icon="🧾" label="Total vendido" value={soles(actual.total_ventas)} hint={`${actual.por_metodo.reduce((s, m) => s + m.operaciones, 0)} operaciones`} />
            <Kpi icon="💵" label="Ventas en efectivo" value={soles(actual.ventas_efectivo)} />
            <Kpi icon="🎯" tone="good" label="Efectivo esperado en caja" value={soles(actual.esperado_efectivo)} hint="inicial + ventas y cobros en efectivo" />
          </div>
          <section className="card">
            <h3>Por método de pago</h3>
            {actual.por_metodo.length === 0 ? <Empty>Aún no hay ventas en esta caja.</Empty> : (
              <div className="metodos-grid">
                {actual.por_metodo.map((m) => (
                  <div key={m.metodo_pago} className="metodo-card">
                    <span className="metodo-ico"><Icon e={METODOS[m.metodo_pago]?.icon} /></span>
                    <div><div className="muted small">{METODOS[m.metodo_pago]?.label} · {m.operaciones}</div><strong>{soles(m.total)}</strong></div>
                  </div>
                ))}
              </div>
            )}
            {actual.abonos?.length > 0 && (
              <>
                <h3 style={{ marginTop: 16 }}><Icon e="📒" /> Cobros de fiados</h3>
                <div className="metodos-grid">
                  {actual.abonos.map((m) => (
                    <div key={m.metodo_pago} className="metodo-card">
                      <span className="metodo-ico"><Icon e={METODOS[m.metodo_pago]?.icon} /></span>
                      <div><div className="muted small">{METODOS[m.metodo_pago]?.label} · {m.operaciones}</div><strong>{soles(m.total)}</strong></div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </>
      )}

      <section className="card">
        <h3>Historial de cajas</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>#</th><th>Sucursal</th><th>Usuario</th><th>Apertura</th><th>Cierre</th><th className="num">Esperado</th><th className="num">Contado</th><th className="num">Diferencia</th><th></th></tr></thead>
            <tbody>
              {historial.map((c) => (
                <tr key={c.id}>
                  <td>{c.id}</td><td>{c.sucursal}</td><td>{c.usuario}</td><td>{fecha(c.abierta_at)}</td>
                  <td>{c.estado === 'abierta' ? <span className="tag completada">Abierta</span> : fecha(c.cerrada_at)}</td>
                  <td className="num">{c.esperado_efectivo != null ? soles(c.esperado_efectivo) : '—'}</td>
                  <td className="num">{c.monto_contado != null ? soles(c.monto_contado) : '—'}</td>
                  <td className={`num ${Number(c.diferencia) < 0 ? 'danger' : Number(c.diferencia) > 0 ? 'ok-text' : ''}`}>{c.diferencia != null ? soles(c.diferencia) : '—'}</td>
                  <td className="actions"><button className="btn ghost sm" onClick={() => api.get(`/cajas/${c.id}`).then(setDetalle)}>Ver</button></td>
                </tr>
              ))}
              {historial.length === 0 && <tr><td colSpan="9" className="muted center">Sin registros</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {cierre && (
        <Modal title="Cierre de caja (arqueo)" onClose={() => setCierre(null)}>
          <form onSubmit={cerrar}>
            <div className="totals">
              <div><span>Monto inicial</span><span>{soles(actual.monto_apertura)}</span></div>
              <div><span>+ Ventas en efectivo</span><span>{soles(actual.ventas_efectivo)}</span></div>
              {actual.abonos_efectivo > 0 && <div><span>+ Cobros de fiados en efectivo</span><span>{soles(actual.abonos_efectivo)}</span></div>}
              <div className="total"><span>Efectivo esperado</span><strong>{soles(actual.esperado_efectivo)}</strong></div>
            </div>
            <label>Efectivo contado físicamente (S/)
              <input type="number" min="0" step="0.10" required autoFocus value={cierre.monto_contado} onChange={(e) => setCierre({ ...cierre, monto_contado: e.target.value })} />
            </label>
            {cierre.monto_contado !== '' && (
              <div className={`alert ${dif === 0 ? 'ok' : dif < 0 ? 'error' : 'warn'}`}>
                {dif === 0 ? 'Caja cuadrada' : dif < 0 ? `Faltante de ${soles(-dif)}` : `Sobrante de ${soles(dif)}`}
              </div>
            )}
            <label>Observación<input value={cierre.observacion} onChange={(e) => setCierre({ ...cierre, observacion: e.target.value })} placeholder="Opcional" /></label>
            <p className="small muted">Yape, Plin, tarjeta y fiados no se cuentan en efectivo: verifícalos en tus apps/estado de cuenta.</p>
            <div className="right"><button className="btn primary">Confirmar cierre</button></div>
          </form>
        </Modal>
      )}

      {(resultado || detalle) && (() => {
        const c = resultado || detalle;
        return (
          <Modal title={`Caja #${c.id}${c.estado === 'cerrada' ? ' · cerrada' : ''}`} onClose={() => { setResultado(null); setDetalle(null); }}>
            <div className="receipt">
              <p className="small muted">{c.sucursal ? `${c.sucursal} · ` : ''}{c.usuario || user.nombre}<br />Apertura: {fecha(c.abierta_at)}{c.cerrada_at && <><br />Cierre: {fecha(c.cerrada_at)}</>}</p>
              <table><tbody>
                {c.por_metodo.map((m) => <tr key={m.metodo_pago}><td><Icon e={METODOS[m.metodo_pago]?.icon} /> {METODOS[m.metodo_pago]?.label} ({m.operaciones})</td><td className="num">{soles(m.total)}</td></tr>)}
                <tr><td><strong>Total vendido</strong></td><td className="num"><strong>{soles(c.total_ventas)}</strong></td></tr>
                {c.abonos?.map((m) => <tr key={`a-${m.metodo_pago}`}><td><Icon e="📒" /> Cobro fiado · {METODOS[m.metodo_pago]?.label} ({m.operaciones})</td><td className="num">{soles(m.total)}</td></tr>)}
              </tbody></table>
              {c.estado === 'cerrada' && (
                <div className="totals">
                  <div><span>Efectivo esperado</span><span>{soles(c.esperado_efectivo)}</span></div>
                  <div><span>Efectivo contado</span><span>{soles(c.monto_contado)}</span></div>
                  <div className="total"><span>Diferencia</span><strong className={Number(c.diferencia) < 0 ? 'danger' : ''}>{soles(c.diferencia)}</strong></div>
                </div>
              )}
              {c.observacion && <p className="small">Obs.: {c.observacion}</p>}
            </div>
            <div className="right"><button className="btn ghost" onClick={() => window.print()}><Icon e="🖨️" /> Imprimir</button></div>
          </Modal>
        );
      })()}
    </>
  );
}
