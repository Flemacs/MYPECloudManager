import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, soles, fecha, cant, abrirPdf } from '../api.js';
import { useApp } from '../context.js';
import Modal from '../components/Modal.jsx';
import { Empty } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

export default function Cotizaciones() {
  const { brand } = useApp();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [detalle, setDetalle] = useState(null);

  const load = () => api.get('/cotizaciones').then(setItems);
  useEffect(() => { load(); }, []);

  const anular = async (id) => {
    if (!confirm('¿Anular la cotización?')) return;
    try { setDetalle(await api.post(`/cotizaciones/${id}/anular`)); load(); } catch (e) { alert(e.message); }
  };
  const whatsapp = (q) => {
    const tel = String(q.cliente_telefono || '').replace(/\D/g, '');
    const lineas = q.items.map((i) => `• ${cant(i.cantidad)} x ${i.descripcion} = ${soles(i.subtotal)}`).join('\n');
    const texto = `*${brand.nombre_negocio}*\nCotización N° ${String(q.id).padStart(6, '0')}\n\n${lineas}\n\n*Total: ${soles(q.total)}*\nVálida hasta: ${fecha(q.vence_at).split(',')[0]}`;
    return `https://wa.me/${tel.length === 9 ? `51${tel}` : tel}?text=${encodeURIComponent(texto)}`;
  };
  const estadoTag = (q) => (q.vencida ? <span className="tag anulada">vencida</span> : <span className={`tag ${q.estado === 'convertida' ? 'completada' : q.estado === 'anulada' ? 'anulada' : 'salida'}`}>{q.estado}</span>);

  return (
    <>
      <div className="page-head">
        <h2>Cotizaciones / proformas</h2>
        <Link to="/nueva-venta" className="btn primary">+ Nueva (desde el POS)</Link>
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>N°</th><th>Fecha</th><th>Cliente</th><th>Vendedor</th><th>Vence</th><th className="num">Total</th><th>Estado</th><th></th></tr></thead>
          <tbody>
            {items.map((q) => (
              <tr key={q.id}>
                <td className="mono">{String(q.id).padStart(6, '0')}</td><td className="small">{fecha(q.created_at)}</td>
                <td>{q.cliente || 'Cliente varios'}</td><td>{q.vendedor}</td><td className="small">{fecha(q.vence_at).split(',')[0]}</td>
                <td className="num">{soles(q.total)}</td><td>{estadoTag(q)}</td>
                <td className="actions">
                  <button className="btn ghost sm" onClick={() => abrirPdf(`/cotizaciones/${q.id}/pdf`)}><Icon e="📄" /> PDF</button>
                  <button className="btn ghost sm" onClick={async () => setDetalle(await api.get(`/cotizaciones/${q.id}`))}>Ver</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items.length === 0 && <Empty icon="📝">Arma el pedido en <b>Nueva venta</b> y pulsa “Guardar como cotización”.</Empty>}
      </div>

      {detalle && (
        <Modal title={`Cotización N° ${String(detalle.id).padStart(6, '0')}`} onClose={() => setDetalle(null)}>
          <div className="detail-grid">
            <div><span className="muted small">Cliente</span><div>{detalle.cliente || 'Cliente varios'}</div></div>
            <div><span className="muted small">Estado</span><div>{estadoTag(detalle)}{detalle.venta_id && <span className="small"> · Venta #{detalle.venta_id}</span>}</div></div>
            <div><span className="muted small">Fecha</span><div>{fecha(detalle.created_at)}</div></div>
            <div><span className="muted small">Válida hasta</span><div>{fecha(detalle.vence_at)}</div></div>
          </div>
          <table>
            <thead><tr><th>Descripción</th><th className="num">Cant.</th><th className="num">P. unit.</th><th className="num">Importe</th></tr></thead>
            <tbody>{detalle.items.map((i) => <tr key={i.id}><td>{i.descripcion}{i.descuento > 0 && <div className="small promo">−{soles(i.descuento)}</div>}</td><td className="num">{cant(i.cantidad)}</td><td className="num">{soles(i.precio_unitario)}</td><td className="num">{soles(i.subtotal)}</td></tr>)}</tbody>
          </table>
          <div className="total"><span>Total</span><strong>{soles(detalle.total)}</strong></div>
          <div className="actions-grid">
            <button className="btn ghost" onClick={() => abrirPdf(`/cotizaciones/${detalle.id}/pdf`)}><Icon e="📄" /> Ver PDF</button>
            <a className="btn whatsapp" href={whatsapp(detalle)} target="_blank" rel="noreferrer"><Icon e="💬" /> WhatsApp</a>
            {detalle.estado === 'vigente' && !detalle.vencida && <button className="btn primary" onClick={() => navigate(`/nueva-venta?cotizacion=${detalle.id}`)}><Icon e="🛒" /> Convertir en venta</button>}
            {detalle.estado === 'vigente' && <button className="btn ghost danger-text" onClick={() => anular(detalle.id)}>Anular</button>}
          </div>
        </Modal>
      )}
    </>
  );
}
