import { createContext, useContext } from 'react';

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
export const useAuth = useApp;

const KEY = 'mype_theme'; // 'light' | 'dark' | 'system'

export function temaGuardado() {
  try { return localStorage.getItem(KEY) || 'system'; } catch { return 'system'; }
}

const sistemaOscuro = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches;
export const esOscuro = (modo = temaGuardado()) => (modo === 'system' ? sistemaOscuro() : modo === 'dark');

// Aplica color de marca y modo claro/oscuro
export function applyTheme({ color, modo }) {
  const root = document.documentElement;
  if (color) root.style.setProperty('--primary', color);
  if (modo !== undefined) {
    try { localStorage.setItem(KEY, modo); } catch { /* */ }
  }
  const dark = esOscuro(modo ?? temaGuardado());
  if (dark) root.dataset.theme = 'dark'; else delete root.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0B1120' : '#0B1B3A');
}

// Sigue los cambios del sistema operativo cuando el modo es "system"
export function escucharSistema() {
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
  const fn = () => { if (temaGuardado() === 'system') applyTheme({}); };
  mq?.addEventListener?.('change', fn);
  return () => mq?.removeEventListener?.('change', fn);
}

export const isDark = () => document.documentElement.dataset.theme === 'dark';
