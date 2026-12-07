// Íconos de línea uniformes (Lucide). Acepta un nombre o un emoji heredado (se traduce al ícono equivalente).
import {
  LayoutDashboard, ShoppingCart, Wallet, Receipt, NotebookTabs, FileText, Package, Layers, Users, Tag, Truck,
  BarChart3, ShieldCheck, SlidersHorizontal, Sun, Moon, ScanBarcode, Banknote, Smartphone, CreditCard, Store,
  Cloud, Download, Printer, MessageCircle, RefreshCw, TriangleAlert, Clock, TrendingUp, Camera, Search, X, Check,
  Mail, Trash2, Eye, Minus, Plus, Lock, LockOpen, User, Factory, Percent, Star, Trophy, WifiOff, CircleCheck,
  Lightbulb, Info, Ban, Undo2, Bell, ChevronDown, Menu, LogOut, Inbox, PartyPopper, Building2, Calendar, Palette,
  Settings, Grid3x3, List, ArrowRight, CircleAlert, Pencil, Target, Coins, Database,
} from 'lucide-react';

const NOMBRES = {
  dashboard: LayoutDashboard, cart: ShoppingCart, wallet: Wallet, receipt: Receipt, fiado: NotebookTabs, file: FileText,
  package: Package, layers: Layers, users: Users, tag: Tag, truck: Truck, chart: BarChart3, shield: ShieldCheck,
  settings: SlidersHorizontal, sun: Sun, moon: Moon, scan: ScanBarcode, cash: Banknote, phone: Smartphone, card: CreditCard,
  store: Store, cloud: Cloud, download: Download, print: Printer, whatsapp: MessageCircle, refresh: RefreshCw,
  alert: TriangleAlert, clock: Clock, up: TrendingUp, camera: Camera, search: Search, x: X, check: Check, mail: Mail,
  trash: Trash2, eye: Eye, minus: Minus, plus: Plus, lock: Lock, unlock: LockOpen, user: User, factory: Factory,
  percent: Percent, star: Star, trophy: Trophy, offline: WifiOff, ok: CircleCheck, idea: Lightbulb, info: Info,
  ban: Ban, undo: Undo2, bell: Bell, down: ChevronDown, menu: Menu, logout: LogOut, inbox: Inbox, party: PartyPopper,
  building: Building2, calendar: Calendar, palette: Palette, gear: Settings, grid: Grid3x3, list: List, arrow: ArrowRight,
  warn: CircleAlert, edit: Pencil, target: Target, coins: Coins, database: Database,
};

// Equivalencias de los emojis usados en versiones anteriores
const EMOJI = {
  '📊': 'dashboard', '🛒': 'cart', '💰': 'wallet', '🧾': 'receipt', '📒': 'fiado', '📝': 'file', '📦': 'package',
  '🏷️': 'tag', '🏷': 'tag', '👥': 'users', '🚚': 'truck', '🏭': 'factory', '📈': 'up', '🔐': 'lock', '🕵️': 'shield',
  '⚙️': 'gear', '🏪': 'store', '🏬': 'building', '☁️': 'cloud', '💵': 'cash', '📱': 'phone', '📲': 'phone', '💳': 'card',
  '🏦': 'building', '📥': 'download', '🖨️': 'print', '💬': 'whatsapp', '🔁': 'refresh', '⚠️': 'alert', '⏰': 'clock',
  '📷': 'camera', '🔍': 'search', '✕': 'x', '✓': 'check', '✅': 'ok', '📧': 'mail', '🗑️': 'trash', '👀': 'eye',
  '➖': 'minus', '➕': 'plus', '🔓': 'unlock', '🔒': 'lock', '👤': 'user', '❌': 'ban', '💲': 'coins', '🚫': 'ban',
  '⛔': 'ban', '📅': 'calendar', '🎯': 'target', '🔓️': 'unlock', '％': 'percent', '⭐': 'star', '🏆': 'trophy',
  '📴': 'offline', '🎉': 'party', '💡': 'idea', '🔄': 'refresh', '📭': 'inbox', '🗄️': 'database', '🎨': 'palette',
  '🌙': 'moon', '☀️': 'sun', '☰': 'list', '▦': 'grid', '💹': 'chart', '📄': 'file', '🥇': 'trophy', '🥈': 'star', '🥉': 'star',
  '🔍️': 'search', '•': null,
};

export default function Icon({ e, n, size = 16, className = '', strokeWidth = 1.9, ...rest }) {
  const limpiar = (v) => String(v).replace(/\uFE0F/g, '');
  const resolver = (v) => (v == null || v === '' ? null : NOMBRES[v] ? v : EMOJI[v] || EMOJI[limpiar(v)] || null);
  const C = NOMBRES[resolver(n) || resolver(e)];
  if (!C) return null;
  return <C size={size} strokeWidth={strokeWidth} className={`ic ${className}`} aria-hidden="true" {...rest} />;
}
