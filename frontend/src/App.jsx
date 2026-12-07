import { useCallback, useEffect, useState } from 'react';
import { Routes, Route, Navigate, NavLink, useNavigate } from 'react-router-dom';
import { api, session } from './api.js';
import { AppContext, useApp, applyTheme, isDark, temaGuardado, escucharSistema } from './context.js';
import Icon from './components/Icon.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Productos from './pages/Productos.jsx';
import Inventario from './pages/Inventario.jsx';
import Clientes from './pages/Clientes.jsx';
import NuevaVenta from './pages/NuevaVenta.jsx';
import Ventas from './pages/Ventas.jsx';
import Usuarios from './pages/Usuarios.jsx';
import Caja from './pages/Caja.jsx';
import Proveedores from './pages/Proveedores.jsx';
import Compras from './pages/Compras.jsx';
import Reportes from './pages/Reportes.jsx';
import Configuracion from './pages/Configuracion.jsx';
import Ticket from './pages/Ticket.jsx';
import Creditos from './pages/Creditos.jsx';
import Promociones from './pages/Promociones.jsx';
import Cotizaciones from './pages/Cotizaciones.jsx';
import Auditoria from './pages/Auditoria.jsx';
import OfflineBar from './components/OfflineBar.jsx';

const MENU = [
  { section: 'Vender' },
  { to: '/', label: 'Dashboard', icon: 'dashboard', color: '#60A5FA' },
  { to: '/nueva-venta', label: 'Nueva venta', icon: 'cart', color: '#34D399' },
  { to: '/caja', label: 'Caja', icon: 'wallet', color: '#FBBF24' },
  { to: '/ventas', label: 'Ventas', icon: 'receipt', color: '#A78BFA' },
  { to: '/creditos', label: 'Fiados', icon: 'fiado', color: '#FB923C', badge: 'fiados' },
  { to: '/cotizaciones', label: 'Cotizaciones', icon: 'file', color: '#22D3EE' },
  { section: 'Catálogo' },
  { to: '/productos', label: 'Productos', icon: 'package', color: '#F472B6' },
  { to: '/inventario', label: 'Inventario', icon: 'layers', color: '#2DD4BF' },
  { to: '/clientes', label: 'Clientes', icon: 'users', color: '#818CF8' },
  { to: '/promociones', label: 'Promociones', icon: 'tag', color: '#FB7185', admin: true },
  { section: 'Administración', admin: true },
  { to: '/compras', label: 'Compras', icon: 'truck', color: '#A3E635', admin: true },
  { to: '/proveedores', label: 'Proveedores', icon: 'factory', color: '#FCD34D', admin: true },
  { to: '/reportes', label: 'Reportes', icon: 'chart', color: '#38BDF8', admin: true },
  { to: '/usuarios', label: 'Usuarios', icon: 'lock', color: '#C4B5FD', admin: true },
  { to: '/auditoria', label: 'Auditoría', icon: 'shield', color: '#CBD5E1', admin: true },
  { to: '/configuracion', label: 'Configuración', icon: 'settings', color: '#94A3B8', admin: true },
];

const MODOS = [['light', 'sun', 'Claro'], ['dark', 'moon', 'Oscuro'], ['system', 'gear', 'Automático']];

