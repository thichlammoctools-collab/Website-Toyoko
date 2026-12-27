/** Làm sạch nội dung bài viết: chỉ giữ các thẻ định dạng, liên kết an toàn và ảnh của chính website; thẻ luôn đóng mở đủ cặp. */
const RENAME: Record<string, string> = { h1: 'h2', h5: 'h4', h6: 'h4', b: 'strong', i: 'em', div: 'p' };
const INLINE = new Set(['strong', 'em', 'u', 'a']);
const BLOCK = new Set(['p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td']);
const VOID = new Set(['br', 'hr', 'img']);
const DROP = 'script|style|iframe|object|embed|svg|math|template|noscript|textarea|title';

const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? '').trim() : '';
};

/** Liên kết tới chính website thì bỏ tên miền để không mở thẻ mới và không lệ thuộc tên miền. */
export function safeHref(raw: string): string | null {
  const href = raw.trim().replace(/^https?:\/\/(www\.)?quangphugroup\.com(?=\/|$)/i, '') || (raw.trim() ? '/' : '');
  if (/^(https?:\/\/[^\s/]|mailto:|tel:)\S*$/i.test(href)) return href;
  return /^\/(?![/\\])\S*$/.test(href) || href === '/' ? href : null;
}
/** Ảnh trong bài chỉ lấy từ kho ảnh của website. */
export const POST_IMAGE = /^\/media\/((?:posts|products|categories|site)\/[A-Za-z0-9._%-]+)$/;

function openTag(tag: string, source: string): string | null {
  if (tag === 'a') {
    const href = safeHref(attr(source, 'href'));
    if (!href) return null;
    return `<a href="${esc(href)}"${/^https?:/i.test(href) ? ' target="_blank" rel="noopener"' : ''}>`;
  }
  if (tag === 'img') {
    const src = attr(source, 'src').replace(/^https?:\/\/(www\.|admin\.)?quangphugroup\.com(?=\/)/i, '');
    if (!POST_IMAGE.test(src)) return null;
    const size = (k: string) => { const n = Number(attr(source, k)); return Number.isInteger(n) && n > 0 && n <= 10_000 ? ` ${k}="${n}"` : ''; };
    return `<img src="${esc(src)}" alt="${esc(attr(source, 'alt').slice(0, 200))}"${size('width')}${size('height')} loading="lazy" decoding="async">`;
  }
  if (tag === 'td' || tag === 'th') {
    const span = (k: string) => { const n = Number(attr(source, k)); return Number.isInteger(n) && n > 1 && n <= 20 ? ` ${k}="${n}"` : ''; };
    return `<${tag}${span('colspan')}${span('rowspan')}>`;
  }
  return `<${tag}>`;
}

export function sanitizePostHtml(raw: string): string {
  const src = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(new RegExp(`<(${DROP})\\b[^>]*>[\\s\\S]*?</\\1\\s*>`, 'gi'), '')
    .replace(new RegExp(`<(${DROP})\\b[\\s\\S]*$`, 'gi'), '');
  const stack: string[] = [];
  let out = '';
  let last = 0;
  const popTo = (at: number) => { while (stack.length > at) out += `</${stack.pop()}>`; };
  for (const m of src.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)[^>]*>/g)) {
    out += src.slice(last, m.index).replace(/</g, '&lt;');
    last = m.index + m[0].length;
    const name = m[2]!.toLowerCase();
    const tag = RENAME[name] ?? name;
    if (m[1]) { const at = stack.lastIndexOf(tag); if (at >= 0) popTo(at); continue; }
    if (!INLINE.has(tag) && !BLOCK.has(tag) && !VOID.has(tag)) continue;
    // Khối mới mở khi đoạn văn chưa đóng: đóng đoạn văn trước, như trình duyệt vẫn làm.
    if (BLOCK.has(tag) || tag === 'hr') { const p = stack.lastIndexOf('p'); if (p >= 0) popTo(p); }
    const open = openTag(tag, m[0]);
    if (!open) continue;
    out += open;
    if (!VOID.has(tag)) stack.push(tag);
  }
  out += src.slice(last).replace(/</g, '&lt;');
  popTo(0);
  // Bỏ đoạn, đề mục và định dạng rỗng do trình soạn thảo để lại; lặp vì thẻ rỗng có thể lồng nhau.
  const EMPTY = /<(p|h2|h3|h4|li|strong|em|u|a|blockquote)(?: [^>]*)?>(?:\s|&nbsp;|<br>)*<\/\1>/g;
  for (let i = 0; i < 4; i++) { const next = out.replace(EMPTY, ''); if (next === out) break; out = next; }
  return out.trim();
}

/** Chữ thuần của bài, để làm mô tả tự động và đếm từ. */
export const postText = (html: string) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** Khoá R2 của các ảnh tải lên cho bài viết đang dùng trong nội dung. */
export const postImageKeys = (html: string) => [...new Set([...html.matchAll(/src="\/media\/(posts\/[A-Za-z0-9._-]+)"/g)].map((m) => m[1]!))];
