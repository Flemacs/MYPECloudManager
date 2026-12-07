import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../context.js';
import Icon from '../components/Icon.jsx';

export default function Login() {
  const { login, brand } = useApp();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      const { token, user } = await api.post('/auth/login', form);
      login(token, user);
      navigate('/');
    } catch (err) { setError(err.message); } finally { setLoading(false); }
  };

  return (
    <div className="login-page">
      <div className="login-hero">
        <h2>Tu negocio, en la nube.</h2>
        <ul>
          <li><Icon e="🛒" /> Ventas rápidas con lector de código de barras</li>
          <li><Icon e="💰" /> Caja diaria con Yape, Plin, tarjeta y efectivo</li>
          <li><Icon e="📦" /> Inventario por sucursal con alertas</li>
          <li><Icon e="📈" /> Utilidad y reportes en Excel</li>
        </ul>
      </div>
      <form className="login-card" onSubmit={submit}>
        {brand.logo_url ? <img src={brand.logo_url} alt="" className="login-logo-img" /> : <img src="/icons/icon-192.png" alt="" className="login-logo-img" />}
        <h1>{brand.nombre_negocio}</h1>
        <p className="muted">Ingresa a tu cuenta</p>
        <label>Correo
          <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoFocus autoComplete="username" />
        </label>
        <label>Contraseña
          <input type="password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" />
        </label>
        {error && <div className="alert error">{error}</div>}
        <button className="btn primary block lg" disabled={loading}>{loading ? 'Ingresando…' : 'Ingresar'}</button>
        <p className="small muted center powered">MYPE Cloud Manager · <Icon e="☁️" /> Desplegado en la nube</p>
      </form>
    </div>
  );
}
