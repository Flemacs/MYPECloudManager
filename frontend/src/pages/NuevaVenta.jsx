import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, soles, cant, METODOS, whatsappLink, numeroComprobante, uuid, abrirPdf } from '../api.js';
import { cachedGet, encolarVenta } from '../offline.js';
import { useApp } from '../context.js';
import Modal from '../components/Modal.jsx';
import BarcodeScanner from '../components/BarcodeScanner.jsx';
import { Thumb, DocLookup, Empty } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const BILLETES = [10, 20, 50, 100, 200];
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const keyOf = (i) => `${i.producto_id}-${i.presentacion_id || 0}`;

export default function NuevaVenta() {
  const { sucursal, brand, user } = useApp();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [productos, setProductos] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [cfg, setCfg] = useState(null);
  const [caja, setCaja] = useState(undefined);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [carrito, setCarrito] = useState([]);
  const [clienteId, setClienteId] = useState('');
  const [metodo, setMetodo] = useState('efectivo');
  const [recibido, setRecibido] = useState('');
  const [tipoComp, setTipoComp] = useState('ticket');
  const [descPct, setDescPct] = useState('');
  const [calc, setCalc] = useState(null);
  const [cotizacionId, setCotizacionId] = useState(null);
  const [msg, setMsg] = useState(null);
  const [saving, setSaving] = useState(false);
  const [scan, setScan] = useState(false);
  const [elegir, setElegir] = useState(null);
  const [nuevoCliente, setNuevoCliente] = useState(null);
  const [exito, setExito] = useState(null);
  const [apertura, setApertura] = useState('');
  const [deuda, setDeuda] = useState(null);
  const searchRef = useRef(null);
  const cartRef = useRef(null);
  const limpiarRef = useRef(() => {});
  const carritoLen = useRef(0);
  const clienteRef = useRef(null);
  const cobrarRef = useRef(null);
  useEffect(() => {
    const onKey = (e) => {
      if (document.querySelector('.modal-bg')) return;
      if (e.key === 'F2') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === 'F4') { e.preventDefault(); if (cobrarRef.current && !cobrarRef.current.disabled) cobrarRef.current.click(); }
      else if (e.key === 'F8') { e.preventDefault(); clienteRef.current?.focus(); }
      else if (e.key === 'Escape' && carritoLen.current && window.confirm('¿Vaciar el carrito?')) limpiarRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);


  const loadProductos = () => cachedGet('/productos').then(setProductos).catch(() => {});
  const loadCaja = () => cachedGet('/cajas/actual').then(setCaja).catch(() => setCaja(null));
  useEffect(() => {
    loadProductos(); loadCaja();
    cachedGet('/clientes').then(setClientes).catch(() => {});
    cachedGet('/config').then(setCfg).catch(() => setCfg({ igv_porcentaje: 18, requiere_caja: false, max_descuento_vendedor: 10 }));
  }, []);

  // Cargar una cotización en el carrito (?cotizacion=ID)
  useEffect(() => {
    const id = params.get('cotizacion');
    if (!id) return;
    api.get(`/cotizaciones/${id}`).then((qt) => {
      if (qt.estado !== 'vigente') { setMsg({ ok: false, text: `La cotización N° ${qt.id} está ${qt.estado}` }); return; }
      setCarrito(qt.items.map((i) => ({ producto_id: i.producto_id, presentacion_id: i.presentacion_id, nombre: i.descripcion, precio: i.precio_unitario, cantidad: i.cantidad, unidad: i.presentacion_id ? 'UND' : i.unidad, stock: Infinity })));
      setClienteId(qt.cliente_id ? String(qt.cliente_id) : '');
      setCotizacionId(qt.id);
      setMsg({ ok: true, text: `Cotización N° ${qt.id} cargada` });
    }).catch((e) => setMsg({ ok: false, text: e.message }));
    setParams({}, { replace: true });
  }, []); // eslint-disable-line

  // Completa stock/imagen de las líneas al tener el catálogo
  useEffect(() => {
    if (!productos.length) return;
    setCarrito((c) => c.map((i) => {
      const p = productos.find((x) => x.id === i.producto_id);
      if (!p) return i;
      const pres = p.presentaciones.find((x) => x.id === i.presentacion_id);
      return { ...i, imagen_url: p.imagen_url, stock: pres ? Math.floor(p.stock / pres.factor) : p.stock };
    }));
  }, [productos]);

  const categorias = useMemo(() => [...new Set(productos.map((p) => p.categoria).filter(Boolean))], [productos]);
  const filtrados = useMemo(() => {
    const t = q.toLowerCase();
    return productos.filter((p) => (!cat || p.categoria === cat) &&
      (p.nombre.toLowerCase().includes(t) || p.codigo.toLowerCase().includes(t) || (p.codigo_barras || '').includes(t)));
  }, [q, cat, productos]);

  const agregarLinea = useCallback((p, pres = null, cantidad = null) => {
    setMsg(null);
    const disponible = pres ? Math.floor(p.stock / pres.factor) : p.stock;
    if (disponible <= 0) { setMsg({ ok: false, text: `"${p.nombre}${pres ? ` - ${pres.nombre}` : ''}" no tiene stock suficiente` }); return; }
    const unidad = pres ? 'UND' : p.unidad;
    const inc = cantidad ?? 1;
    setCarrito((c) => {
      const k = `${p.id}-${pres?.id || 0}`;
      const ex = c.find((i) => keyOf(i) === k);
      if (ex) return c.map((i) => (keyOf(i) === k ? { ...i, cantidad: Math.min(r2(i.cantidad + inc), disponible) } : i));
      return [...c, { producto_id: p.id, presentacion_id: pres?.id || null, nombre: pres ? `${p.nombre} - ${pres.nombre}` : p.nombre,
        precio: pres ? pres.precio : p.precio, stock: disponible, cantidad: Math.min(inc, disponible), unidad, imagen_url: p.imagen_url, categoria: p.categoria }];
    });
  }, []);

  const tocar = (p) => {
    if (p.presentaciones?.length || p.unidad !== 'UND') setElegir({ p, cantidad: p.unidad !== 'UND' ? '1' : '' });
    else agregarLinea(p);
  };

  // Lector USB (teclado + Enter) o cámara: coincide con código de barras del producto o de una presentación
  const porCodigo = useCallback((code) => {
    const c = code.trim();
    for (const p of productos) {
      if (p.codigo_barras === c || p.codigo.toLowerCase() === c.toLowerCase()) { agregarLinea(p); setQ(''); return true; }
      const pres = p.presentaciones?.find((x) => x.codigo_barras === c);
      if (pres) { agregarLinea(p, pres); setQ(''); return true; }
    }
    setMsg({ ok: false, text: `No se encontró el código ${c}` });
    return false;
  }, [productos, agregarLinea]);
  const onDetected = useCallback((code) => { setScan(false); porCodigo(code); }, [porCodigo]);

  const setCant = (k, v) => setCarrito((c) => c.map((i) => {
    if (keyOf(i) !== k) return i;
    let n = Number(v) || 0;
    if (i.unidad === 'UND') n = Math.round(n);
    return { ...i, cantidad: Math.max(i.unidad === 'UND' ? 1 : 0.001, Math.min(r2(n), i.stock)) };
  }));
  const quitar = (k) => setCarrito((c) => c.filter((i) => keyOf(i) !== k));

  // Vista previa en el servidor (promociones + descuento); si no hay conexión, cálculo local sin promociones
  useEffect(() => {
    if (!carrito.length) { setCalc(null); return; }
    const t = setTimeout(() => {
      api.post('/ventas/calcular', { items: carrito.map((i) => ({ producto_id: i.producto_id, presentacion_id: i.presentacion_id, cantidad: i.cantidad })), descuento_porcentaje: Number(descPct || 0) })
        .then(setCalc)
        .catch((e) => {
          const bruto = r2(carrito.reduce((s, i) => s + i.precio * i.cantidad, 0));
          const manual = r2(bruto * Number(descPct || 0) / 100);
          setCalc({ offline: e.network, error: e.network ? null : e.message, lineas: [], descuento_promociones: 0, descuento_manual: manual, descuento: manual, subtotal_bruto: bruto, total: r2(bruto - manual) });
        });
    }, 250);
    return () => clearTimeout(t);
  }, [carrito, descPct]);

  const lineaCalc = (i) => calc?.lineas?.find((l) => l.producto_id === i.producto_id && (l.presentacion_id || null) === (i.presentacion_id || null));
  const total = calc?.total ?? r2(carrito.reduce((s, i) => s + i.precio * i.cantidad, 0));
  const igvPct = Number(cfg?.igv_porcentaje || 18);
  const opGravada = r2(total / (1 + igvPct / 100));
  const vuelto = metodo === 'efectivo' && recibido !== '' ? r2(Number(recibido) - total) : null;
  const cliente = clientes.find((c) => String(c.id) === String(clienteId));
  const maxDesc = user.rol === 'admin' ? 100 : Number(cfg?.max_descuento_vendedor ?? 10);

  useEffect(() => {
    setDeuda(null);
    if (metodo === 'credito' && cliente) api.get(`/creditos/${cliente.id}`).then(setDeuda).catch(() => {});
  }, [metodo, clienteId]); // eslint-disable-line

  const abrirCaja = async () => {
    try { await api.post('/cajas/abrir', { monto_apertura: Number(apertura || 0) }); loadCaja(); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
  };

  limpiarRef.current = () => limpiar();
  carritoLen.current = carrito.length;
  const limpiar = () => { setCarrito([]); setClienteId(''); setRecibido(''); setTipoComp('ticket'); setMetodo('efectivo'); setDescPct(''); setCotizacionId(null); };
  const itemsBody = () => carrito.map((i) => ({ producto_id: i.producto_id, presentacion_id: i.presentacion_id, cantidad: i.cantidad }));

  const confirmar = async () => {
    setSaving(true); setMsg(null);
    const body = {
      client_uuid: uuid(),
      cliente_id: clienteId || null,
      items: itemsBody(),
      metodo_pago: metodo,
      monto_recibido: metodo === 'efectivo' && recibido !== '' ? Number(recibido) : null,
      comprobante: tipoComp,
      descuento_porcentaje: Number(descPct || 0),
      cotizacion_id: cotizacionId,
    };
    try {
      const v = await api.post('/ventas', body);
      setExito(v); limpiar(); loadProductos(); loadCaja();
    } catch (err) {
      if (err.network) {
        encolarVenta({ ...body, _total: total });
        setExito({ offline: true, total, vuelto, metodo_pago: metodo });
        limpiar();
        // Descuenta el stock localmente para seguir vendiendo con datos coherentes
        setProductos((ps) => ps.map((p) => {
          const usado = carrito.filter((i) => i.producto_id === p.id).reduce((s, i) => s + i.cantidad * (p.presentaciones.find((x) => x.id === i.presentacion_id)?.factor || 1), 0);
          return usado ? { ...p, stock: r2(p.stock - usado) } : p;
        }));
      } else setMsg({ ok: false, text: err.message });
    } finally { setSaving(false); }
  };

  const guardarCotizacion = async () => {
    setMsg(null);
    try {
      const qt = await api.post('/cotizaciones', { cliente_id: clienteId || null, items: itemsBody(), descuento_porcentaje: Number(descPct || 0) });
      limpiar();
      setMsg({ ok: true, text: `Cotización N° ${qt.id} guardada por ${soles(qt.total)}` });
      abrirPdf(`/cotizaciones/${qt.id}/pdf`);
    } catch (e) { setMsg({ ok: false, text: e.message }); }
  };

  const guardarCliente = async (e) => {
    e.preventDefault();
    try {
      const c = await api.post('/clientes', nuevoCliente);
      setClientes((cs) => [...cs, c]); setClienteId(String(c.id)); setNuevoCliente(null);
      if (c.tipo_documento === 'RUC') setTipoComp('factura');
    } catch (err) { alert(err.message); }
  };

  if (sucursal === 'all') return <div className="alert warn">Selecciona una sucursal específica en el menú lateral para vender.</div>;
  if (caja === undefined || !cfg) return <p className="muted">Cargando…</p>;

  if (cfg.requiere_caja && !caja) {
    return (
      <div className="center-box card">
        <div className="big-ico"><Icon e="💰" /></div>
        <h2>Abre tu caja para empezar a vender</h2>
        <p className="muted">Ingresa el efectivo con el que inicias el turno (sencillo para vuelto).</p>
        <div className="row center-row">
          <input type="number" min="0" step="0.10" placeholder="Monto inicial S/" value={apertura} onChange={(e) => setApertura(e.target.value)} style={{ maxWidth: 200 }} />
          <button className="btn primary" onClick={abrirCaja}>Abrir caja</button>
        </div>
        {msg && <div className="alert error">{msg.text}</div>}
      </div>
    );
  }

  const fiadoInvalido = metodo === 'credito' && (!cliente || cliente.limite_credito == null || (deuda?.disponible != null && deuda.disponible < total));

  return (
    <>
      <div className="page-head">
        <h2>Nueva venta {cotizacionId && <span className="chip active">Cotización N° {cotizacionId}</span>}</h2>
        <div className="row">
          <Link to="/cotizaciones" className="btn ghost sm"><Icon e="📝" /> Cotizaciones</Link>
          {caja && <Link to="/caja" className="chip"><Icon e="💰" /> Caja · {soles(caja.total_ventas)}</Link>}
        </div>
      </div>
      <div className="pos">
        <section className="card">
          <div className="row nowrap">
            <input ref={searchRef} className="search grow" placeholder="Buscar o escanear código de barras… (Enter)" value={q}
              onChange={(e) => setQ(e.target.value)} autoFocus
              onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) { e.preventDefault(); if (!porCodigo(q) && filtrados.length === 1) { tocar(filtrados[0]); setQ(''); } } }} />
            <button className="btn ghost" title="Escanear con cámara" onClick={() => setScan(true)}><Icon e="📷" /></button>
          </div>
          <div className="chips">
            <button className={`chip ${!cat ? 'active' : ''}`} onClick={() => setCat('')}>Todos</button>
            {categorias.map((c) => <button key={c} className={`chip ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>{c}</button>)}
          </div>
          <div className="product-grid">
            {filtrados.map((p) => (
              <button key={p.id} className="product" disabled={p.stock <= 0} onClick={() => tocar(p)}>
                <Thumb src={p.imagen_url} name={p.nombre} cat={p.categoria} size={64} />
                {p.presentaciones?.length > 0 && <span className="badge-promo">+{p.presentaciones.length} present.</span>}
                <div className="product-body">
                  <strong>{p.nombre}</strong>
                  <div className="product-meta">
                    <span className="price">{soles(p.precio)}{p.unidad !== 'UND' && <small className="muted"> /{p.unidad.toLowerCase()}</small>}</span>
                    <span className={`small ${p.stock <= p.stock_minimo ? 'danger' : 'muted'}`}>Stock {cant(p.stock, p.unidad)}</span>
                  </div>
                </div>
              </button>
            ))}
            {filtrados.length === 0 && <Empty icon="🔍">Sin resultados</Empty>}
          </div>
        </section>

        <section className="card cart" ref={cartRef}>
          <h3><Icon e="🧾" /> Detalle</h3>
          {carrito.length === 0 ? <Empty icon="🛒">Agrega productos tocándolos o escaneando su código.</Empty> : (
            <div className="cart-items">
              {carrito.map((i) => {
                const lc = lineaCalc(i);
                const k = keyOf(i);
                return (
                  <div key={k} className="cart-item">
                    <Thumb src={i.imagen_url} name={i.nombre} cat={i.categoria} size={38} radius={10} />
                    <div className="grow">
                      <div>{i.nombre}</div>
                      <div className="small muted">{soles(i.precio)} {i.unidad !== 'UND' ? `/${i.unidad.toLowerCase()}` : 'c/u'}</div>
                      {lc?.promocion && <div className="small promo"><Icon e="🏷️" /> {lc.promocion} −{soles(lc.descuento_promo)}</div>}
                    </div>
                    <div className="qty-box">
                      <button onClick={() => setCant(k, i.cantidad - (i.unidad === 'UND' ? 1 : 0.25))}>−</button>
                      <input type="number" min={i.unidad === 'UND' ? 1 : 0.001} step={i.unidad === 'UND' ? 1 : 0.05} max={i.stock} value={i.cantidad} onChange={(e) => setCant(k, e.target.value)} />
                      <button onClick={() => setCant(k, i.cantidad + (i.unidad === 'UND' ? 1 : 0.25))}>+</button>
                    </div>
                    <div className="num item-total">
                      {lc && lc.descuento > 0 && <div className="small muted striked-price">{soles(lc.bruto)}</div>}
                      {soles(lc ? lc.subtotal : i.precio * i.cantidad)}
                    </div>
                    <button className="icon-btn" onClick={() => quitar(k)}><Icon e="✕" /></button>
                  </div>
                );
              })}
            </div>
          )}

          <label>Cliente
            <div className="row nowrap">
              <select ref={clienteRef} value={clienteId} onChange={(e) => setClienteId(e.target.value)}>
                <option value="">— Cliente varios —</option>
                {clientes.filter((c) => c.documento || c.nombre !== 'Cliente varios').map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.documento ? ` · ${c.documento}` : ''}</option>)}
              </select>
              <button type="button" className="btn ghost sm" onClick={() => setNuevoCliente({ documento: '', nombre: '', telefono: '', direccion: '' })}>+ Nuevo</button>
            </div>
          </label>

          <div className="two-cols">
            <div>
              <div className="field-label">Comprobante</div>
              <div className="seg">
                {[['ticket', 'Ticket'], ['boleta', 'Boleta'], ['factura', 'Factura']].map(([k, l]) => (
                  <button key={k} className={tipoComp === k ? 'active' : ''} onClick={() => setTipoComp(k)}>{l}</button>
                ))}
              </div>
            </div>
            <label className="desc-input">Descuento %
              <input type="number" min="0" max={maxDesc} step="1" value={descPct} placeholder="0" onChange={(e) => setDescPct(e.target.value)} />
            </label>
          </div>
          {tipoComp === 'factura' && cliente?.tipo_documento !== 'RUC' && <div className="small danger">La factura requiere un cliente con RUC.</div>}
          {Number(descPct) > maxDesc && <div className="small danger">Máximo permitido para tu usuario: {maxDesc}%</div>}

          <div className="field-label">Método de pago</div>
          <div className="pay-methods">
            {Object.entries(METODOS).map(([k, m]) => (
              <button key={k} className={`pay ${metodo === k ? 'active' : ''}`} onClick={() => setMetodo(k)}><Icon e={m.icon} size={20} />{m.label}</button>
            ))}
          </div>

          {metodo === 'efectivo' && (
            <div className="cash">
              <label>Recibido
                <input type="number" min="0" step="0.10" value={recibido} onChange={(e) => setRecibido(e.target.value)} placeholder={total.toFixed(2)} />
              </label>
              <div className="chips">
                <button className="chip" onClick={() => setRecibido(total.toFixed(2))}>Exacto</button>
                {BILLETES.filter((b) => b >= total).slice(0, 4).map((b) => <button key={b} className="chip" onClick={() => setRecibido(String(b))}>S/ {b}</button>)}
              </div>
              {vuelto !== null && <div className={`vuelto ${vuelto < 0 ? 'neg' : ''}`}>{vuelto < 0 ? 'Falta' : 'Vuelto'}: <strong>{soles(Math.abs(vuelto))}</strong></div>}
            </div>
          )}
          {metodo === 'credito' && (
            <div className="cash">
              {!cliente ? <div className="small danger">Selecciona el cliente que se lleva al fiado.</div>
                : cliente.limite_credito == null ? <div className="small danger">{cliente.nombre} no tiene fiado habilitado. Un administrador puede habilitarlo en Clientes.</div>
                  : deuda && (
                    <div className="small">
                      Debe actualmente: <strong>{soles(deuda.deuda)}</strong>
                      {deuda.disponible != null ? <> · Disponible: <strong className={deuda.disponible < total ? 'danger' : 'ok-text'}>{soles(deuda.disponible)}</strong></> : ' · Sin límite'}
                    </div>
                  )}
            </div>
          )}

          <div className="totals">
            {calc?.descuento > 0 && <div><span>Subtotal</span><span>{soles(calc.subtotal_bruto)}</span></div>}
            {calc?.descuento_promociones > 0 && <div className="promo"><span><Icon e="🏷️" /> Promociones</span><span>−{soles(calc.descuento_promociones)}</span></div>}
            {calc?.descuento_manual > 0 && <div className="promo"><span>Descuento {descPct}%</span><span>−{soles(calc.descuento_manual)}</span></div>}
            <div><span>Op. gravada</span><span>{soles(opGravada)}</span></div>
            <div><span>IGV ({igvPct}%)</span><span>{soles(total - opGravada)}</span></div>
            <div className="total"><span>Total</span><strong>{soles(total)}</strong></div>
          </div>
          {calc?.offline && <div className="small muted"><Icon e="📴" /> Sin conexión: las promociones se aplicarán al sincronizar.</div>}
          {calc?.error && <div className="alert error">{calc.error}</div>}
          {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
          <button ref={cobrarRef} className="btn primary block lg" disabled={carrito.length === 0 || saving || (vuelto !== null && vuelto < 0) || fiadoInvalido || Number(descPct) > maxDesc} onClick={confirmar}>
            {saving ? 'Registrando…' : metodo === 'credito' ? `Fiar ${soles(total)}` : `Cobrar ${soles(total)}`}
            <span className="kbd">F4</span>
          </button>
          <button className="btn ghost block" disabled={carrito.length === 0} onClick={guardarCotizacion}><Icon e="📝" /> Guardar como cotización (PDF)</button>
          <div className="kbd-hint"><span><span className="kbd">F2</span>Buscar</span><span><span className="kbd">F4</span>Cobrar</span><span><span className="kbd">F8</span>Cliente</span><span><span className="kbd">Esc</span>Vaciar</span></div>
        </section>
      </div>

      {carrito.length > 0 && (
        <button className="mobile-cart-bar" onClick={() => cartRef.current?.scrollIntoView({ behavior: 'smooth' })}>
          <span><Icon e="🛒" /> {carrito.length} productos</span><strong>{soles(total)} · Cobrar ↓</strong>
        </button>
      )}

      {scan && <BarcodeScanner onDetected={onDetected} onClose={() => setScan(false)} />}

      {elegir && (
        <Modal title={elegir.p.nombre} onClose={() => setElegir(null)}>
          {elegir.p.unidad !== 'UND' ? (
            <form onSubmit={(e) => { e.preventDefault(); const n = Number(elegir.cantidad); if (n > 0) { agregarLinea(elegir.p, null, r2(n)); setElegir(null); } }}>
              <label>Cantidad ({elegir.p.unidad.toLowerCase()}) · {soles(elegir.p.precio)} por {elegir.p.unidad.toLowerCase()}
                <input type="number" min="0.001" step="0.001" autoFocus value={elegir.cantidad} onChange={(e) => setElegir({ ...elegir, cantidad: e.target.value })} />
              </label>
              <div className="chips">{[0.25, 0.5, 1, 2, 5].map((n) => <button type="button" key={n} className="chip" onClick={() => setElegir({ ...elegir, cantidad: String(n) })}>{n} {elegir.p.unidad.toLowerCase()}</button>)}</div>
              <div className="row between"><span>Importe: <strong>{soles(Number(elegir.cantidad || 0) * elegir.p.precio)}</strong></span><button className="btn primary">Agregar</button></div>
            </form>
          ) : null}
          {elegir.p.presentaciones?.length > 0 && (
            <div className="pres-list">
              {elegir.p.unidad === 'UND' && (
                <button className="pres" disabled={elegir.p.stock < 1} onClick={() => { agregarLinea(elegir.p); setElegir(null); }}>
                  <strong>Unidad</strong><span>{soles(elegir.p.precio)}</span><small className="muted">Stock {elegir.p.stock}</small>
                </button>
              )}
              {elegir.p.presentaciones.map((pr) => (
                <button key={pr.id} className="pres" disabled={elegir.p.stock < pr.factor} onClick={() => { agregarLinea(elegir.p, pr); setElegir(null); }}>
                  <strong>{pr.nombre}</strong><span>{soles(pr.precio)}</span>
                  <small className="muted">{cant(pr.factor)} und · ahorra {soles(elegir.p.precio * pr.factor - pr.precio)} · stock {Math.floor(elegir.p.stock / pr.factor)}</small>
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}

      {nuevoCliente && (
        <Modal title="Nuevo cliente" onClose={() => setNuevoCliente(null)}>
          <form onSubmit={guardarCliente} className="form-grid">
            <label className="full">DNI / RUC
              <DocLookup value={nuevoCliente.documento} onChange={(v) => setNuevoCliente({ ...nuevoCliente, documento: v })}
                onFound={(d) => setNuevoCliente((c) => ({ ...c, nombre: d.nombre, direccion: d.direccion || c.direccion }))} />
            </label>
            <label className="full">Nombre o razón social<input required value={nuevoCliente.nombre} onChange={(e) => setNuevoCliente({ ...nuevoCliente, nombre: e.target.value })} /></label>
            <label>Celular (WhatsApp)<input value={nuevoCliente.telefono} onChange={(e) => setNuevoCliente({ ...nuevoCliente, telefono: e.target.value })} /></label>
            <label>Dirección<input value={nuevoCliente.direccion} onChange={(e) => setNuevoCliente({ ...nuevoCliente, direccion: e.target.value })} /></label>
            {user.rol === 'admin' && <label className="full">Límite de fiado (S/) — vacío = no fía, 0 = sin límite<input type="number" min="0" value={nuevoCliente.limite_credito ?? ''} onChange={(e) => setNuevoCliente({ ...nuevoCliente, limite_credito: e.target.value })} /></label>}
            <div className="full right"><button className="btn primary">Guardar cliente</button></div>
          </form>
        </Modal>
      )}

      {exito && (
        <Modal title={exito.offline ? 'Venta guardada sin conexión' : 'Venta registrada'} onClose={() => { setExito(null); searchRef.current?.focus(); }}>
          <div className="success-box">
            <div className="success-total">{soles(exito.total)}</div>
            {exito.offline ? (
              <div className="muted">Se registrará automáticamente al volver la conexión.</div>
            ) : (
              <div className="muted">
                {exito.comprobante ? `${exito.comprobante.tipo === 'factura' ? 'Factura' : 'Boleta'} ${numeroComprobante(exito.comprobante)}` : `Ticket N° ${exito.id}`}
                {' · '}{METODOS[exito.metodo_pago]?.label}
              </div>
            )}
            {exito.descuento > 0 && <div className="promo">Ahorro del cliente: {soles(exito.descuento)}</div>}
            {exito.vuelto != null && exito.vuelto > 0 && <div className="vuelto big">Vuelto: <strong>{soles(exito.vuelto)}</strong></div>}
            {exito.saldo > 0 && <div className="vuelto big neg">Queda debiendo: <strong>{soles(exito.saldo)}</strong></div>}
            {exito.comprobante && <div className={`tag sunat-${exito.comprobante.estado}`}>SUNAT: {exito.comprobante.estado.replace('_', ' ')}</div>}
          </div>
          <div className="actions-grid">
            {!exito.offline && <a className="btn ghost" href={`/ticket/${exito.id}?print=1`} target="_blank" rel="noreferrer"><Icon e="🖨️" /> Imprimir ticket</a>}
            {!exito.offline && <a className="btn whatsapp" href={whatsappLink(exito, brand.nombre_negocio, exito.cliente_telefono)} target="_blank" rel="noreferrer"><Icon e="💬" /> Enviar por WhatsApp</a>}
            {exito.comprobante?.enlace_pdf && <a className="btn ghost" href={exito.comprobante.enlace_pdf} target="_blank" rel="noreferrer"><Icon e="📄" /> PDF SUNAT</a>}
            <button className="btn primary" onClick={() => { setExito(null); searchRef.current?.focus(); }}>Nueva venta</button>
            {exito.saldo > 0 && <button className="btn ghost" onClick={() => navigate('/creditos')}><Icon e="📒" /> Ver fiados</button>}
          </div>
        </Modal>
      )}
    </>
  );
}
