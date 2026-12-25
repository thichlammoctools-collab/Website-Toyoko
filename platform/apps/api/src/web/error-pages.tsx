/** Trang không tìm thấy và trang lỗi hệ thống. */
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { render } from './render';
import { SimplePage } from './pages';
import { DEFAULT_PHONE, telHref } from './format';
import { getSite } from '../data/catalog';
import { raw } from 'hono/html';

export function notFoundPage(c: Context<AppEnv>) {
  return render(c, { title: 'Không tìm thấy trang | Toyoko Quang Phú', canonical: new URL(c.req.url).pathname, noindex: true },
    <SimplePage title="Không tìm thấy trang"><div class="empty"><p>Trang bạn tìm không tồn tại hoặc đã được chuyển.</p><a class="btn btn-primary" href="/san-pham">Xem tất cả sản phẩm</a></div></SimplePage>, { status: 404 });
}

/** Trang lỗi hệ thống. Nếu cả đầu trang cũng không dựng được (mất cơ sở dữ liệu) thì trả trang tối giản. */
export async function faultPage(c: Context<AppEnv>, code: string) {
  const url = new URL(c.req.url);
  const body = (phone: string) => (
    <div class="wrap sec page">
      <div class="fault">
        <span class="fault-mark" aria-hidden="true">!</span>
        <h1>Trang đang gặp sự cố</h1>
        <p>Lỗi từ phía chúng tôi, không phải do anh chị. Giỏ hàng vẫn được giữ nguyên. Vui lòng thử lại sau giây lát.</p>
        <div class="acts"><a class="btn btn-primary" href={url.pathname + url.search}>Thử lại</a><a class="btn btn-ghost" href="/">Về trang chủ</a></div>
        <small>Cần gấp? Gọi <a href={telHref(phone)}>{phone}</a> · Mã lỗi <b>{code}</b></small>
      </div>
    </div>
  );
  try {
    const phone = (await getSite(c.env.DB)).footer?.phone || DEFAULT_PHONE;
    return await render(c, { title: 'Trang đang gặp sự cố | Toyoko Quang Phú', canonical: url.pathname, noindex: true }, body(phone), { status: 500 });
  } catch (e) {
    console.error('Error page fallback', code, e);
    c.header('Cache-Control', 'no-store');
    return c.html(<>{raw('<!DOCTYPE html>')}<html lang="vi"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Trang đang gặp sự cố</title><link rel="stylesheet" href="/assets/app.css?v=34" /></head><body>{body(DEFAULT_PHONE)}</body></html></>, 500);
  }
}
