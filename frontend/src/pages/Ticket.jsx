import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { api, soles, fecha, cant, METODOS, numeroComprobante, whatsappLink } from '../api.js';
import Icon from '../components/Icon.jsx';

// Ticket para impresora térmica de 80 mm (también sirve para "Guardar como PDF")
export default function Ticket() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const [venta, setVenta] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.get(`/ventas/${id}`), api.get('/config')])
      .then(([v, c]) => { setVenta(v); setCfg(c); })
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    if (venta && cfg && params.get('print') === '1') {
      const t = setTimeout(() => window.print(), 600); // espera a que cargue el logo
      return () => clearTimeout(t);
    }
  }, [venta, cfg, params]);

  if (error) return <div className="alert error" style={{ margin: 20 }}>{error}</div>;
  if (!venta || !cfg) return <p style={{ padding: 20 }}>Cargando…</p>;

  const comp = venta.comprobante;
  const titulo = comp ? `${comp.tipo === 'factura' ? 'FACTURA' : 'BOLETA DE VENTA'} ELECTRÓNICA` : 'TICKET DE VENTA';
  const igvPct = Number(cfg.igv_porcentaje);
  const op = comp ? Number(comp.op_gravada) : Math.round((Number(venta.total) / (1 + igvPct / 100)) * 100) / 100;

  return (
    <div className="ticket-page">
      <div className="ticket-actions no-print">
        <button className="btn primary" onClick={() => window.print()}><Icon e="🖨️" /> Imprimir / Guardar PDF</button>
        <a className="btn whatsapp" href={whatsappLink(venta, cfg.nombre_negocio, venta.cliente_telefono)} target="_blank" rel="noreferrer"><Icon e="💬" /> WhatsApp</a>
        <button className="btn ghost" onClick={() => window.close()}>Cerrar</button>
      </div>
      <div className="ticket">
        {cfg.logo_url && <img src={cfg.logo_url} alt="" className="ticket-logo" />}
        <div className="t-center t-bold t-lg">{cfg.nombre_negocio}</div>
        {cfg.razon_social && <div className="t-center">{cfg.razon_social}</div>}
        {cfg.ruc && <div className="t-center">RUC {cfg.ruc}</div>}
        <div className="t-center">{venta.sucursal_direccion || cfg.direccion}</div>
        {cfg.telefono && <div className="t-center">Tel. {cfg.telefono}</div>}
        <div className="t-sep" />
        <div className="t-center t-bold">{titulo}</div>
        <div className="t-center t-bold">{comp ? numeroComprobante(comp) : `N° ${String(venta.id).padStart(8, '0')}`}</div>
        <div className="t-sep" />
        <div>Fecha: {fecha(venta.created_at)}</div>
        <div>Cliente: {venta.cliente || 'CLIENTES VARIOS'}</div>
        {venta.documento && <div>{venta.tipo_documento || 'Doc.'}: {venta.documento}</div>}
        {comp?.tipo === 'factura' && venta.cliente_direccion && <div>Dir.: {venta.cliente_direccion}</div>}
        <div>Atendido por: {venta.vendedor}</div>
        <div className="t-sep" />
        <table className="t-table">
          <thead><tr><th>Cant</th><th>Descripción</th><th className="t-right">Importe</th></tr></thead>
          <tbody>
            {venta.items.map((i) => (
              <tr key={i.id}>
                <td>{cant(i.cantidad, i.presentacion_id ? 'UND' : i.unidad)}</td>
                <td>{i.producto}<div className="t-small">@ {Number(i.precio_unitario).toFixed(2)}{i.descuento > 0 && ` · dscto -${Number(i.descuento).toFixed(2)}`}</div></td>
                <td className="t-right">{Number(i.subtotal).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="t-sep" />
        {venta.descuento > 0 && <div className="t-row"><span>DESCUENTOS</span><span>-{soles(venta.descuento)}</span></div>}
        <div className="t-row"><span>OP. GRAVADA</span><span>{soles(op)}</span></div>
        <div className="t-row"><span>IGV {igvPct}%</span><span>{soles(Number(venta.total) - op)}</span></div>
        <div className="t-row t-bold t-lg"><span>TOTAL</span><span>{soles(venta.total)}</span></div>
        <div className="t-sep" />
        <div className="t-row"><span>Pago</span><span>{METODOS[venta.metodo_pago]?.label}</span></div>
        {venta.monto_recibido != null && <div className="t-row"><span>Recibido</span><span>{soles(venta.monto_recibido)}</span></div>}
        {venta.vuelto != null && <div className="t-row"><span>Vuelto</span><span>{soles(venta.vuelto)}</span></div>}
        {venta.saldo > 0 && <div className="t-row t-bold"><span>SALDO PENDIENTE</span><span>{soles(venta.saldo)}</span></div>}
        {venta.estado === 'anulada' && <div className="t-center t-bold t-lg">*** ANULADA ***</div>}
        {venta.nota_credito && <div className="t-center">Anulada con Nota de Crédito {numeroComprobante(venta.nota_credito)}<br />Motivo: {venta.nota_credito.motivo}</div>}
        <div className="t-sep" />
        {comp
          ? <div className="t-center t-small">Representación impresa de la {comp.tipo === 'factura' ? 'factura' : 'boleta'} electrónica.{comp.enlace_pdf ? ' Consulte en: ' + comp.enlace_pdf : ''}</div>
          : <div className="t-center t-small">Documento interno, no válido como comprobante de pago. Solicite su boleta o factura.</div>}
        <div className="t-center" style={{ marginTop: 6 }}>{cfg.mensaje_ticket}</div>
      </div>
    </div>
  );
}
