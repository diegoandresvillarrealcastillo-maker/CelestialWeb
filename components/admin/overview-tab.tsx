import type { AdminOverview } from '@/shared/schemas';
import { formatCop } from '@/shared/format';

export function OverviewTab({ overview }: { overview: AdminOverview }) {
  return <div className="stat-grid"><article><span>Productos activos</span><b>{overview.activeProducts}</b></article><article><span>Pedidos pendientes</span><b>{overview.pendingOrders}</b></article><article><span>Pagos pendientes de verificación</span><b>{overview.pendingPaymentVerification}</b></article><article><span>Pedidos de hoy</span><b>{overview.ordersToday}</b></article><article><span>Ventas confirmadas</span><b>{formatCop(overview.confirmedRevenueCop)}</b></article></div>;
}
