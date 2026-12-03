import type { AdminOrder as Order } from '@/shared/schemas';
import { formatCop } from '@/shared/format';
import type { AdminTabProps, OrderView } from './types';

const paymentStatusLabel: Record<string, string> = {
  pending: 'Pendiente de pago', pending_verification: 'Pago pendiente de verificación',
  verified: 'Pago verificado', rejected: 'Pago rechazado',
};
const orderViewLabel: Record<OrderView, string> = {
  verify: 'Por verificar', shipping: 'Pendientes de envío', completed: 'Completados', cancelled: 'Cancelados',
};
function orderBucket(order: Order): OrderView {
  if (order.status === 'cancelled') return 'cancelled';
  if (order.status === 'completed') return 'completed';
  if (order.paymentStatus === 'verified') return 'shipping';
  return 'verify';
}
const orderTransitions: Record<string, string[]> = {
  pending: ['confirmed', 'cancelled'], confirmed: ['preparing', 'cancelled'],
  preparing: ['shipped', 'cancelled'], shipped: ['completed', 'cancelled'], completed: [], cancelled: [],
};

type Props = AdminTabProps & {
  orders: Order[];
  orderView: OrderView;
  setOrderView: (view: OrderView) => void;
};

export function OrdersTab({ orders, orderView, setOrderView, busy, mutate, setMessage }: Props) {
  function decidePayment(orderId: string, decision: 'verified' | 'rejected') {
    if (!window.confirm(decision === 'verified' ? '¿Confirmas que verificaste el valor y el comprobante?' : '¿Confirmas que rechazarás este comprobante?')) return;
    void mutate(`/api/admin/orders/${orderId}/payment`, 'PATCH', { decision }).catch((error) => setMessage(error.message));
  }

  function changeOrderStatus(order: Order, status: string) {
    if ((status === 'cancelled' || status === 'completed') && !window.confirm(`¿Confirmas cambiar el pedido #${order.orderNumber} a ${status}?`)) return;
    void mutate(`/api/admin/orders/${order.id}`, 'PATCH', { status }).catch((error) => setMessage(error.message));
  }

  function submitShipping(order: Order, formData: FormData) {
    const shippingCop = Number(formData.get('shippingCop'));
    if (!Number.isInteger(shippingCop) || shippingCop < 0) { setMessage('Ingresa un valor de envío válido.'); return; }
    if (!window.confirm(`¿Confirmas un envío de ${formatCop(shippingCop)} para el pedido #${order.orderNumber}?`)) return;
    void mutate(`/api/admin/orders/${order.id}/shipping`, 'PATCH', { shippingCop }).catch((error) => setMessage(error.message));
  }

  return (
    <>
      <div className="order-status-tabs">
        {(['verify', 'shipping', 'completed', 'cancelled'] as OrderView[]).map((view) => {
          const count = orders.filter((order) => orderBucket(order) === view).length;
          return <button key={view} className={orderView === view ? 'active' : ''} aria-pressed={orderView === view} onClick={() => setOrderView(view)}>{orderViewLabel[view]}<b>{count}</b></button>;
        })}
      </div>
      <div className="admin-table">
        <div className="admin-row order admin-head"><span>Pedido</span><span>Cliente</span><span>Total</span><span>Estado</span></div>
        {orders.filter((order) => orderBucket(order) === orderView).map((order) => <div className="admin-order-block" key={order.id}><div className="admin-row order"><span>#{order.orderNumber}<small>{new Date(order.createdAt).toLocaleDateString('es-CO')}</small></span><span>{order.customerName ?? order.email}{order.isGuest && <em className="guest-tag"> · Invitado</em>}<small>{order.email}</small></span><b>{formatCop(order.totalCop)}</b><select aria-label={`Estado del pedido ${order.orderNumber}`} value={order.status} disabled={busy} onChange={(event) => changeOrderStatus(order, event.target.value)}>{[order.status, ...(orderTransitions[order.status] ?? [])].map((status) => <option value={status} key={status}>{status}</option>)}</select></div><div className="order-payment-row"><span className={`payment-badge payment-${order.paymentStatus}`}>{paymentStatusLabel[order.paymentStatus] ?? order.paymentStatus}</span>{order.receiptUrl && <a href={order.receiptUrl} target="_blank" rel="noreferrer">Ver comprobante</a>}{order.paymentStatus === 'pending_verification' && <><button type="button" disabled={busy} onClick={() => decidePayment(order.id, 'verified')}>Aprobar pago</button><button type="button" disabled={busy} onClick={() => decidePayment(order.id, 'rejected')}>Rechazar pago</button></>}</div><form className="order-shipping-form" onSubmit={(event) => { event.preventDefault(); submitShipping(order, new FormData(event.currentTarget)); }}><label>Valor de envío<input name="shippingCop" type="number" min="0" max="100000000" defaultValue={order.shippingCop} required /></label><button disabled={busy || ['pending_verification', 'verified'].includes(order.paymentStatus)}>{order.shippingConfirmed ? 'Actualizar total' : 'Confirmar envío y total'}</button></form><details className="admin-order-details"><summary>Ver datos y productos</summary><div><p><b>Teléfono:</b> {order.shippingAddress.phone}</p><p><b>Entrega:</b> {order.shippingAddress.address}, {order.shippingAddress.city}</p>{order.customerNote && <p><b>Nota:</b> {order.customerNote}</p>}<ul>{order.items.map((item, index) => <li key={`${order.id}-${index}`}><b>{item.productName}</b> · {item.quantity} × {formatCop(item.unitPriceCop)} = {formatCop(item.lineTotalCop)}{Object.keys(item.selectedOptions).length > 0 && <small>{Object.entries(item.selectedOptions).map(([key, value]) => `${key}: ${value}`).join(' · ')}</small>}</li>)}</ul></div></details></div>)}
        {!orders.filter((order) => orderBucket(order) === orderView).length && <p className="admin-empty">No hay pedidos en esta vista.</p>}
      </div>
    </>
  );
}
