import { normalizeVnPhone } from '@toyoko/shared';

/** Mở thẳng cuộc trò chuyện Zalo theo số di động. Không có số hợp lệ (trống, số bàn) thì không hiện nút. */
export function ZaloButton({ phone, name }: { phone?: string | null; name: string }) {
  const n = normalizeVnPhone(phone ?? '');
  if (!n) return null;
  return <a class="btn sm zalo" href={`https://zalo.me/${n}`} target="_blank" rel="noopener noreferrer" aria-label={`Nhắn Zalo cho ${name}: ${n}`} title={`Nhắn Zalo ${n}`}>Zalo</a>;
}
