import Constants from 'expo-constants';

/** Địa chỉ API: đặt trong app.json (extra.apiBase). Khi lên chính thức đổi sang tên miền thật. */
export const API_BASE: string = (Constants.expoConfig?.extra as { apiBase?: string } | undefined)?.apiBase ?? '';

export class ApiFailure extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch(API_BASE + '/api/v1' + path, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } }); }
  catch { throw new ApiFailure('Không kết nối được máy chủ, vui lòng kiểm tra mạng', 0); }
  const body = (await res.json().catch(() => null)) as { data?: T; error?: { message?: string } } | null;
  if (!res.ok) throw new ApiFailure(body?.error?.message ?? 'Có lỗi xảy ra, vui lòng thử lại', res.status);
  return body?.data as T;
}

export const mediaUrl = (key: string | null | undefined) => (key ? `${API_BASE}/media/${key}` : null);
export const vnd = (n: number) => new Intl.NumberFormat('vi-VN').format(n) + 'đ';

export interface ProductCard { id: string; slug: string; name: string; price_min: number; price_compare: number | null; image_key: string | null; in_stock: boolean; short_description: string | null }
export interface Variant { id: string; sku: string; name: string | null; unit: string; price_retail: number; price_compare: number | null; available: number; allow_backorder: number }
export interface ProductDetail { id: string; slug: string; name: string; brand: string; short_description: string | null; warranty_months: number; variants: Variant[]; specs: { name: string; value: string }[]; images: { r2_key: string }[] }
export interface QuoteLine { variantId: string; sku: string; name: string; unitPrice: number; quantity: number; image: string | null }
export interface Quote { lines: QuoteLine[]; subtotal: number; discount: number; shippingFee: number; total: number; freeShippingThreshold: number; coupon: { code: string } | null; paymentMethods: string[] }
export interface Province { code: string; name: string }
export interface OrderCreated { code: string; status: string; total: number; paymentMethod: string; phone: string }
export interface OrderView { code: string; status: string; status_label: string; payment_method: string; payment_status: string; total: number; shipping_fee: number; items: { name: string; quantity: number; unit_price: number }[]; events: { label: string; created_at: number }[]; can_cancel: boolean; payment: { checkout_url?: string; qr_url?: string; transfer_content?: string; bank?: { bankId: string; accountNo: string; accountName: string } } | null }

export interface Account { id: string; email: string; name: string | null }
export interface AuthOptions { otp: boolean; google: boolean; googleClientIds: string[] }
export interface MyOrder { code: string; status: string; total: number; created_at: number }
let authToken: string | null = null;
export const setAuthToken = (t: string | null) => { authToken = t; };
const authed = (): Record<string, string> => (authToken ? { authorization: `Bearer ${authToken}` } : {});

export const api = {
  authOptions: () => call<AuthOptions>('/auth/options'),
  requestOtp: (email: string) => call<{ ok: boolean }>('/auth/otp/request', { method: 'POST', body: JSON.stringify({ email }) }),
  verifyOtp: (email: string, code: string) => call<{ token: string; account: Account }>('/auth/otp/verify', { method: 'POST', body: JSON.stringify({ email, code }) }),
  google: (idToken: string) => call<{ token: string; account: Account }>('/auth/google', { method: 'POST', body: JSON.stringify({ idToken }) }),
  me: () => call<Account>('/me', { headers: authed() }),
  myOrders: () => call<MyOrder[]>('/me/orders', { headers: authed() }),
  myOrder: (code: string) => call<OrderView>(`/me/orders/${encodeURIComponent(code)}`, { headers: authed() }),
  logout: () => call<{ ok: boolean }>('/auth/logout', { method: 'POST', headers: authed() }),
  products: (q: string, page = 1) => call<ProductCard[]>(`/products?limit=24&page=${page}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
  product: (slug: string) => call<ProductDetail>(`/products/${encodeURIComponent(slug)}`),
  provinces: () => call<Province[]>('/shipping/provinces'),
  quote: (items: { variantId: string; quantity: number }[], provinceCode?: string, couponCode?: string) =>
    call<Quote>('/cart/quote', { method: 'POST', body: JSON.stringify({ items, provinceCode, couponCode: couponCode || undefined }) }),
  order: (body: unknown) => call<OrderCreated>('/orders', { method: 'POST', body: JSON.stringify(body) }),
  track: (code: string, phone: string) => call<OrderView>(`/orders/track?code=${encodeURIComponent(code)}&phone=${encodeURIComponent(phone)}`),
  cancel: (code: string, phone: string) => call<{ ok: boolean }>(`/orders/${encodeURIComponent(code)}/cancel`, { method: 'POST', body: JSON.stringify({ phone }) }),
};
