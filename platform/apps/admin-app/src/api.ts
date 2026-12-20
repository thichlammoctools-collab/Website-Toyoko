import Constants from 'expo-constants';

export const API_BASE: string = (Constants.expoConfig?.extra as { apiBase?: string } | undefined)?.apiBase ?? '';
export class ApiFailure extends Error { constructor(message: string, readonly status: number) { super(message); } }
let token: string | null = null;
export const setToken = (t: string | null) => { token = t; };
export const vnd = (n: number) => new Intl.NumberFormat('vi-VN').format(n) + 'đ';

type Envelope<T, M> = { data: T; meta: M };
async function call<T, M = unknown>(path: string, init?: RequestInit): Promise<Envelope<T, M>> {
  let res: Response;
  try { res = await fetch(API_BASE + '/api/v1' + path, { ...init, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init?.headers ?? {}) } }); }
  catch { throw new ApiFailure('Không kết nối được máy chủ, vui lòng kiểm tra mạng', 0); }
  const body = (await res.json().catch(() => null)) as (Envelope<T, M> & { error?: { message?: string } }) | null;
  if (!res.ok) throw new ApiFailure(body?.error?.message ?? 'Có lỗi xảy ra, vui lòng thử lại', res.status);
  return body as Envelope<T, M>;
}
const post = <T,>(path: string, body: unknown = {}) => call<T>(path, { method: 'POST', body: JSON.stringify(body) });

export interface StaffInfo { name: string; email: string; permissions: string[] }
export interface OrderRow { code: string; status: string; payment_method: string; payment_status: string; total: number; customer_name: string; customer_phone: string; created_at: number }
export interface OrderDetail {
  order: { code: string; status: string; payment_method: string; payment_status: string; subtotal: number; discount: number; shipping_fee: number; total: number; customer_name: string; customer_phone: string; customer_note: string | null };
  items: { sku: string; name: string; unit_price: number; quantity: number }[];
  events: { to_status: string; actor_type: string; reason: string | null; created_at: number; staff_name: string | null }[];
  notes: { body: string; staff_name: string | null; created_at: number }[];
  address: Record<string, string>;
}
export interface StockRow { variant_id: string; sku: string; name: string; on_hand: number | null; reserved: number | null; allow_backorder: number }

export interface RefundRow { id: string; amount: number; reason: string; status: string; created_at: number; resolved_at: number | null; code: string; customer_name: string; customer_phone: string }

export const STATUS_LABEL: Record<string, string> = {
  pending_payment: 'Chờ thanh toán', pending_confirm: 'Chờ xác nhận', confirmed: 'Đã xác nhận', packing: 'Đang đóng gói', handed_over: 'Đã giao cho hãng',
  shipping: 'Đang giao', delivered: 'Đã giao', completed: 'Hoàn tất', returning: 'Đang hoàn hàng', returned: 'Đã nhận hàng hoàn', cancelled: 'Đã huỷ',
};

export const api = {
  login: async (email: string, password: string) => (await post<{ token: string; staff: StaffInfo }>('/staff/login', { email, password })).data,
  logout: () => post('/staff/logout'),
  me: async () => (await call<StaffInfo>('/staff/me')).data,
  orders: async (status: string, q: string, page: number) => {
    const r = await call<OrderRow[], { total: number; pages: number; counts: Record<string, number>; pendingRefunds: number }>(`/staff/orders?page=${page}${status ? `&status=${status}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
    return { rows: r.data, ...r.meta };
  },
  order: async (code: string) => (await call<OrderDetail>(`/staff/orders/${encodeURIComponent(code)}`)).data,
  act: (code: string, action: string, body: unknown = {}) => post(`/staff/orders/${encodeURIComponent(code)}/${action}`, body),
  refunds: async () => (await call<{ pending: RefundRow[]; done: RefundRow[] }>('/staff/refunds')).data,
  refundDone: (id: string, method: string, note?: string) => post(`/staff/refunds/${encodeURIComponent(id)}/done`, { method, note }),
  stock: async (q: string, page: number) => { const r = await call<StockRow[], { total: number; pages: number }>(`/staff/stock?page=${page}${q ? `&q=${encodeURIComponent(q)}` : ''}`); return { rows: r.data, ...r.meta }; },
  receive: (variantId: string, qty: number) => post(`/staff/stock/${variantId}/receive`, { qty }),
  count: (variantId: string, qty: number) => post(`/staff/stock/${variantId}/count`, { qty }),
};
