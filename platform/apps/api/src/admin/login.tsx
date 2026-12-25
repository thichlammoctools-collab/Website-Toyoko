/** Đăng nhập, đăng xuất và tạo tài khoản chủ cửa hàng đầu tiên. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { createFirstOwner, loadStaff, login, logout, NeedCode, openSession, requireStaff, sameOrigin, setSessionCookie } from './auth';
import { checkSecondFactor, makeTicket, readTicket } from '../data/two-factor';
import { CodePage, LoginPage, SetupPage } from './login-views';
import { ApiError } from '../lib/errors';
import { clientIp } from '../lib/ratelimit';
import { safeReturnPath } from '../data/order-link';
import { safeEqual } from '../lib/payos';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';

export const loginRoutes = new Hono<AppEnv>();
const TICKET = 'qp_admin_2'; const CODE_PATH = '/quan-tri/dang-nhap/ma';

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
    if (e instanceof NeedCode) {
      setCookie(c, TICKET, await makeTicket(c.env.DB, e.staffId), { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Strict', path: CODE_PATH, maxAge: 300 });
      const back = safeReturnPath(c.req.query('ve'));
      return c.redirect(CODE_PATH + (back ? `?ve=${encodeURIComponent(back)}` : ''), 303);
    }
    if (e instanceof ApiError && e.status === 429) return c.html(<LoginPage error="Thử quá nhiều lần, vui lòng đợi 15 phút rồi thử lại" />, 429);
    throw e;
  }
});
// Bước hai: mã 6 số hoặc mã dự phòng. Vé trong cookie cho biết vừa nhập đúng mật khẩu của ai.
loginRoutes.get('/dang-nhap/ma', async (c) => ((await readTicket(c.env.DB, getCookie(c, TICKET))) ? c.html(<CodePage />) : c.redirect('/quan-tri/dang-nhap', 302)));
loginRoutes.post('/dang-nhap/ma', async (c) => {
  if (!sameOrigin(c)) throw new ApiError(403, 'bad_origin', 'Yêu cầu không hợp lệ');
  const id = await readTicket(c.env.DB, getCookie(c, TICKET));
  if (!id) return c.html(<LoginPage error="Đã quá 5 phút, vui lòng đăng nhập lại" action="/quan-tri/dang-nhap" />, 401);
  try {
    if (!(await checkSecondFactor(c.env.DB, c.env.SETTINGS_KEY, id, String((await c.req.parseBody()).code ?? '')))) return c.html(<CodePage error="Mã không đúng hoặc đã dùng rồi. Đợi mã mới trên điện thoại rồi nhập lại." />, 401);
    setSessionCookie(c, await openSession(c.env.DB, id, clientIp(c.req.raw), c.req.header('user-agent') ?? ''));
    deleteCookie(c, TICKET, { path: CODE_PATH });
    return c.redirect(safeReturnPath(c.req.query('ve')) ?? '/quan-tri/tong-quan', 303);
  } catch (e) {
    if (e instanceof ApiError && e.status === 429) return c.html(<CodePage error="Thử quá nhiều lần, vui lòng đợi 15 phút rồi thử lại" />, 429);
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
