/** Chữ thường, bỏ dấu: gõ "may khoan" vẫn tìm ra "Máy khoan". */
export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

/** Tìm trong danh sách đã tải sẵn: dòng khớp khi có đủ mọi từ đang gõ ở bất kỳ ô nào. */
export function finder(q?: string) {
  const words = plain(q ?? '').split(/\s+/).filter(Boolean);
  return (...fields: (string | null | undefined)[]) => {
    if (!words.length) return true;
    const text = plain(fields.filter(Boolean).join(' '));
    return words.every((w) => text.includes(w));
  };
}
