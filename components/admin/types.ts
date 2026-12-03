export type AdminTab = 'overview' | 'products' | 'orders' | 'categories' | 'promotions' | 'payment-settings';
export type OrderView = 'verify' | 'shipping' | 'completed' | 'cancelled';

export type Mutate = (path: string, method: string, body?: object) => Promise<void>;

/** What every tab that changes data receives from the dashboard shell. */
export type AdminTabProps = {
  /** True while a change is in flight; tabs disable their buttons. */
  busy: boolean;
  mutate: Mutate;
  setMessage: (message: string) => void;
};
