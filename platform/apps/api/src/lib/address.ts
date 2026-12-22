import { PROVINCES } from '@toyoko/shared';

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[.\s]+/g, ' ').trim();
const provinceKey = (s: string) => plain(s).replace(/^(thanh pho|tinh|tp)(?= )/, '').replace(/[\s-]+/g, '');

/** Tên viết tắt và tên tỉnh cũ (trước khi sắp xếp còn 34 tỉnh, thành năm 2025) → tỉnh hiện nay. */
const OLD: Record<string, string> = {
  'ha-noi': 'hn', hcm: 'hcm,tphcm,ho chi minh,sai gon,binh duong,ba ria vung tau,vung tau', 'hai-phong': 'hai duong', 'da-nang': 'quang nam', 'can-tho': 'soc trang,hau giang', hue: 'thua thien hue',
  'tuyen-quang': 'ha giang', 'lao-cai': 'yen bai', 'thai-nguyen': 'bac kan', 'phu-tho': 'vinh phuc,hoa binh', 'bac-ninh': 'bac giang', 'hung-yen': 'thai binh', 'ninh-binh': 'ha nam,nam dinh',
  'quang-tri': 'quang binh', 'quang-ngai': 'kon tum', 'gia-lai': 'binh dinh', 'khanh-hoa': 'ninh thuan', 'lam-dong': 'dak nong,dac nong,binh thuan', 'dak-lak': 'dac lac,daklak,phu yen',
  'dong-nai': 'binh phuoc', 'tay-ninh': 'long an', 'vinh-long': 'ben tre,tra vinh', 'dong-thap': 'tien giang', 'ca-mau': 'bac lieu', 'an-giang': 'kien giang',
};
const CURRENT = new Map<string, string>(PROVINCES.map((p) => [provinceKey(p.name), p.code]));
const FORMER = new Map(Object.entries(OLD).flatMap(([code, names]) => names.split(',').map((n) => [provinceKey(n), code] as const)));
const ABBREVIATED = new Set(['hn', 'hcm', 'tphcm', 'hochiminh', 'saigon', 'thuathienhue', 'daclac'].map(provinceKey));

const WARD = /^(phuong |p ?\d|p [a-z]|xa |x [a-z]|thi tran |tt [a-z]|dac khu )/;

/**
 * Tách địa chỉ viết một dòng ("234 Bình Thới, Phường 10, Quận 11, TP.HCM") thành các ô của đơn hàng.
 * Chỉ nhận phần chắc chắn; phần không nhận ra để trống cho nhân viên điền. Quận/huyện và tên tỉnh cũ được giữ trong ô số nhà, tên đường,
 * vì ô phường/xã phải là tên phường đúng thì mới tạo được vận đơn GHN.
 */
export function splitAddress(address: string): { provinceCode: string; ward: string; street: string } {
  const parts = address.split(/[,;\n]+|\s[-–]\s/).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1 && /^viet ?nam$/.test(plain(parts.at(-1)!))) parts.pop();
  let provinceCode = ''; let former = '';
  if (parts.length > 1) {
    const key = provinceKey(parts.at(-1)!);
    provinceCode = CURRENT.get(key) ?? FORMER.get(key) ?? '';
    if (provinceCode) { const last = parts.pop()!; if (!CURRENT.has(key) && !ABBREVIATED.has(key)) former = last; }
  }
  const at = parts.findIndex((s, i) => i > 0 && WARD.test(plain(s)));
  const ward = at > 0 ? parts.splice(at, 1)[0]!.replace(/^p\.?\s*(?=\d)/i, 'Phường ').replace(/^p\.\s*/i, 'Phường ').replace(/^x\.\s*/i, 'Xã ').replace(/^tt\.?\s+/i, 'Thị trấn ') : '';
  return { provinceCode, ward, street: [...parts, former].filter(Boolean).join(', ') };
}
