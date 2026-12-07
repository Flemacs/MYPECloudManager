import { useEffect, useState } from 'react';
import { pendientes, onQueueChange, sincronizar, descartar, reintentar } from '../offline.js';
import { soles, fecha } from '../api.js';
import Modal from './Modal.jsx';
import Icon from './Icon.jsx';

// Barra de estado de conexión y ventas pendientes de sincronizar
export default function OfflineBar() {
  const [online, setOnline] = useState(navigator.onLine);
  const [cola, setCola] = useState(pendientes());
  const [ver, setVer] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    const on = () => { setOnline(true); sincronizar().then(({ ok }) => ok && setMsg(`${ok} venta(s) sincronizada(s)`)); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const unsub = onQueueChange(setCola);
    const t = setInterval(() => { if (pendientes().length) sincronizar(); }, 30000);
    sincronizar();
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); unsub(); clearInterval(t); };
  }, []);
  useEffect(() => { if (msg) { const t = setTimeout(() => setMsg(''), 4000); return () => clearTimeout(t); } }, [msg]);

  const conError = cola.filter((v) => v.error).length;
  if (online && cola.length === 0 && !msg) return null;

  return (
    <>
      <div className={`offline-bar ${!online ? 'off' : conError ? 'err' : 'sync'}`}>
        <span>
          {!online ? 'Sin conexión: puedes seguir vendiendo, las ventas se guardan en este equipo.'
            : msg || (conError ? `${conError} venta(s) sin conexión no se pudieron registrar` : `${cola.length} venta(s) por sincronizar`)}
          {!online && cola.length > 0 && ` (${cola.length} pendientes)`}
        </span>
        {cola.length > 0 && <button className="btn sm ghost" onClick={() => setVer(true)}>Ver</button>}
        {online && cola.length > 0 && <button className="btn sm ghost" onClick={() => sincronizar().then(({ ok }) => ok && setMsg(`${ok} sincronizada(s)`))}>Sincronizar</button>}
      </div>
      {ver && (
        <Modal title="Ventas registradas sin conexión" onClose={() => setVer(false)}>
          {cola.length === 0 ? <p className="muted">No hay ventas pendientes.</p> : (
            <table>
              <thead><tr><th>Fecha</th><th>Ítems</th><th>Estado</th><th></th></tr></thead>
              <tbody>{cola.map((v) => (
                <tr key={v.client_uuid}>
                  <td className="small">{fecha(v.creado_offline_at)}</td>
                  <td>{v.items.length} · {soles(v._total)}</td>
                  <td className="small">{v.error ? <span className="danger">{v.error}</span> : 'Pendiente'}</td>
                  <td className="actions">
                    {v.error && <button className="btn ghost sm" onClick={() => reintentar(v.client_uuid)}>Reintentar</button>}
                    {v.error && <button className="btn ghost sm" onClick={() => confirm('¿Descartar esta venta? No se registrará.') && descartar(v.client_uuid)}>Descartar</button>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          )}
          <p className="small muted">Las ventas se envían automáticamente al recuperar la conexión. Si una falla (por ejemplo, sin stock o caja cerrada) revisa el motivo, corrige y pulsa Reintentar.</p>
        </Modal>
      )}
    </>
  );
}
