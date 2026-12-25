/** Tồn kho và truy vết kho. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { listStock, openStock, receiveStock, setStock, STOCK_FILTERS, type StockFilter, stockItem, untrackedStock } from '../data/admin-stock';
import { flashOf, pageNo, qOf } from './request';
import type { Flash } from './views';
import { OpeningStockPage, StockPage, stockQuery } from './stock-views';
import { TRACE_KINDS, traceBalance, traceDays, type TraceKind, traceStock } from '../data/stock-trace';
import { can, requireStaff } from './auth';
import { StockItemPage, StockTracePage } from './stock-trace-views';
import { ApiError } from '../lib/errors';

export const stock = new Hono<AppEnv>();

const stockView = (c: Context<AppEnv>) => {
  const loc = c.req.query('loc') as StockFilter;
  return { q: qOf(c), page: pageNo(c), loc: STOCK_FILTERS.includes(loc) ? loc : undefined };
};
const stockPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) => {
  const v = stockView(c);
  let r = await listStock(c.env.DB, v);
  // Vừa nhập xong mã cuối của trang cuối thì danh sách lọc ngắn lại: lùi về trang còn dữ liệu.
  if (v.page > r.pages) { v.page = r.pages; r = await listStock(c.env.DB, v); }
  return c.html(<StockPage staff={c.get('staff')} {...r} view={v} flash={flash} />, status);
};
const traceView = (c: Context<AppEnv>) => {
  const kind = c.req.query('loai') as TraceKind;
  return { q: qOf(c), page: pageNo(c), kind: TRACE_KINDS.includes(kind) ? kind : undefined, ...traceDays(c.req.query('tu'), c.req.query('den')), orders: can(c.get('staff'), 'orders.read') };
};
const stockItemPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) => {
  const id = c.req.param('id')!;
  const v = traceView(c);
  const stock = await stockItem(c.env.DB, id);
  const [trace, balance] = await Promise.all([traceStock(c.env.DB, { ...v, variantId: id }), traceBalance(c.env.DB, id, v)]);
  return c.html(<StockItemPage staff={c.get('staff')} stock={stock} trace={trace} balance={balance} view={v} flash={flash} />, status);
};
stock.get('/ton-kho', requireStaff('inventory.read'), (c) => stockPage(c, flashOf(c)));
stock.get('/ton-kho/truy-vet', requireStaff('inventory.read'), async (c) => {
  const v = traceView(c);
  return c.html(<StockTracePage staff={c.get('staff')} trace={await traceStock(c.env.DB, v)} view={v} />);
});
const openingPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 422 = 200, values?: Record<string, unknown>) =>
  c.html(<OpeningStockPage staff={c.get('staff')} rows={await untrackedStock(c.env.DB)} values={values} flash={flash} />, status);
stock.get('/ton-kho/nhap-ton-dau', requireStaff('inventory.write'), (c) => openingPage(c));
stock.post('/ton-kho/nhap-ton-dau', requireStaff('inventory.write'), async (c) => {
  const f = await c.req.parseBody();
  try {
    const r = await openStock(c.env.DB, c.get('staff').id, f);
    const msg = `Đã nhập tồn đầu cho ${r.saved} mã${r.skipped ? `, bỏ qua ${r.skipped} mã đã có người nhập trước` : ''}`;
    return c.redirect(`/quan-tri/ton-kho?ok=${encodeURIComponent(msg)}`, 303);
  } catch (e) { if (e instanceof ApiError) return openingPage(c, { err: e.message }, 422, f); throw e; }
});
stock.get('/ton-kho/:id', requireStaff('inventory.read'), (c) => stockItemPage(c, flashOf(c)));
/** Gửi từ trang chi tiết (?ve=chi-tiet) thì quay lại đó; gửi từ danh sách thì giữ nguyên bộ lọc và vị trí dòng. */
const stockAct = (path: string, ok: (qty: number) => string, fn: (c: Context<AppEnv>, qty: number) => Promise<void>) =>
  stock.post(path, requireStaff('inventory.write'), async (c) => {
    const id = c.req.param('id')!;
    const detail = c.req.query('ve') === 'chi-tiet';
    const raw = String((await c.req.parseBody()).qty ?? '').trim();
    const qty = raw === '' ? NaN : Number(raw);
    try {
      await fn(c, qty);
      const stock = await stockItem(c.env.DB, id);
      const msg = `${stock.sku}: ${ok(qty)}, tồn hiện tại ${stock.on_hand}`;
      return c.redirect(detail ? `/quan-tri/ton-kho/${id}?ok=${encodeURIComponent(msg)}` : `/quan-tri/ton-kho${stockQuery({ ...stockView(c), ok: msg })}#v-${id}`, 303);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status === 404) throw e;
      return (detail ? stockItemPage : stockPage)(c, { err: e.message }, e.status === 409 ? 409 : 422);
    }
  });
stockAct('/ton-kho/:id/nhap', (n) => `đã nhập thêm ${n}`, (c, qty) => receiveStock(c.env.DB, c.get('staff').id, c.req.param('id')!, qty));
stockAct('/ton-kho/:id/kiem-ke', () => 'đã lưu số kiểm kê', (c, qty) => setStock(c.env.DB, c.get('staff').id, c.req.param('id')!, qty));
