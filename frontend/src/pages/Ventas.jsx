import { useEffect, useState } from 'react';
import { api, soles, fecha, cant, METODOS, whatsappLink, numeroComprobante, hoyISO } from '../api.js';
import { useApp } from '../context.js';
import Modal from '../components/Modal.jsx';
import Icon from '../components/Icon.jsx';
import { DateRange } from '../components/ui.jsx';

const ESTADO_SUNAT = { sin_envio: 'Sin envío', enviado: 'Enviado', aceptado: 'Aceptado', rechazado: 'Rechazado', error: 'Error' };

export default function Ventas() {
  const { user, brand } = useApp();
  const isAdmin = user.rol === 'admin';
  const [items, setItems] = useState([]);
  const [desde, setDesde] = useState(hoyISO().slice(0, 8) + '01');
  const [hasta, setHasta] = useState(hoyISO());
  const [metodo, setMetodo] = useState('');
  const [detalle, setDetalle] = useState(null);
  const [error, setError] = useState('');

  const load = () => {
    const p = new URLSearchParams();
    if (desde) p.set('desde', desde);
    if (hasta) p.set('hasta', hasta);
    if (metodo) p.set('metodo', metodo);
    api.get(`/ventas?${p}`).then(setItems).catch((e) => setError(e.message));
  };
  useEffect(load, [desde, hasta, metodo]);

  const ver = async (id) => setDetalle(await api.get(`/ventas/${id}`));
  const anular = async (v) => {
    const nc = v.comprobante && !['rechazado', 'error'].includes(v.comprobante.estado);
    const motivo = prompt(`Anular la venta #${v.id}: se devolverá el stock${nc ? ' y se emitirá una NOTA DE CRÉDITO electrónica' : ''}.\n\nMotivo:`, 'Anulación de la operación');
    if (motivo === null) return;
    try { setDetalle(await api.post(`/ventas/${v.id}/anular`, { motivo })); load(); } catch (e) { alert(e.message); }
  };
  const reenviarNC = async (id) => { try { setDetalle(await api.post(`/ventas/${id}/nota-credito/reenviar`)); } catch (e) { alert(e.message); } };
  const reenviar = async (id) => {
    try { setDetalle(await api.post(`/ventas/${id}/comprobante/reenviar`)); load(); } catch (e) { alert(e.message); }
  };
  const exportar = () => api.download(`/reportes/excel/ventas?desde=${desde}&hasta=${hasta}`, 'ventas.xlsx').catch((e) => alert(e.message));

  const completadas = items.filter((v) => v.estado === 'completada');
  const totalPeriodo = completadas.reduce((s, v) => s + Number(v.total), 0);

  return (
    <>
      <div className="page-head">
        <h2>Ventas</h2>
        {isAdmin && <button className="btn ghost" onClick={exportar}><Icon e="📥" /> Exportar Excel</button>}
      </div>
      <div className="filters card">
        <DateRange desde={desde} hasta={hasta} setDesde={setDesde} setHasta={setHasta} />
        <label>Método
          <select value={metodo} onChange={(e) => setMetodo(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(METODOS).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
          </select>
        </label>
        <div className="filter-total"><span className="muted small">{completadas.length} ventas</span><strong>{soles(totalPeriodo)}</strong></div>
      </div>
      {error && <div className="alert error">{error}</div>}
      <div className="card table-wrap">
        <table>
          <thead><tr><th>#</th><th>Fecha</th><th>Comprobante</th><th>Cliente</th><th>Pago</th><th>Vendedor</th><th className="num">Total</th><th></th></tr></thead>
          <tbody>
            {items.map((v) => (
              <tr key={v.id} className={v.estado === 'anulada' ? 'striked' : ''}>
                <td>{v.id}</td><td>{fecha(v.created_at)}</td>
                <td>{v.comp_serie ? <><span className="mono">{v.comp_serie}-{String(v.comp_numero).padStart(8, '0')}</span> <span className={`tag sunat-${v.comp_estado}`}>{ESTADO_SUNAT[v.comp_estado]}</span></> : <span className="muted">Ticket</span>}</td>
                <td>{v.cliente || '—'}</td>
                <td><Icon e={METODOS[v.metodo_pago]?.icon} /> {METODOS[v.metodo_pago]?.label}</td>
                <td>{v.vendedor}</td>
                <td className="num"><strong>{soles(v.total)}</strong>{v.estado === 'anulada' && <div className="tag anulada">anulada{v.nc_serie ? ` · NC ${v.nc_serie}-${v.nc_numero}` : ''}</div>}{v.saldo > 0 && <div className="tag salida">debe {soles(v.saldo)}</div>}</td>
                <td className="actions"><button className="btn ghost sm" onClick={() => ver(v.id)}>Ver</button></td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan="8" className="muted center">Sin ventas en el periodo</td></tr>}
          </tbody>
        </table>
      </div>

      {detalle && (
        <Modal title={`Venta #${detalle.id}`} onClose={() => setDetalle(null)}>
          <div className="receipt">
            <div className="detail-grid">
              <div><span className="muted small">Fecha</span><div>{fecha(detalle.created_at)}</div></div>
              <div><span className="muted small">Sucursal</span><div>{detalle.sucursal}</div></div>
              <div><span className="muted small">Cliente</span><div>{detalle.cliente || 'Cliente varios'} {detalle.documento ? `(${detalle.documento})` : ''}</div></div>
              <div><span className="muted small">Vendedor</span><div>{detalle.vendedor}</div></div>
              <div><span className="muted small">Pago</span><div><Icon e={METODOS[detalle.metodo_pago]?.icon} /> {METODOS[detalle.metodo_pago]?.label}{detalle.vuelto != null && ` · vuelto ${soles(detalle.vuelto)}`}</div></div>
              <div><span className="muted small">Estado</span><div><span className={`tag ${detalle.estado}`}>{detalle.estado}</span></div></div>
            </div>
            {detalle.comprobante && (
              <div className="comp-box">
                <strong>{detalle.comprobante.tipo === 'factura' ? 'Factura' : 'Boleta'} electrónica {numeroComprobante(detalle.comprobante)}</strong>
                <span className={`tag sunat-${detalle.comprobante.estado}`}>SUNAT: {ESTADO_SUNAT[detalle.comprobante.estado]}</span>
                {detalle.comprobante.respuesta?.sunat_description && <div className="small muted">{detalle.comprobante.respuesta.sunat_description}</div>}
                {detalle.comprobante.respuesta?.errors && <div className="small danger">{String(detalle.comprobante.respuesta.errors)}</div>}
                {detalle.comprobante.estado === 'sin_envio' && <div className="small muted">Facturación electrónica en modo demostración (sin credenciales de Nubefact).</div>}
              </div>
            )}
            {detalle.nota_credito && (
              <div className="comp-box nc">
                <strong>Nota de crédito {numeroComprobante(detalle.nota_credito)}</strong>
                <span className={`tag sunat-${detalle.nota_credito.estado}`}>SUNAT: {ESTADO_SUNAT[detalle.nota_credito.estado]}</span>
                <div className="small muted">Motivo: {detalle.nota_credito.motivo} · Anula {numeroComprobante(detalle.comprobante)}</div>
                {detalle.nota_credito.enlace_pdf && <a className="link" href={detalle.nota_credito.enlace_pdf} target="_blank" rel="noreferrer"><Icon e="📄" /> PDF de la nota de crédito</a>}
              </div>
            )}
            {detalle.metodo_pago === 'credito' && (
              <div className="comp-box">
                <strong><Icon e="📒" /> Venta al fiado</strong>
                <span className={`tag ${detalle.saldo > 0 ? 'salida' : 'completada'}`}>{detalle.saldo > 0 ? `Saldo ${soles(detalle.saldo)}` : 'Pagada'}</span>
                {detalle.pagos.map((p) => <div key={p.id} className="small muted">Abono {soles(p.monto)} · {METODOS[p.metodo_pago]?.label} · {fecha(p.created_at)}</div>)}
              </div>
            )}
            <table>
              <thead><tr><th>Producto</th><th className="num">Cant.</th><th className="num">P. unit.</th><th className="num">Subtotal</th></tr></thead>
              <tbody>{detalle.items.map((d) => (
                <tr key={d.id}><td>{d.producto}{d.descuento > 0 && <div className="small promo">{d.promocion ? `${d.promocion} ` : 'Descuento '}−{soles(d.descuento)}</div>}</td><td className="num">{cant(d.cantidad, d.presentacion_id ? 'UND' : d.unidad)}</td><td className="num">{soles(d.precio_unitario)}</td><td className="num">{soles(d.subtotal)}</td></tr>
              ))}</tbody>
            </table>
            <div className="total"><span>Total</span><strong>{soles(detalle.total)}</strong></div>
          </div>
          <div className="actions-grid">
            <a className="btn ghost" href={`/ticket/${detalle.id}?print=1`} target="_blank" rel="noreferrer"><Icon e="🖨️" /> Ticket 80 mm</a>
            <a className="btn whatsapp" href={whatsappLink(detalle, brand.nombre_negocio, detalle.cliente_telefono)} target="_blank" rel="noreferrer"><Icon e="💬" /> WhatsApp</a>
            {detalle.comprobante?.enlace_pdf && <a className="btn ghost" href={detalle.comprobante.enlace_pdf} target="_blank" rel="noreferrer"><Icon e="📄" /> PDF SUNAT</a>}
            {isAdmin && detalle.comprobante && detalle.estado === 'completada' && !['aceptado'].includes(detalle.comprobante.estado) && <button className="btn ghost" onClick={() => reenviar(detalle.id)}><Icon e="🔁" /> Reenviar a SUNAT</button>}
            {isAdmin && detalle.nota_credito && detalle.nota_credito.estado !== 'aceptado' && <button className="btn ghost" onClick={() => reenviarNC(detalle.id)}><Icon e="🔁" /> Reenviar nota de crédito</button>}
            {isAdmin && detalle.estado === 'completada' && <button className="btn danger" onClick={() => anular(detalle)}>Anular venta</button>}
          </div>
        </Modal>
      )}
    </>
  );
}
