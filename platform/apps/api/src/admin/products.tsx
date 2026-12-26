/** Danh mục và sản phẩm. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import type { Flash } from './views';
import { CategoriesPage, type CategoryForm } from './category-views';
import { createCategory, deleteCategory, listCategoriesAdmin, updateCategory } from '../data/admin-categories';
import { flashOf, pageNo, qOf, siteOriginOf, str } from './request';
import { can, requireStaff } from './auth';
import { ApiError } from '../lib/errors';
import { addVariant, createProduct, deleteProduct, deleteVariant, getProductForEdit, listProducts, PRODUCT_SORTS, PRODUCT_TABS, type ProductSort, updateProduct } from '../data/admin-catalog';
import { ProductsPage } from './product-list-view';
import { ProductEditPage, ProductNewPage } from './product-form-views';
import { addProductImage, deleteProductImage, makeFirstImage, updateProductImageAlt } from '../data/product-images';
import { addProductVideos, deleteProductVideo, makeFirstVideo, updateProductVideo } from '../data/product-videos';

export const products = new Hono<AppEnv>();

const categoriesPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, open?: CategoryForm) =>
  c.html(<CategoriesPage staff={c.get('staff')} rows={await listCategoriesAdmin(c.env.DB)} siteOrigin={siteOriginOf(c)} flash={flash} open={open} q={qOf(c)} state={c.req.query('loc')} />, status);
const categoryMedia = (c: Context<AppEnv>) => ({ bucket: c.env.MEDIA, images: c.env.IMAGES });
products.get('/danh-muc', requireStaff('products.read'), (c) => categoriesPage(c, flashOf(c)));
const catAct = (path: string, ok: string, fn: (c: Context<AppEnv>, f: Record<string, unknown>) => Promise<unknown>) =>
  products.post(path, requireStaff('products.write'), async (c) => {
    const f = await c.req.parseBody();
    try { await fn(c, f); return c.redirect(`/quan-tri/danh-muc?ok=${encodeURIComponent(ok)}`, 303); }
    catch (e) {
      // Mở lại đúng pop up vừa gửi và giữ những gì đã gõ.
      if (e instanceof ApiError) return categoriesPage(c, { err: e.message }, e.status === 409 ? 409 : 422, path.endsWith('/xoa') ? undefined : { id: c.req.param('id') ?? 'new', values: f });
      throw e;
    }
  });
catAct('/danh-muc', 'Đã tạo danh mục', (c, f) => createCategory(c.env.DB, c.get('staff').id, f, categoryMedia(c)));
catAct('/danh-muc/:id', 'Đã lưu danh mục', (c, f) => updateCategory(c.env.DB, c.get('staff').id, c.req.param('id')!, f, categoryMedia(c)));
catAct('/danh-muc/:id/xoa', 'Đã xoá danh mục', (c) => deleteCategory(c.env.DB, c.get('staff').id, c.req.param('id')!, categoryMedia(c)));

products.get('/san-pham', requireStaff('products.read'), async (c) => {
  const loc = c.req.query('loc'); const sap = c.req.query('sap') ?? '';
  const filter = {
    q: qOf(c),
    // Lọc "hết hàng" là số tồn kho nên chỉ dành cho người được xem kho.
    tab: PRODUCT_TABS.find((k) => k === loc && (k !== 'het-hang' || can(c.get('staff'), 'inventory.read'))),
    category: c.req.query('dm') || undefined,
    sort: Object.keys(PRODUCT_SORTS).includes(sap) ? (sap as ProductSort) : undefined,
  };
  const [list, categories] = await Promise.all([listProducts(c.env.DB, { ...filter, page: pageNo(c) }), listCategoriesAdmin(c.env.DB)]);
  return c.html(<ProductsPage staff={c.get('staff')} {...list} filter={filter} categories={categories} flash={flashOf(c)} />);
});
const productNewPage = async (c: Context<AppEnv>, values?: Record<string, unknown>, flash?: Flash, status: 200 | 409 | 422 = 200) =>
  c.html(<ProductNewPage staff={c.get('staff')} categories={await listCategoriesAdmin(c.env.DB)} values={values} flash={flash} />, status);
products.get('/san-pham/moi', requireStaff('products.write'), (c) => productNewPage(c));
products.post('/san-pham/moi', requireStaff('products.write'), async (c) => {
  const f = await c.req.parseBody();
  try {
    const { id } = await createProduct(c.env.DB, c.get('staff').id, f);
    return c.redirect(`/quan-tri/san-pham/${id}?ok=${encodeURIComponent('Đã tạo sản phẩm')}`, 303);
  } catch (e) {
    if (e instanceof ApiError) return productNewPage(c, f, { err: e.message }, e.status === 409 ? 409 : 422);
    throw e;
  }
});
const productPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) => {
  const [p, categories] = await Promise.all([getProductForEdit(c.env.DB, c.req.param('id')!), listCategoriesAdmin(c.env.DB)]);
  return c.html(<ProductEditPage staff={c.get('staff')} p={p} categories={categories} flash={flash} siteOrigin={siteOriginOf(c)} />, status);
};
products.get('/san-pham/:id', requireStaff('products.read'), (c) => productPage(c, flashOf(c)));
products.post('/san-pham/:id', requireStaff('products.write'), async (c) => {
  try { await updateProduct(c.env.DB, c.get('staff').id, c.req.param('id')!, await c.req.parseBody()); return c.redirect(`/quan-tri/san-pham/${c.req.param('id')}?ok=${encodeURIComponent('Đã lưu sản phẩm')}`, 303); }
  catch (e) { if (e instanceof ApiError) return productPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});
products.post('/san-pham/:id/xoa', requireStaff('products.write'), async (c) => {
  try { await deleteProduct(c.env.DB, c.env.MEDIA, c.get('staff').id, c.req.param('id')!); return c.redirect(`/quan-tri/san-pham?ok=${encodeURIComponent('Đã xoá sản phẩm')}`, 303); }
  catch (e) { if (e instanceof ApiError) return productPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});

const partRoute = (path: string, ok: string, fn: (c: Context<AppEnv>, f: Record<string, unknown>) => Promise<void>) =>
  products.post(path, requireStaff('products.write'), async (c) => {
    const f = await c.req.parseBody();
    try { await fn(c, f); return c.redirect(`/quan-tri/san-pham/${c.req.param('id')}?ok=${encodeURIComponent(ok)}`, 303); }
    catch (e) { if (e instanceof ApiError) return productPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
  });
partRoute('/san-pham/:id/phien-ban', 'Đã thêm phiên bản', (c, f) => addVariant(c.env.DB, c.get('staff').id, c.req.param('id')!, f));
partRoute('/san-pham/:id/phien-ban/:vid/xoa', 'Đã xoá phiên bản', (c) => deleteVariant(c.env.DB, c.get('staff').id, c.req.param('id')!, c.req.param('vid')!));
partRoute('/san-pham/:id/anh', 'Đã thêm ảnh', (c, f) => addProductImage(c.env.DB, c.env.MEDIA, c.get('staff').id, c.req.param('id')!, f.image, str(f.alt), Date.now(), c.env.IMAGES));
partRoute('/san-pham/:id/anh/:img/alt', 'Đã lưu mô tả ảnh', (c, f) => updateProductImageAlt(c.env.DB, c.get('staff').id, c.req.param('id')!, c.req.param('img')!, str(f.alt)));
partRoute('/san-pham/:id/anh/:img/xoa', 'Đã xoá ảnh', (c) => deleteProductImage(c.env.DB, c.env.MEDIA, c.get('staff').id, c.req.param('id')!, c.req.param('img')!));
partRoute('/san-pham/:id/anh/:img/dau', 'Đã đặt làm ảnh đại diện', (c) => makeFirstImage(c.env.DB, c.get('staff').id, c.req.param('id')!, c.req.param('img')!));
partRoute('/san-pham/:id/video', 'Đã thêm video', (c, f) => addProductVideos(c.env.DB, c.get('staff').id, c.req.param('id')!, f));
partRoute('/san-pham/:id/video/:vid', 'Đã lưu video', (c, f) => updateProductVideo(c.env.DB, c.get('staff').id, c.req.param('id')!, c.req.param('vid')!, f));
partRoute('/san-pham/:id/video/:vid/dau', 'Đã đưa video lên đầu', (c) => makeFirstVideo(c.env.DB, c.get('staff').id, c.req.param('id')!, c.req.param('vid')!));
partRoute('/san-pham/:id/video/:vid/xoa', 'Đã xoá video', (c) => deleteProductVideo(c.env.DB, c.get('staff').id, c.req.param('id')!, c.req.param('vid')!));
