import { can, type Staff } from './auth';
import type { AccountFilter, AccountRow } from '../data/dealers';
import { ExportLinks } from './list-tools';
import { AdminLayout, EmptyList, FindBox, type Flash, FlashMsg, fmtDay, Initial, PageHead } from './views';
import { ZaloButton } from './zalo';
import { Pager } from './pager';

/** Ô người liên hệ của đại lý; dùng chung cho mọi pop up tạo, sửa đại lý. */
export const DealerContactFields = ({ v }: { v: (k: string) => string }) => (
  <div class="two">
    <label>Người liên hệ<input name="contact_name" value={v('contact_name')} maxlength={120} autocomplete="off" /></label>
    <label>Số điện thoại<input name="contact_phone" type="tel" value={v('contact_phone')} maxlength={20} autocomplete="off" /></label>
  </div>
);
export const AddressField = ({ v }: { v: (k: string) => string }) => (
  <label>Địa chỉ<input name="address" value={v('address')} placeholder="Số nhà, đường, phường/xã, tỉnh/thành" maxlength={300} autocomplete="off" /></label>
);

/** Nút xoá trong pop up sửa khách, đại lý. Chỉ hiện khi chưa có đơn; máy chủ còn kiểm tra công nợ và bảo hành. */
export const DeleteAccount = ({ action, title, csrf, label }: { action: string; title: string; csrf: string; label: string }) => (
  <form method="post" action={action} class="switch-type" data-confirm={`Xoá ${title}? Tài khoản đăng nhập cũng bị xoá, không hoàn tác được.`}><input type="hidden" name="_csrf" value={csrf} /><button class="btn danger">{label}</button></form>
);

/** Các ô chung của pop up tạo và sửa khách lẻ. */
const CustomerFields = ({ v, lockEmail }: { v: (k: string) => string; lockEmail?: boolean }) => (
  <>
    <label>Email<input name="email" type="email" value={v('email')} required placeholder="khach@congty.vn" maxlength={255} autocomplete="off" readonly={lockEmail} /></label>
    {lockEmail && <p class="muted">Khách đã đăng nhập hoặc đã có đơn theo email này nên không đổi được.</p>}
    <div class="two">
      <label>Họ tên<input name="name" value={v('name')} maxlength={120} autocomplete="off" /></label>
      <label>Số điện thoại<input name="contact_phone" type="tel" value={v('contact_phone')} maxlength={20} autocomplete="off" /></label>
    </div>
    <AddressField v={v} />
    <label>Tên công ty (không bắt buộc)<input name="company_name" value={v('company_name')} maxlength={200} /></label>
    <label>Mã số thuế (không bắt buộc)<input name="tax_code" value={v('tax_code')} inputmode="numeric" placeholder="10 hoặc 13 chữ số" maxlength={20} /></label>
  </>
);

/** Ô chọn của thanh bộ lọc, tô đỏ khi đang lọc. */
export const FilterSelect = ({ name, label, value, options }: { name: string; label: string; value?: string; options: [string, string][] }) => (
  <select name={name} aria-label={label} class={value ? 'on' : ''}><option value="">{label}: tất cả</option>{options.map(([v, l]) => <option value={v} selected={value === v}>{l}</option>)}</select>
);
const ORDER_FILTER: [string, string][] = [['co', 'Đã có đơn'], ['chua', 'Chưa có đơn']];
export const JOINED_FILTER: [string, string][] = [['30', '30 ngày qua'], ['90', '90 ngày qua'], ['365', '1 năm qua']];

export const activeParams = (o: Record<string, string | undefined>) => Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => !!e[1]));

