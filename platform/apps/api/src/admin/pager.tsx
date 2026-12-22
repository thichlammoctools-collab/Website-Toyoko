/** Thanh phân trang dùng chung cho mọi trang danh sách trong quản trị. */
export const PER_PAGE = 30;

export const pageParam = (raw: string | undefined) => Math.max(1, Math.min(1000, Math.floor(Number(raw)) || 1));

/** Cắt một danh sách đã tải sẵn thành từng trang; số trang vượt quá thì lùi về trang cuối. */
export function paginate<T>(rows: T[], page: number, per = PER_PAGE) {
  const pages = Math.max(1, Math.ceil(rows.length / per));
  const at = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((at - 1) * per, at * per), page: at, pages, total: rows.length, per };
}

/** Trang đầu, trang cuối và hai bên trang đang xem; chỗ bỏ qua là null. */
export function pageWindow(page: number, pages: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1) out.push(p);
    else if (out[out.length - 1] !== null) out.push(null);
  }
  return out;
}

type PagerProps = { page: number; pages: number; total?: number; per?: number } & (
  | { href: (p: number) => string; base?: never; q?: never; extra?: never }
  | { href?: never; base: string; q?: string; extra?: Record<string, string> }
);

export function Pager({ page, pages, total, per = PER_PAGE, href, base, q, extra }: PagerProps) {
  if (pages <= 1 && !total) return <></>;
  const to = href ?? ((p: number) => {
    const s = new URLSearchParams({ ...extra, ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) }).toString();
    return s ? `${base}?${s}` : base!;
  });
  const from = (page - 1) * per + 1;
  return (
    <nav class="pg" aria-label="Phân trang">
      {total != null && total > 0 && from <= total && <span class="pg-sum">Hiển thị {from}–{Math.min(total, page * per)} trong {total}</span>}
      {pages > 1 && (
        <div class="pg-nums">
          {page > 1 ? <a href={to(page - 1)} rel="prev" aria-label="Trang trước">‹<i> Trước</i></a> : <span class="off" aria-hidden="true">‹<i> Trước</i></span>}
          {pageWindow(page, pages).map((p) => p === null ? <span class="gap">…</span> : p === page ? <a class="on" href={to(p)} aria-current="page">{p}</a> : <a href={to(p)}>{p}</a>)}
          {page < pages ? <a href={to(page + 1)} rel="next" aria-label="Trang sau"><i>Sau </i>›</a> : <span class="off" aria-hidden="true"><i>Sau </i>›</span>}
        </div>
      )}
    </nav>
  );
}

/** Tên sản phẩm dạng "Tên – thông số": tách làm hai dòng trong danh sách. */
export function splitName(name: string): [string, string] {
  const at = name.indexOf(' – ');
  return at < 0 ? [name, ''] : [name.slice(0, at), name.slice(at + 3)];
}
