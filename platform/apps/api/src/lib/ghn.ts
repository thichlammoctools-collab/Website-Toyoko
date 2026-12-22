import type { Env } from '../env';
import { ApiError } from './errors';

export interface GhnConfig { token: string; shopId: string; webhookKey: string; baseUrl?: string }

/** Khoá đặt ở Worker secrets. Nơi khác gọi loadGhn (data/integrations.ts) để lấy cả khoá nhập ở trang quản trị. */
export function ghnEnvConfig(env: Env): GhnConfig | null {
  if (!env.GHN_TOKEN || !env.GHN_SHOP_ID || !env.GHN_WEBHOOK_KEY) return null;
  return { token: env.GHN_TOKEN, shopId: env.GHN_SHOP_ID, webhookKey: env.GHN_WEBHOOK_KEY };
}

const BASE = 'https://online-gateway.ghn.vn/shiip/public-api';

async function call<T>(cfg: GhnConfig, path: string, body?: unknown): Promise<T> {
  const res = await fetch((cfg.baseUrl ?? BASE) + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', Token: cfg.token, ShopId: cfg.shopId },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as { code?: number; message?: string; data?: T; code_message_value?: string } | null;
  if (!res?.ok || json?.code !== 200) {
    console.error('ghn error', path, res?.status, json?.code, json?.message);
    throw new ApiError(422, 'carrier_error', `GHN từ chối: ${json?.code_message_value || json?.message || 'không kết nối được'}`);
  }
  return json.data as T;
}

export interface CheckResult { ok: boolean; /** Không kết nối được nên chưa biết khoá đúng hay sai. */ unreachable?: boolean; message: string }

/** Hỏi GHN danh sách shop của token để biết token đúng và mã shop thuộc token đó. */
export async function checkGhn(cfg: GhnConfig): Promise<CheckResult> {
  const res = await fetch(`${cfg.baseUrl ?? BASE}/v2/shop/all?offset=0&limit=200`, { headers: { Token: cfg.token } }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as { code?: number; data?: { shops?: { _id: number; name?: string; address?: string }[] | null } } | null;
  if (!res || res.status >= 500 || !json) return { ok: false, unreachable: true, message: 'Chưa liên lạc được với GHN, vui lòng thử lại sau ít phút' };
  if (!res.ok || json.code !== 200) return { ok: false, message: 'GHN không nhận token này. Hãy chép lại token trong trang quản lý GHN' };
  const shop = json.data?.shops?.find((s) => String(s._id) === cfg.shopId);
  if (!shop) return { ok: false, message: `Token đúng nhưng tài khoản GHN không có shop mang mã ${cfg.shopId}` };
  return { ok: true, message: `Shop ${shop.name || cfg.shopId}${shop.address ? `, lấy hàng tại ${shop.address}` : ''}` };
}

/** Bỏ dấu, chữ thường, bỏ tiền tố hành chính để so khớp tên địa danh. */
export const normName = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()
    .replace(/\b(thanh pho|tinh|quan|huyen|thi xa|thi tran|phuong|xa|tp\.?|q\.?|p\.?)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

export interface GhnPlace { districtId: number; wardCode: string; districtName: string; wardName: string }

/** Tìm quận/huyện và phường/xã GHN theo tên tỉnh và tên phường/xã khách nhập. Trả null nếu không khớp chắc chắn. */
export async function resolveAddress(cfg: GhnConfig, provinceName: string, wardText: string): Promise<GhnPlace | null> {
  const wantProv = normName(provinceName); const wantWard = normName(wardText);
  if (!wantWard) return null;
  const provinces = await call<{ ProvinceID: number; ProvinceName: string }[]>(cfg, '/master-data/province');
  const prov = provinces.find((p) => normName(p.ProvinceName) === wantProv) ?? provinces.find((p) => normName(p.ProvinceName).includes(wantProv) || wantProv.includes(normName(p.ProvinceName)));
  if (!prov) return null;
  const districts = await call<{ DistrictID: number; DistrictName: string }[]>(cfg, '/master-data/district', { province_id: prov.ProvinceID });
  const matches: GhnPlace[] = [];
  for (const d of districts) {
    const wards = await call<{ WardCode: string; WardName: string }[] | null>(cfg, `/master-data/ward?district_id=${d.DistrictID}`, { district_id: d.DistrictID });
    for (const w of wards ?? []) if (normName(w.WardName) === wantWard) matches.push({ districtId: d.DistrictID, wardCode: w.WardCode, districtName: d.DistrictName, wardName: w.WardName });
  }
  return matches.length === 1 ? matches[0]! : null; // trùng tên ở nhiều quận → để nhân viên chọn tay
}

export interface GhnOrderInput {
  clientOrderCode: string; toName: string; toPhone: string; toAddress: string; toDistrictId: number; toWardCode: string;
  codAmount: number; insuranceValue: number; weightG: number; note?: string;
  items: { name: string; quantity: number; weight?: number }[];
}

export async function createGhnOrder(cfg: GhnConfig, i: GhnOrderInput): Promise<{ trackingCode: string; fee: number }> {
  const r = await call<{ order_code: string; total_fee: number }>(cfg, '/v2/shipping-order/create', {
    payment_type_id: 1, // shop trả phí, khách chỉ trả tiền hàng (COD)
    required_note: 'CHOXEMHANGKHONGTHU', service_type_id: 2, client_order_code: i.clientOrderCode,
    to_name: i.toName, to_phone: i.toPhone, to_address: i.toAddress, to_district_id: i.toDistrictId, to_ward_code: i.toWardCode,
    cod_amount: i.codAmount, insurance_value: i.insuranceValue, weight: i.weightG, length: 20, width: 20, height: 15, note: i.note ?? '',
    items: i.items.map((x) => ({ name: x.name, quantity: x.quantity, weight: x.weight ?? 500 })),
  });
  return { trackingCode: r.order_code, fee: r.total_fee };
}

export async function cancelGhnOrder(cfg: GhnConfig, trackingCode: string): Promise<void> {
  await call(cfg, '/v2/switch-status/cancel', { order_codes: [trackingCode] });
}

/** Trạng thái GHN → bước tiếp theo của đơn. */
export function mapGhnStatus(status: string): 'shipping' | 'delivered' | 'returning' | 'returned' | null {
  switch (status) {
    case 'picked': case 'storing': case 'transporting': case 'sorting': case 'delivering': case 'money_collect_delivering': return 'shipping';
    case 'delivered': case 'money_collect_delivering_done': return 'delivered';
    case 'delivery_fail': case 'waiting_to_return': case 'return': case 'return_transporting': case 'return_sorting': case 'returning': return 'returning';
    case 'returned': return 'returned';
    default: return null;
  }
}
