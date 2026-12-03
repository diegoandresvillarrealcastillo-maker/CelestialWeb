'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type {
  AdminOrder as Order, AdminOverview as Overview, AdminProduct as Product, Category, PaymentSettings, Promotion,
} from '@/shared/schemas';
import { fetchWithTimeout, readJson } from '@/lib/client-http';
import { CategoriesTab } from './admin/categories-tab';
import { OrdersTab } from './admin/orders-tab';
import { OverviewTab } from './admin/overview-tab';
import { PaymentSettingsTab } from './admin/payment-settings-tab';
import { ProductsTab } from './admin/products-tab';
import { PromotionsTab } from './admin/promotions-tab';
import type { AdminTab as Tab, OrderView } from './admin/types';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

class AdminSessionError extends Error {}

export function AdminDashboard() {
  const [tab, setTab] = useState<Tab>('overview');
  const [csrf, setCsrf] = useState('');
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings | null>(null);
  const [message, setMessage] = useState('');
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [orderView, setOrderView] = useState<OrderView>('verify');
  const [newOrders, setNewOrders] = useState(0);
  const [busyAction, setBusyAction] = useState('');
  const lastOrderNumber = useRef(0);

  useEffect(() => {
    if (!authorized) return;
    let cancelled = false;
    let timer = 0;
    const check = async () => {
      try {
        if (document.visibilityState !== 'visible') return;
        const response = await fetchWithTimeout(`${apiUrl}/api/admin/orders/notifications?after=${lastOrderNumber.current}`, { credentials: 'include' });
        if ([401, 403].includes(response.status)) {
          setAuthorized(false); setOrders([]); setProducts([]); setCategories([]); setPromotions([]); setOverview(null); setPaymentSettings(null);
          setMessage('La sesión administrativa venció. Ingresa de nuevo.');
          return;
        }
        if (!response.ok) return;
        const data = await readJson<{ orders: Array<{ orderNumber: string }> }>(response);
        const notifications = data.orders ?? [];
        if (!notifications.length) return;
        lastOrderNumber.current = Math.max(lastOrderNumber.current, ...notifications.map((order) => Number(order.orderNumber)));
        setNewOrders((count) => count + notifications.length);
        setMessage(`${notifications.length === 1 ? 'Nuevo pedido recibido' : `${notifications.length} pedidos nuevos recibidos`}.`);
        const [orderResponse, overviewResponse] = await Promise.all([
          fetchWithTimeout(`${apiUrl}/api/admin/orders`, { credentials: 'include' }),
          fetchWithTimeout(`${apiUrl}/api/admin/overview`, { credentials: 'include' }),
        ]);
        if (orderResponse.ok) setOrders((await readJson<{ orders: Order[] }>(orderResponse)).orders ?? []);
        if (overviewResponse.ok) setOverview((await readJson<{ overview: Overview }>(overviewResponse)).overview ?? null);
      } catch {
        // The next poll retries without disrupting the active panel.
      } finally {
        if (!cancelled) timer = window.setTimeout(() => void check(), 30_000);
      }
    };
    timer = window.setTimeout(() => void check(), 30_000);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [authorized]);

  async function load() {
    let sessionValidated = false;
    try {
      const options = { credentials: 'include' as const };
      const read = async <T,>(url: string, init: RequestInit = {}) => {
        const response = await fetchWithTimeout(url, { ...options, ...init });
        if ([401, 403].includes(response.status)) throw new AdminSessionError('La sesión administrativa venció.');
        if (!response.ok) throw new Error('No fue posible cargar la administración.');
        const result = await readJson<T>(response);
        if (!Object.keys(result).length) throw new Error('La administración recibió una respuesta no válida.');
        return result as T;
      };
      const me = await fetchWithTimeout(`${apiUrl}/api/auth/me`, options);
      if (!me.ok) { setAuthorized(false); return; }
      const user = await readJson<{ user: { roles: string[] } }>(me);
      if (!user.user?.roles.includes('admin')) { setAuthorized(false); return; }
      sessionValidated = true;
      setAuthorized(true);
      const csrfResponse = await read<{ csrfToken: string }>(`${apiUrl}/api/auth/csrf`, { method: 'POST' });
      setCsrf(csrfResponse.csrfToken);
      const [stats, productData, orderData, categoryData, promotionData, paymentSettingsData] = await Promise.all([
        read<{ overview: Overview }>(`${apiUrl}/api/admin/overview`),
        read<{ products: Product[] }>(`${apiUrl}/api/admin/products`),
        read<{ orders: Order[] }>(`${apiUrl}/api/admin/orders`),
        read<{ categories: Category[] }>(`${apiUrl}/api/admin/categories`),
        read<{ promotions: Promotion[] }>(`${apiUrl}/api/admin/promotions`),
        read<{ settings: PaymentSettings | null }>(`${apiUrl}/api/payment-settings`),
      ]);
      setOverview(stats.overview); setProducts(productData.products); setOrders(orderData.orders); setCategories(categoryData.categories); setPromotions(promotionData.promotions); setPaymentSettings(paymentSettingsData.settings);
      if (!lastOrderNumber.current && orderData.orders.length) lastOrderNumber.current = Math.max(...orderData.orders.map((order) => Number(order.orderNumber)));
    } catch (error) {
      // A temporary failure in one dashboard feed must not be presented as an
      // authentication failure after the server already validated the session.
      if (!sessionValidated || error instanceof AdminSessionError) {
        setAuthorized(false); setOrders([]); setProducts([]); setCategories([]); setPromotions([]); setOverview(null); setPaymentSettings(null);
      }
      setMessage(error instanceof Error ? error.message : 'No fue posible cargar la administración.');
    }
  }

  useEffect(() => { queueMicrotask(() => void load()); }, []);

  async function mutate(path: string, method: string, body?: object) {
    setMessage('');
    setBusyAction(`${method}:${path}`);
    try {
      const response = await fetchWithTimeout(`${apiUrl}${path}`, { method, credentials: 'include', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: body ? JSON.stringify(body) : undefined });
      const result = response.status === 204 ? {} : await readJson<{ error?: { message?: string } }>(response);
      if ([401, 403].includes(response.status)) {
        setAuthorized(false); setOrders([]); setProducts([]); setCategories([]); setPromotions([]); setOverview(null); setPaymentSettings(null);
        throw new AdminSessionError('La sesión administrativa venció. Ingresa de nuevo.');
      }
      if (!response.ok) throw new Error(result.error?.message ?? 'No fue posible guardar el cambio.');
      setMessage('Cambio guardado y auditado.');
      await load();
    } finally {
      setBusyAction('');
    }
  }

  async function uploadImage(file: File): Promise<string> {
    const body = new FormData();
    body.append('file', file);
    const response = await fetchWithTimeout(`${apiUrl}/api/admin/uploads`, { method: 'POST', credentials: 'include', headers: { 'x-csrf-token': csrf }, body });
    const result = await readJson<{ url?: string; error?: { message?: string } }>(response);
    if ([401, 403].includes(response.status)) { setAuthorized(false); setOrders([]); throw new AdminSessionError('La sesión administrativa venció.'); }
    if (!response.ok || !result.url) throw new Error(result.error?.message ?? 'No fue posible subir la imagen.');
    return result.url;
  }

  const tabProps = { busy: Boolean(busyAction), mutate, setMessage };

  if (authorized === null) return <main className="admin-loading">Verificando acceso…</main>;
  if (!authorized) return <main className="admin-loading"><h1>Acceso administrativo</h1><p>{message || 'Esta sección exige una sesión con rol de administrador validado por el servidor.'}</p><Link className="button button-primary" href="/admin/acceso">Ingresar</Link></main>;

  return <main className="admin-shell"><aside className="admin-nav"><div><small>CELESTIAL</small><b>Administración</b></div>{(['overview', 'products', 'orders', 'categories', 'promotions', 'payment-settings'] as Tab[]).map((item) => <button className={tab === item ? 'active' : ''} aria-pressed={tab === item} onClick={() => { setTab(item); if (item === 'orders') setNewOrders(0); }} key={item}>{({ overview: 'Resumen', products: 'Productos', orders: 'Pedidos', categories: 'Categorías', promotions: 'Promociones', 'payment-settings': 'Pagos' } as Record<Tab, string>)[item]}{item === 'orders' && newOrders > 0 ? ` · ${newOrders} nuevo${newOrders === 1 ? '' : 's'}` : ''}</button>)}<footer><Link href="/admin/acceso">Cuenta y sesión</Link><Link href="/">← Volver a la tienda</Link></footer></aside><section className="admin-main" aria-busy={Boolean(busyAction)}><header><div><p>Panel seguro</p><h1>{({ overview: 'Resumen', products: 'Productos', orders: 'Pedidos', categories: 'Categorías', promotions: 'Promociones', 'payment-settings': 'Pagos' } as Record<Tab, string>)[tab]}</h1></div><span>Rol: Administrador</span></header>{message && <p className="admin-message" role="status">{message}</p>}
    {tab === 'overview' && overview && <OverviewTab overview={overview} />}
    {tab === 'products' && <ProductsTab {...tabProps} products={products} categories={categories} editingProduct={editingProduct} setEditingProduct={setEditingProduct} uploadImage={uploadImage} />}
    {tab === 'orders' && <OrdersTab {...tabProps} orders={orders} orderView={orderView} setOrderView={setOrderView} />}
    {tab === 'payment-settings' && <PaymentSettingsTab {...tabProps} paymentSettings={paymentSettings} uploadImage={uploadImage} />}
    {tab === 'categories' && <CategoriesTab {...tabProps} categories={categories} />}
    {tab === 'promotions' && <PromotionsTab {...tabProps} promotions={promotions} />}
  </section></main>;
}
