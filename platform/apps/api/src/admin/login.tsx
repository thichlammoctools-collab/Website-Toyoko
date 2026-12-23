/** Đăng nhập, đăng xuất và tạo tài khoản chủ cửa hàng đầu tiên. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { createFirstOwner, loadStaff, login, logout, requireStaff, sameOrigin, setSessionCookie } from './auth';
import { LoginPage, SetupPage } from './login-views';
import { ApiError } from '../lib/errors';
import { clientIp } from '../lib/ratelimit';
import { safeReturnPath } from '../data/order-link';
import { safeEqual } from '../lib/payos';
import { deleteCookie } from 'hono/cookie';

export const loginRoutes = new Hono<AppEnv>();

loginRoutes.get('/dang-nhap', async (c) => ((await loadStaff(c)) ? c.redirect('/quan-tri/tong-quan', 302) : c.html(<LoginPage />)));
loginRoutes.post('/dang-nhap', async (c) => {
  if (!sameOrigin(c)) throw new ApiError(403, 'bad_origin', 'Yêu cầu không hợp lệ');
  const f = await c.req.parseBody();
  try {
    const token = await login(c.env.DB, String(f.email ?? ''), String(f.password ?? ''), clientIp(c.req.raw), c.req.header('user-agent') ?? '');
    if (!token) return c.html(<LoginPage error="Email hoặc mật khẩu không đúng" />, 401);
    setSessionCookie(c, token);
    return c.redirect(safeReturnPath(c.req.query('ve')) ?? '/quan-tri/tong-quan', 303);
  } catch (e) {
    if (e instanceof ApiError && e.status === 429) return c.html(<LoginPage error="Thử quá nhiều lần, vui lòng đợi 15 phút rồi thử lại" />, 429);
    throw e;
  }
});
loginRoutes.post('/dang-xuat', requireStaff(), async (c) => { await logout(c); return c.redirect('/quan-tri/dang-nhap', 303); });

async function setupAvailable(c: Context<AppEnv>) {
  if (!c.env.ADMIN_SETUP_TOKEN) return false;
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM staff').first<{ n: number }>();
  return (n?.n ?? 0) === 0;
}
loginRoutes.get('/thiet-lap', async (c) => ((await setupAvailable(c)) ? c.html(<SetupPage />) : c.notFound()));
loginRoutes.post('/thiet-lap', async (c) => {
  if (!(await setupAvailable(c))) return c.notFound();
  if (!sameOrigin(c)) throw new ApiError(403, 'bad_origin', 'Yêu cầu không hợp lệ');
  const f = await c.req.parseBody();
  if (!safeEqual(String(f.token ?? ''), c.env.ADMIN_SETUP_TOKEN!)) return c.html(<SetupPage error="Mã thiết lập không đúng" />, 403);
  try {
    await createFirstOwner(c.env.DB, { email: String(f.email ?? ''), name: String(f.name ?? ''), password: String(f.password ?? '') });
  } catch (e) {
    if (e instanceof ApiError) return c.html(<SetupPage error={e.message} />, e.status === 409 ? 409 : 422);
    throw e;
  }
  deleteCookie(c, 'qp_admin', { path: '/quan-tri' });
  return c.redirect('/quan-tri/dang-nhap', 303);
});
