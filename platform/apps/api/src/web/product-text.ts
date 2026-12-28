/**
 * Tách ô "Mô tả sản phẩm" (văn bản thường, mỗi ý một dòng) thành đoạn giới thiệu, bảng thông số và các danh sách
 * như "Điểm nổi bật", "Ứng dụng" để trang sản phẩm trình bày thành từng mục thay vì một khối chữ dài.
 */
export interface ProductText {
  intro: string[];
  specs: { name: string; value: string }[];
  lists: { title: string; items: string[] }[];
}

const SPEC_HEADING = /^(thông số( sản phẩm| kỹ thuật| kĩ thuật)?|thông tin sản phẩm)$/i;
const LIST_HEADING = /^((đặc |ưu )?điểm nổi bật|đặc điểm|ưu điểm|tính năng( nổi bật)?|công dụng|ứng dụng|phụ kiện( đi kèm)?|bộ sản phẩm( gồm)?)$/i;
const BULLET = /^[-–•*+]\s+/;
const PAIR = /^([^:]{2,40}):\s+(.+)$/;
const NOTE = /^(lưu ý|ghi chú|chú ý)\s*:/i;

/** Phần giới thiệu trước tiêu đề mục đầu tiên. Rỗng khi mô tả mở đầu bằng "Thông số sản phẩm:" hoặc chỉ là mảnh chữ sót. */
export function productLead(text: string | null | undefined): string {
  const lines = (text ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const end = lines.findIndex((x) => { const h = x.replace(/\s*:$/, ''); return SPEC_HEADING.test(h) || LIST_HEADING.test(h); });
  const lead = (end < 0 ? lines : lines.slice(0, end)).join(' ');
  return lead.length < 30 ? '' : lead;
}

export function parseProductText(text: string | null | undefined): ProductText {
  const out: ProductText = { intro: [], specs: [], lists: [] };
  let section: 'intro' | 'specs' | string[] = 'intro';
  for (const rawLine of (text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = line.replace(/\s*:$/, '');
    if (SPEC_HEADING.test(heading)) { section = 'specs'; continue; }
    if (LIST_HEADING.test(heading)) {
      section = [];
      out.lists.push({ title: heading, items: section });
      continue;
    }
    const item = line.replace(BULLET, '');
    if (NOTE.test(item)) { out.intro.push(item); continue; }
    if (Array.isArray(section)) { section.push(item); continue; }
    const pair = section === 'specs' ? PAIR.exec(item) : null;
    if (pair) out.specs.push({ name: pair[1]!.trim(), value: pair[2]!.trim() });
    else out.intro.push(item);
  }
  out.lists = out.lists.filter((l) => l.items.length > 0);
  // Mảnh chữ sót từ dữ liệu cũ (ví dụ chỉ có "Chế độ") thì không đáng một mục mô tả.
  if (out.lists.length === 0 && out.intro.join(' ').length < 12) out.intro = [];
  return out;
}

type Spec = ProductText['specs'][number];
const specKey = (name: string) => name.trim().toLowerCase();

/** Bỏ dòng rác từ dữ liệu cũ ("Thông số: Giá trị" là tiêu đề bảng bị nhập nhầm thành thông số). */
export const realSpecs = (specs: Spec[]) => specs.filter((x) => !(specKey(x.name) === 'thông số' && specKey(x.value) === 'giá trị'));

/** Thông số viết trong ô mô tả mà bảng riêng chưa có. "Tên sản phẩm" đã là tiêu đề trang nên bỏ. */
export function extraTextSpecs(own: Spec[], text: string | null | undefined): Spec[] {
  const known = new Set(['tên sản phẩm', ...own.map((x) => specKey(x.name))]);
  return parseProductText(text).specs.filter((x) => !known.has(specKey(x.name)));
}