export function CustomersPage({ staff, rows, total, page, pages, q, filter, flash, form, editId }: { staff: Staff; rows: AccountRow[]; total: number; page: number; pages: number; q?: string; filter: AccountFilter; flash?: Flash; form?: Record<string, unknown>; editId?: string }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const canEdit = can(staff, 'customers.write');
  const typed = (k: string) => (typeof form?.[k] === 'string' ? form[k] : '');
  const newOpen = !!form && !editId;
  // Lỗi hiện ngay trong pop up đang mở; khách đang sửa không nằm ở trang này thì hiện đầu trang.
  const inDialog = newOpen || rows.some((a) => a.id === editId);
  const active = activeParams({ don: filter.orders, 'tham-gia': filter.joined });
  return (
    <AdminLayout title="Khách hàng" staff={staff} nav="customers">
      <PageHead title="Khách hàng" count={`${total} khách`} sub="Hồ sơ khách lẻ, số đơn và ngày tham gia.">{total > 0 && can(staff, 'exports.write') && <ExportLinks base="/quan-tri/khach-hang" params={{ q, don: filter.orders, 'tham-gia': filter.joined }} />}{canEdit && <button type="button" class="btn primary" data-dialog="customer-new">+ Tạo khách hàng</button>}</PageHead>
      {!inDialog && <FlashMsg f={flash} />}
      {canEdit && (
        <dialog id="customer-new" class="ad-dialog" aria-labelledby="customer-new-title" open={newOpen}>
          <div class="ad-dialog-head"><h2 id="customer-new-title">Tạo khách hàng mới</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
          {newOpen && <FlashMsg f={flash} />}
          <form method="post" action="/quan-tri/khach-hang" class="stack customer-form">{csrf}
            <CustomerFields v={typed} />
            <div class="ad-dialog-foot"><button class="btn primary">Tạo khách hàng</button></div>
          </form>
        </dialog>
      )}
      <form method="get" action="/quan-tri/khach-hang" class="ad-card toolbar customer-filter" data-autosubmit>
        <div class="ad-search"><FindBox q={q} placeholder="Tìm tên, email, SĐT, công ty" /></div>
        <div class="filters">
          <FilterSelect name="don" label="Đơn hàng" value={filter.orders} options={ORDER_FILTER} />
          <FilterSelect name="tham-gia" label="Tham gia" value={filter.joined} options={JOINED_FILTER} />
          {Object.keys(active).length > 0 && <a href={q ? `/quan-tri/khach-hang?q=${encodeURIComponent(q)}` : '/quan-tri/khach-hang'}>Xoá bộ lọc</a>}
        </div>
      </form>
      {rows.length === 0 ? <EmptyList title={q || Object.keys(active).length > 0 ? 'Không tìm thấy khách hàng phù hợp' : 'Chưa có khách hàng'} text={q || Object.keys(active).length > 0 ? 'Thử tên, email, số điện thoại hoặc bộ lọc khác.' : 'Khách tạo tài khoản hoặc được thêm mới sẽ hiện ở đây.'}>{(q || Object.keys(active).length > 0) && <a class="btn" href="/quan-tri/khach-hang">Xoá tìm và lọc</a>}</EmptyList> : (
      <div class="table-wrap cards customer-cards"><table>
        <thead><tr><th>Khách</th><th>Công ty / MST</th><th>Liên hệ</th><th class="num">Số đơn</th><th>Tham gia</th>{canEdit && <th></th>}</tr></thead>
        <tbody>
          {rows.map((a) => {
            const editing = a.id === editId;
            const saved: Record<string, string> = { email: a.email, name: a.name ?? '', contact_phone: a.contact_phone ?? '', company_name: a.company_name ?? '', tax_code: a.tax_code ?? '', address: a.address ?? '' };
            const title = a.name || a.email;
            return (
              <tr>
                <td class="c-who"><span class="who-ava"><Initial name={title} /><span><strong>{title}</strong>{title !== a.email && <span class="muted c-mail">{a.email}</span>}</span><ZaloButton phone={a.zalo_phone} name={title} /></span></td>
                <td class="c-info c-company">{a.company_name}{a.tax_code && <div class="muted">MST {a.tax_code}</div>}</td>
                <td class="c-info c-contact">{a.contact_phone && <a class="c-call" href={`tel:${a.contact_phone}`}>{a.contact_phone}</a>}{a.address && <p class="muted c-addr">{a.address}</p>}</td>
                <td class="c-orders num">{a.orders}<span class="m-only"> đơn</span></td>
                <td class="c-date"><span class="m-only">Tham gia </span>{fmtDay(a.created_at)}</td>
                {canEdit && (
                  <td class="c-act">
                    <button type="button" class="btn sm" data-dialog={`customer-${a.id}`} aria-label={`Sửa ${a.name || a.email}`}>Sửa</button>
                    <dialog id={`customer-${a.id}`} class="ad-dialog" aria-label={`Sửa ${a.name || a.email}`} open={editing}>
                      <div class="ad-dialog-head"><h2>{a.name || a.email}</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
                      {editing && <FlashMsg f={flash} />}
                      <form method="post" action={`/quan-tri/khach-hang/${a.id}`} class="stack customer-form">{csrf}
                        <CustomerFields v={(k) => (editing ? typed(k) : saved[k] ?? '')} lockEmail={a.orders > 0 || !!a.last_login_at} />
                        <div class="ad-dialog-foot"><button class="btn primary">Lưu</button></div>
                      </form>
                      <form method="post" action={`/quan-tri/khach-hang/${a.id}/thanh-dai-ly`} class="switch-type" data-confirm={`Chuyển ${title} thành đại lý? Khách sẽ thấy giá đại lý khi đăng nhập.`}>{csrf}<button class="btn">Chuyển thành đại lý</button></form>
                      {a.orders === 0 && <DeleteAccount action={`/quan-tri/khach-hang/${a.id}/xoa`} title={title} csrf={staff.csrf} label="Xoá khách hàng" />}
                    </dialog>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table></div>
      )}
      <Pager base="/quan-tri/khach-hang" q={q} extra={active} page={page} pages={pages} total={total} />
    </AdminLayout>
  );
}
