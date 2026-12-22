import { normalizeVnPhone } from '@toyoko/shared';
import { splitAddress } from '../lib/address';

type Address = { provinceCode: string; ward: string; street: string };
export interface FoundCustomer { name: string; phone: string; email: string; address: Address | null; orders: number; lastOrderAt: number | null }

const LIMIT = 8;
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const parseAddress = (raw: string | null): Address | null => {
  if (!raw) return null;
  try {
    const a = JSON.parse(raw) as Partial<Address>;
    return a.ward ? { provinceCode: a.provinceCode ?? '', ward: a.ward, street: a.street ?? '' } : null;
  } catch { return null; }
};

/**
 * Tìm khách lẻ theo tên (không cần gõ dấu) hoặc số điện thoại, từ các đơn đã đặt và tài khoản khách.
 * Mỗi số điện thoại là một khách, thông tin lấy theo đơn gần nhất.
 */
export async function findCustomers(db: D1Database, query: string): Promise<FoundCustomer[]> {
  const q = query.trim().slice(0, 60);
  let where: (names: string[], phones: string[]) => string;
  let args: string[]; let words: string[] = [];
  if (/^[+\d][\d\s.\-()]*$/.test(q)) {
    const digits = q.replace(/\D/g, '').replace(/^84(?=\d{3})/, q.startsWith('+') ? '0' : '84').slice(0, 15);
    if (digits.length < 3) return [];
    args = [`%${digits}%`];
    where = (_, phones) => phones.map((p) => `${p} LIKE ?1`).join(' OR ');
  } else {
    words = plain(q).split(/[^a-z0-9]+/).filter(Boolean).slice(0, 5).map((w) => w.slice(0, 20));
    if (words.join('').length < 2) return [];
    // LIKE của SQLite phân biệt dấu: thay chữ có thể mang dấu bằng "_" để lấy ứng viên, rồi so lại không dấu ở dưới
    args = words.map((w) => `%${w.replace(/[aeiouyd]/g, '_')}%`);
    where = (names) => names.map((n) => `(${words.map((_, i) => `${n} LIKE ?${i + 1}`).join(' AND ')})`).join(' OR ');
  }
  const hit = (...names: (string | null)[]) => !words.length || names.some((n) => { const p = plain(n ?? ''); return words.every((w) => p.includes(w)); });

  const [orders, accounts] = await Promise.all([
    // Cột không gộp đi theo dòng có MAX(created_at): SQLite bảo đảm điều này
    db.prepare(`SELECT customer_name AS name, customer_phone AS phone, MAX(created_at) AS at FROM orders
      WHERE customer_type = 'retail' AND (${where(['customer_name'], ['customer_phone'])}) GROUP BY customer_phone ORDER BY at DESC LIMIT 200`).bind(...args).all<{ name: string; phone: string; at: number }>(),
    db.prepare(`SELECT name, contact_name, email, contact_phone, phone, address, ship_address FROM customer_accounts
      WHERE type = 'retail' AND (${where(['name', 'contact_name'], ['contact_phone', 'phone'])}) ORDER BY created_at DESC LIMIT 200`).bind(...args)
      .all<{ name: string | null; contact_name: string | null; email: string; contact_phone: string | null; phone: string | null; address: string | null; ship_address: string | null }>(),
  ]);

  const top = orders.results.filter((o) => hit(o.name)).slice(0, LIMIT);
  const details = top.length ? await db.batch<{ n: number; email: string | null; address: string | null }>(top.map((o) => db.prepare(`SELECT COUNT(*) AS n,
      (SELECT customer_email FROM orders WHERE customer_phone = ?1 AND customer_type = 'retail' AND customer_email != '' ORDER BY created_at DESC LIMIT 1) AS email,
      (SELECT shipping_address FROM orders WHERE customer_phone = ?1 AND customer_type = 'retail' AND json_extract(shipping_address, '$.ward') != '' ORDER BY created_at DESC LIMIT 1) AS address
    FROM orders WHERE customer_phone = ?1 AND customer_type = 'retail'`).bind(o.phone))) : [];
  const found: FoundCustomer[] = top.map((o, i) => {
    const d = details[i]!.results[0]!;
    return { name: o.name, phone: o.phone, email: d.email ?? '', address: parseAddress(d.address), orders: d.n, lastOrderAt: o.at };
  });

  for (const a of accounts.results) {
    if (!hit(a.name, a.contact_name)) continue;
    const phone = normalizeVnPhone(a.contact_phone ?? '') ?? normalizeVnPhone(a.phone ?? '') ?? '';
    const address = parseAddress(a.ship_address) ?? (a.address ? splitAddress(a.address) : null);
    const same = found.find((f) => (phone && f.phone === phone) || f.email.toLowerCase() === a.email);
    if (same) { same.email ||= a.email; same.address ??= address; } else if (found.length < LIMIT) found.push({ name: a.contact_name ?? a.name ?? '', phone, email: a.email, address, orders: 0, lastOrderAt: null });
  }
  return found;
}