function Layout({ children }) {
  const { user, logout, brand, sucursales, sucursal, setSucursal } = useApp();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [modo, setModo] = useState(temaGuardado());
  const [fiados, setFiados] = useState(0);
  const [nube, setNube] = useState(null);
  const isAdmin = user.rol === 'admin';

  useEffect(() => {
    const cargar = () => api.get('/creditos').then((d) => setFiados(d.clientes.length)).catch(() => {});
    cargar();
    fetch('/api/health').then((r) => r.json()).then(setNube).catch(() => setNube({ status: 'offline' }));
    const t = setInterval(cargar, 60000);
    return () => clearInterval(t);
  }, []);

  const cambiarModo = (m) => { setModo(m); applyTheme({ modo: m }); };
  const enS3 = nube?.storage?.startsWith('s3');

  return (
    <div className="layout">
      <div className={`backdrop ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">
          {brand.logo_url ? <img src={brand.logo_url} alt="" className="brand-logo" /> : <span className="brand-mark"><Icon n="cloud" size={20} strokeWidth={2.2} /></span>}
          <div className="brand-text"><div className="brand-name">{brand.nombre_negocio}</div><span>MYPE Cloud Manager</span></div>
        </div>

        <label className="suc-box">
          <Icon n="store" size={17} />
          {isAdmin ? (
            <select value={sucursal} onChange={(e) => setSucursal(e.target.value)} aria-label="Sucursal">
              {sucursales.filter((s) => s.activo).map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
              <option value="all">Todas las sucursales</option>
            </select>
          ) : <strong>{user.sucursal || 'Sucursal'}</strong>}
          {isAdmin && <Icon n="down" size={16} className="suc-caret" />}
        </label>

        <nav>
          {MENU.filter((m) => !m.admin || isAdmin).map((m, i) => m.section
            ? <div key={i} className="nav-section">{m.section}</div>
            : (
              <NavLink key={m.to} to={m.to} end={m.to === '/'} onClick={() => setOpen(false)} style={{ '--c': m.color }}>
                <span className="nav-ico"><Icon n={m.icon} size={16} /></span>
                <span className="nav-label">{m.label}</span>
                {m.badge === 'fiados' && fiados > 0 && <span className="nav-badge">{fiados}</span>}
              </NavLink>
            ))}
        </nav>

        <div className="cloud-card">
          <div className="cloud-head"><span className={`cloud-dot ${nube?.status === 'ok' ? 'on' : ''}`} /><b>{nube?.status === 'ok' ? 'Nube conectada' : 'Verificando nube…'}</b></div>
          <span>Base de datos: {nube?.db === 'ok' ? 'operativa' : '—'}</span>
          <span>Archivos: {enS3 ? 'Amazon S3' : nube ? 'almacenamiento local' : '—'}</span>
          {nube?.version && <span className="cloud-ver">v{nube.version}</span>}
        </div>

        <div className="user-box">
          <div className="user-row">
            <div className="avatar">{user.nombre.split(' ').map((p) => p[0]).slice(0, 2).join('')}</div>
            <div className="grow"><strong>{user.nombre}</strong><div className="user-rol">{isAdmin ? 'Administrador' : 'Vendedor'}</div></div>
            <button className="side-icon-btn" title="Cerrar sesión" aria-label="Cerrar sesión" onClick={() => { logout(); navigate('/login'); }}><Icon n="logout" size={16} /></button>
          </div>
          <div className="theme-switch" role="radiogroup" aria-label="Tema">
            {MODOS.map(([k, ic, label]) => (
              <button key={k} role="radio" aria-checked={modo === k} className={modo === k ? 'on' : ''} title={label} onClick={() => cambiarModo(k)}>
                <Icon n={ic} size={14} /><span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>
      <main className="content">
        <OfflineBar />
        <div className="topbar">
          <button className="menu-btn" onClick={() => setOpen(!open)} aria-label="Abrir menú"><Icon n="menu" size={20} /></button>
          <span className="topbar-title">{brand.nombre_negocio}</span>
          <button className="menu-btn ghost" aria-label="Cambiar tema" onClick={() => cambiarModo(isDark() ? 'light' : 'dark')}><Icon n={isDark() ? 'sun' : 'moon'} size={18} /></button>
        </div>
        {children}
      </main>
    </div>
  );
}

function Private({ children, admin, bare }) {
  const { user, sucursal } = useApp();
  if (!user) return <Navigate to="/login" replace />;
  if (admin && user.rol !== 'admin') return <Navigate to="/" replace />;
  if (bare) return children;
  // key: al cambiar de sucursal la página se vuelve a montar y recarga sus datos
  return <Layout><div key={sucursal}>{children}</div></Layout>;
}

export default function App() {
  const [user, setUser] = useState(session.user);
  const [brand, setBrand] = useState({ nombre_negocio: 'MYPE Cloud Manager', color_primario: '#1f6feb', logo_url: null });
  const [sucursales, setSucursales] = useState([]);
  const [sucursal, setSucursalState] = useState(session.sucursal || '1');

  const reloadBrand = useCallback(() => api.get('/config/public').then((b) => { setBrand(b); applyTheme({ color: b.color_primario }); }).catch(() => {}), []);
  const reloadSucursales = useCallback(() => api.get('/config/sucursales').then(setSucursales).catch(() => {}), []);

  useEffect(() => { reloadBrand(); applyTheme({}); return escucharSistema(); }, [reloadBrand]);
  useEffect(() => { if (user) reloadSucursales(); }, [user, reloadSucursales]);

  const ctx = {
    user, brand, sucursales, sucursal, reloadBrand, reloadSucursales,
    nombreSucursal: sucursal === 'all' ? 'Todas las sucursales' : sucursales.find((s) => String(s.id) === String(sucursal))?.nombre || user?.sucursal,
    setSucursal: (v) => { session.sucursal = v; setSucursalState(String(v)); },
    login: (token, u) => { session.save(token, u); setSucursalState(String(u.sucursal_id || 1)); setUser(u); },
    logout: () => { session.clear(); setUser(null); },
  };

  return (
    <AppContext.Provider value={ctx}>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
        <Route path="/" element={<Private><Dashboard /></Private>} />
        <Route path="/nueva-venta" element={<Private><NuevaVenta /></Private>} />
        <Route path="/caja" element={<Private><Caja /></Private>} />
        <Route path="/ventas" element={<Private><Ventas /></Private>} />
        <Route path="/ticket/:id" element={<Private bare><Ticket /></Private>} />
        <Route path="/creditos" element={<Private><Creditos /></Private>} />
        <Route path="/cotizaciones" element={<Private><Cotizaciones /></Private>} />
        <Route path="/promociones" element={<Private admin><Promociones /></Private>} />
        <Route path="/auditoria" element={<Private admin><Auditoria /></Private>} />
        <Route path="/productos" element={<Private><Productos /></Private>} />
        <Route path="/inventario" element={<Private><Inventario /></Private>} />
        <Route path="/clientes" element={<Private><Clientes /></Private>} />
        <Route path="/compras" element={<Private admin><Compras /></Private>} />
        <Route path="/proveedores" element={<Private admin><Proveedores /></Private>} />
        <Route path="/reportes" element={<Private admin><Reportes /></Private>} />
        <Route path="/usuarios" element={<Private admin><Usuarios /></Private>} />
        <Route path="/configuracion" element={<Private admin><Configuracion /></Private>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppContext.Provider>
  );
}
