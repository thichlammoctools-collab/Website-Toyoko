

const SAFE_HTML_TAGS = new Set(['p', 'br', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'blockquote', 'hr']);

export function sanitizeDescriptionHtml(raw: string): string {
  const withoutDangerous = raw
    .replace(/<(script|style|iframe|object|embed|svg|math)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|svg|math)\b[\s\S]*$/gi, '');
  let out = '';
  let last = 0;
  const tagRe = /<\/?[a-zA-Z][^>]*>|<!--[\s\S]*?-->/g;
  for (const m of withoutDangerous.matchAll(tagRe)) {
    const idx = m.index!;
    out += withoutDangerous.slice(last, idx).replace(/</g, '&lt;');
    const tagMatch = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)(?:\s|>|\/|$)/.exec(m[0]);
    if (tagMatch) {
      const closing = tagMatch[1] === '/';
      const tag = tagMatch[2]!.toLowerCase();
      if (SAFE_HTML_TAGS.has(tag)) {
        out += tag === 'br' || tag === 'hr' ? `<${tag}>` : closing ? `</${tag}>` : `<${tag}>`;
      }
    }
    last = idx + m[0].length;
  }
  out += withoutDangerous.slice(last).replace(/</g, '&lt;');
  return out.trim();
}
