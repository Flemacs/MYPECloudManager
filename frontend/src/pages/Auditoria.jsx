import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api, fecha } from '../api.js';
import { Empty, DateRange } from '../components/ui.jsx';

const ETIQUETAS = {
  login: ['🔓', 'Inicio de sesión'], login_fallido: ['⛔', 'Contraseña incorrecta'], login_bloqueado: ['🚫', 'Login bloqueado (fuerza bruta)'],
  anular_venta: ['❌', 'Anuló una venta'], venta_con_descuento: ['🏷️', 'Venta con descuento manual'], reenviar_comprobante: ['🔁', 'Reenvió comprobante'],
  abrir_caja: ['🔓', 'Abrió caja'], cerrar_caja: ['🔒', 'Cerró caja'], abono_fiado: ['📒', 'Cobró fiado'], limite_credito: ['📒', 'Cambió límite de fiado'],
  crear_producto: ['📦', 'Creó producto'], cambio_precio: ['💲', 'Cambió precio/costo'], baja_producto: ['🗑️', 'Dio de baja producto'], crear_presentacion: ['📦', 'Creó presentación'],
  ajuste_entrada: ['➕', 'Ajuste de entrada'], ajuste_salida: ['➖', 'Ajuste de salida'], traslado: ['🚚', 'Traslado entre sucursales'],
  crear_compra: ['🧾', 'Registró compra'], compra_recibida: ['📦', 'Compra recibida'], recibir_compra: ['📦', 'Recibió compra'], anular_compra: ['❌', 'Anuló compra'],
  crear_usuario: ['👤', 'Creó usuario'], editar_usuario: ['👤', 'Editó usuario'], editar_configuracion: ['⚙️', 'Cambió configuración'],
  crear_promocion: ['🏷️', 'Creó promoción'], editar_promocion: ['🏷️', 'Editó promoción'], desactivar_promocion: ['🏷️', 'Desactivó promoción'],
  anular_cotizacion: ['📝', 'Anuló cotización'],
};

function resumen(d) {
  if (!d) return '';
  return Object.entries(d).filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${Array.isArray(v) ? `${v[0]} → ${v[1]}` : v}`).join(' · ');
}

export default function Auditoria() {
  const [data, setData] = useState({ registros: [], acciones: [] });
  const [accion, setAccion] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  useEffect(() => {
    const p = new URLSearchParams();
    if (accion) p.set('accion', accion);
    if (desde) p.set('desde', desde);
    if (hasta) p.set('hasta', hasta);
    api.get(`/auditoria?${p}`).then(setData);
  }, [accion, desde, hasta]);

  return (
    <>
      <h2>Auditoría</h2>
      <div className="filters card">
        <label>Acción
          <select value={accion} onChange={(e) => setAccion(e.target.value)}>
            <option value="">Todas</option>
            {data.acciones.map((a) => <option key={a} value={a}>{ETIQUETAS[a]?.[1] || a}</option>)}
          </select>
        </label>
        <DateRange desde={desde} hasta={hasta} setDesde={setDesde} setHasta={setHasta} />
        <div className="filter-total"><span className="muted small">Registros</span><strong>{data.registros.length}</strong></div>
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Detalle</th><th>IP</th></tr></thead>
          <tbody>{data.registros.map((r) => {
            const [ico, txt] = ETIQUETAS[r.accion] || ['•', r.accion];
            const alerta = ['login_fallido', 'login_bloqueado', 'anular_venta', 'cambio_precio'].includes(r.accion);
            return (
              <tr key={r.id}>
                <td className="small">{fecha(r.created_at)}</td>
                <td>{r.usuario_nombre || '—'}</td>
                <td className={alerta ? 'danger' : ''}><Icon e={ico} /> {txt}{r.entidad_id && <span className="muted small"> · {r.entidad} #{r.entidad_id}</span>}</td>
                <td className="small muted">{resumen(r.detalle)}</td>
                <td className="small mono">{r.ip || '—'}</td>
              </tr>
            );
          })}</tbody>
        </table>
        {data.registros.length === 0 && <Empty>Sin registros</Empty>}
      </div>
    </>
  );
}
