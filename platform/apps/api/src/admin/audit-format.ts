// Đổi một dòng nhật ký thành lời đọc được: tên thao tác, tên đối tượng, và các mục đã đổi (trước, sau).
import type { AuditRow } from '../data/audit-log';
import { reportTypeOf } from '../data/report-export';
import { STOCK_STATUS } from '../data/stock-status';
import { PERMISSION_GROUPS } from './permissions';

const ACTIONS: Record<string, string> = {
  'account.create': 'Tạo tài khoản khách', 'account.group': 'Đổi nhóm của khách', 'account.type': 'Sửa hồ sơ khách', 'account.sale': 'Phân công sale', 'account.delete': 'Xoá tài khoản khách',
  'category.create': 'Tạo danh mục', 'category.update': 'Sửa danh mục', 'category.delete': 'Xoá danh mục',
  'coupon.create': 'Tạo mã giảm giá', 'coupon.update': 'Sửa mã giảm giá', 'coupon.delete': 'Xoá mã giảm giá', 'coupon.enable': 'Bật mã giảm giá', 'coupon.disable': 'Tắt mã giảm giá',
  'promotion.create': 'Tạo khuyến mãi', 'promotion.update': 'Sửa khuyến mãi', 'promotion.delete': 'Xoá khuyến mãi', 'promotion.enable': 'Bật khuyến mãi', 'promotion.disable': 'Tắt khuyến mãi',
  'debt.payment': 'Ghi nhận thu công nợ', 'debt.payment_void': 'Huỷ ghi nhận thu công nợ',
  'dealer_application.contacted': 'Đã liên hệ đăng ký đại lý', 'dealer_application.approved': 'Duyệt đăng ký đại lý', 'dealer_application.rejected': 'Từ chối đăng ký đại lý',
  'export.misa': 'Xuất file MISA', 'export.report': 'Xuất báo cáo', 'export.list': 'Xuất danh sách', 'export.bonus': 'Xuất lương thưởng',
  'group.create': 'Tạo nhóm khách', 'group.update': 'Sửa nhóm khách', 'group.delete': 'Xoá nhóm khách',
  'order.invoice': 'Ghi số hoá đơn', 'order.payment': 'Ghi nhận thanh toán', 'order.payment_void': 'Huỷ ghi nhận thanh toán', 'order.restock': 'Nhập lại hàng khách trả', 'order.test_on': 'Đánh dấu đơn thử', 'order.test_off': 'Bỏ đánh dấu đơn thử',
  'post.create': 'Tạo bài viết', 'post.update': 'Sửa bài viết', 'post.delete': 'Xoá bài viết', 'post_category.create': 'Tạo danh mục bài', 'post_category.update': 'Sửa danh mục bài', 'post_category.delete': 'Xoá danh mục bài',
  'preorder.update': 'Xử lý yêu cầu đặt trước',
  'product.create': 'Tạo sản phẩm', 'product.update': 'Sửa sản phẩm', 'product.delete': 'Xoá sản phẩm',
  'product.image_add': 'Thêm ảnh sản phẩm', 'product.image_alt': 'Sửa mô tả ảnh', 'product.image_delete': 'Xoá ảnh sản phẩm', 'product.image_first': 'Đổi ảnh chính',
  'product.video_add': 'Thêm video sản phẩm', 'product.video_update': 'Sửa video sản phẩm', 'product.video_delete': 'Xoá video sản phẩm', 'product.video_first': 'Đưa video lên đầu',
  'product.variant_add': 'Thêm phiên bản', 'product.variant_delete': 'Xoá phiên bản',
  'refund.request': 'Tạo yêu cầu hoàn tiền', 'refund.cancel': 'Huỷ yêu cầu hoàn tiền', 'refund.done': 'Đã hoàn tiền', 'refund.reject': 'Từ chối hoàn tiền',
  'role.create': 'Tạo vai trò', 'role.update': 'Sửa vai trò', 'role.delete': 'Xoá vai trò',
  'settings.retail_sale': 'Đổi sale kênh bán lẻ', 'settings.notify': 'Đổi email nhận thông báo', 'notification.resend': 'Gửi lại thư thông báo', 'settings.shipping': 'Đổi cấu hình vận chuyển', 'settings.storefront': 'Đổi cấu hình bán hàng trên web', 'settings.payment': 'Đổi cấu hình thanh toán', 'settings.keys': 'Đổi khoá kết nối', 'settings.keys_delete': 'Xoá khoá kết nối',
  'shipment.courier': 'Đổi người giao',
  'staff.create': 'Tạo tài khoản nhân viên', 'staff.bonus_plan': 'Thiết lập lương thưởng', 'staff.role': 'Đổi vai trò', 'staff.level': 'Đổi cấp bậc', 'staff.password': 'Đặt lại mật khẩu', 'staff.password_own': 'Tự đổi mật khẩu', 'staff.2fa_on': 'Bật xác thực hai lớp', 'staff.2fa_off': 'Tắt xác thực hai lớp',
  'staff.enable': 'Mở khoá nhân viên', 'staff.disable': 'Khoá nhân viên', 'staff.email': 'Đổi email nhân viên', 'staff.avatar': 'Đổi ảnh đại diện', 'staff.avatar_delete': 'Xoá ảnh đại diện',
  'warranty.activate': 'Kích hoạt bảo hành', 'warranty.claim': 'Xử lý yêu cầu bảo hành', 'warranty.reject': 'Từ chối kích hoạt bảo hành',
};
/** Thao tác chưa đặt tên thì hiện mã gốc, không giấu. */
export const actionLabel = (a: string) => ACTIONS[a] ?? a;

const FIELDS: Record<string, string> = {
  excerpt: 'Tóm tắt', content: 'Nội dung', published_at: 'Giờ đăng', post_category_id: 'Danh mục bài', post_products: 'Sản phẩm liên quan',
  items: 'Hàng nhập lại', cart: 'Nút mua hàng', preorder: 'Nút đặt trước', taxCode: 'Mã số thuế', regDate: 'Ngày cấp', regPlace: 'Nơi cấp', representative: 'Người đại diện', verification: 'Mã xác minh Google', ga4: 'Mã Google Analytics',
  name: 'Tên', email: 'Email', code: 'Mã', sku: 'SKU', serial: 'Serial', phone: 'Số điện thoại', slug: 'Đường dẫn', brand: 'Thương hiệu',
  status: 'Trạng thái', is_active: 'Đang hoạt động', is_visible: 'Hiển thị', is_featured: 'Nổi bật', allow_backorder: 'Cho đặt trước', stock_status: 'Tình trạng hàng', specs: 'Bảng thông số',
  category_id: 'Danh mục', warranty_months: 'Bảo hành (tháng)', short_description: 'Mô tả sản phẩm', description_html: 'Mô tả chi tiết', description: 'Mô tả',
  meta_title: 'Tiêu đề tìm kiếm', meta_description: 'Mô tả tìm kiếm', sort_order: 'Thứ tự', barcode: 'Mã vạch', image_key: 'Ảnh',
  price_retail: 'Giá bán lẻ', price_dealer: 'Giá đại lý', price_compare: 'Giá gạch', alt: 'Mô tả ảnh',
  kind: 'Cách giảm', value: 'Mức giảm', max_discount: 'Giảm tối đa', min_subtotal: 'Đơn tối thiểu', usage_limit: 'Số lượt dùng', per_customer_limit: 'Lượt mỗi khách',
  customer_type: 'Đối tượng khách', allow_coupon: 'Dùng chung mã giảm giá', starts: 'Bắt đầu', ends: 'Kết thúc', start: 'Bắt đầu', end: 'Kết thúc', expires: 'Hết hạn', scope: 'Phạm vi', targets: 'Áp dụng cho',
  type: 'Loại khách', company_name: 'Công ty', tax_code: 'Mã số thuế', contact_name: 'Người liên hệ', contact_phone: 'SĐT liên hệ', address: 'Địa chỉ', group_id: 'Nhóm khách',
  discount_percent: 'Chiết khấu (%)', debt_days: 'Số ngày công nợ', debt_mode: 'Cách tính hạn trả', credit_limit: 'Hạn mức công nợ', free_ship_threshold: 'Miễn phí ship từ', rank_min_sales: 'Doanh số xét hạng', note: 'Ghi chú',
  roleId: 'Vai trò', level: 'Cấp bậc', managerId: 'Quản lý trực tiếp', permissions: 'Quyền', emails: 'Email nhận',
  courier: 'Người giao', sale: 'Sale phụ trách', amount: 'Số tiền', reason: 'Lý do', bank: 'Ngân hàng', account_no: 'Số tài khoản', account_name: 'Chủ tài khoản', resolution: 'Kết quả xử lý', invoice_no: 'Số hoá đơn', invoice_date: 'Ngày hoá đơn', from: 'Từ ngày', to: 'Đến ngày', rows: 'Số dòng', filter: 'Bộ lọc',
  hcmFee: 'Phí giao trong TP. Hồ Chí Minh', otherFee: 'Phí giao tỉnh thành khác', freeThreshold: 'Miễn phí giao từ', store: 'Tự giao', ghn: 'Giao Hàng Nhanh (GHN)', pickup: 'Khách nhận tại cửa hàng', pickupAddress: 'Địa chỉ nhận hàng', pickupHours: 'Giờ nhận hàng',
  cod: 'Thanh toán khi nhận hàng (COD)', bankTransfer: 'Chuyển khoản ngân hàng', payos: 'PayOS', holdWebMinutes: 'Giữ đơn khách đặt trên web (phút)', holdStaffHours: 'Giữ đơn nhân viên tạo (giờ)', provider: 'Kết nối', changed_keys: 'Khoá đã đổi',
  bonus_basis: 'Cách tính thưởng', plan_month: 'Áp dụng từ tháng', base_salary: 'Lương cứng', min_from: 'Mức tối thiểu từ', min_percent: 'Thưởng mức tối thiểu', hit_from: 'Mức đạt từ', hit_percent: 'Thưởng mức đạt', over_from: 'Mức vượt từ', over_percent: 'Thưởng mức vượt',
  source: 'Nguồn', dealer_id: 'Đại lý', accountId: 'Tài khoản', lines: 'Khoản thu', images: 'Ảnh', videos: 'Video', links: 'Link video', title: 'Tiêu đề', video_source: 'Nguồn video', avatar: 'Ảnh đại diện', key: 'Ảnh', method: 'Hình thức', reference: 'Mã giao dịch', format: 'Dạng xuất',
};
// Một số chỗ ghi "sau" bằng tên rút gọn khác với cột trong bảng: quy về cùng một tên để so được.
const ALIASES: Record<string, Record<string, string>> = {
  customer_group: { discount: 'discount_percent', days: 'debt_days', mode: 'debt_mode', limit: 'credit_limit', ship: 'free_ship_threshold', active: 'is_active' },
  coupon: { max: 'max_discount', min: 'min_subtotal', limit: 'usage_limit', per: 'per_customer_limit', type: 'customer_type', starts_at: 'start', ends_at: 'end' },
  promotion: { starts_at: 'start', ends_at: 'end', targetIds: 'targets' },
  customer_account: { group_starts_at: 'starts', group_ends_at: 'ends' },
};
const SKIP = new Set(['id', 'created_at', 'updated_at', 'used_count', 'imageId', 'payment']);
const MONEY = new Set(['price_retail', 'price_dealer', 'price_compare', 'amount', 'credit_limit', 'free_ship_threshold', 'rank_min_sales', 'max_discount', 'min_subtotal', 'hcmFee', 'otherFee', 'freeThreshold', 'base_salary', 'min_from', 'hit_from', 'over_from']);
const DATES = new Set(['starts', 'ends', 'start', 'end', 'expires', 'invoice_date']);
const FLAGS = new Set(['cart', 'preorder', 'is_active', 'is_visible', 'is_featured', 'allow_backorder', 'allow_coupon', 'store', 'ghn', 'pickup', 'cod', 'bankTransfer', 'payos']);
const WORDS: Record<string, Record<string, string>> = {
  stock_status: STOCK_STATUS,
  status: { draft: 'Bản nháp', published: 'Đăng', active: 'Đang bán', hidden: 'Ẩn', discontinued: 'Ngừng kinh doanh', new: 'Mới', contacted: 'Đã liên hệ', ordered: 'Đã đặt hàng', closed: 'Đã đóng', approved: 'Đã duyệt', rejected: 'Từ chối', received: 'Đã tiếp nhận', repairing: 'Đang sửa', done: 'Xong', pending: 'Chờ duyệt' },
  type: { retail: 'Khách lẻ', dealer: 'Đại lý' },
  customer_type: { retail: 'Khách lẻ', dealer: 'Đại lý' },
  kind: { percent: 'Theo phần trăm', amount: 'Số tiền', free_shipping: 'Miễn phí ship' },
  debt_mode: { per_order: 'Theo từng đơn', monthly: 'Theo tháng' },
  scope: { all: 'Tất cả sản phẩm', category: 'Theo danh mục', product: 'Theo sản phẩm' },
  source: { online: 'Trên web', dealer: 'Đại lý', store: 'Tại cửa hàng' },
  video_source: { customer: 'Khách hàng', partner: 'Đối tác', shop: 'Toyoko' },
  format: { excel: 'File Excel', print: 'Bản in' },
  method: { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản', card: 'Quẹt thẻ' },
};
const LEVELS: Record<number, string> = { 1: 'Giám đốc', 2: 'Quản lý', 3: 'Trưởng nhóm', 4: 'Nhân viên', 5: 'Thử việc' };
const PERM = new Map(PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => [i.key, i.label] as const)));

const vnd = (n: number) => `${n.toLocaleString('vi-VN')}đ`;
const empty = (v: unknown) => v == null || v === '' || (Array.isArray(v) && !v.length);

function show(key: string, v: unknown, names: Record<string, string>): string {
  if (empty(v)) return '—';
  if (FLAGS.has(key)) return v && v !== '0' ? 'Có' : 'Không';
  if (key === 'level') return LEVELS[Number(v)] ?? String(v);
  if (key === 'avatar' || key === 'key') return 'Có ảnh';
  if (key === 'images') return `${(v as unknown[]).length} ảnh`;
  if (key === 'description_html') return String(v).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || '—';
  if (key === 'published_at') return new Date(Number(v)).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });
  if (typeof v === 'number' && DATES.has(key)) return new Date(v).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  if (typeof v === 'number' && MONEY.has(key)) return vnd(v);
  if (key === 'permissions' && Array.isArray(v)) return v.map((p) => (p === '*' ? 'Mọi quyền' : PERM.get(String(p)) ?? String(p))).join(', ');
  if (key === 'lines' && Array.isArray(v)) return (v as { method: string; amount: number; reference?: string }[]).map((l) => `${WORDS.method![l.method] ?? l.method} ${vnd(l.amount)}${l.reference ? ` (${l.reference})` : ''}`).join(', ');
  if (key === 'specs' && Array.isArray(v)) return (v as { name: string; value: string }[]).map((s) => `${s.name}: ${s.value}`).join('; ');
  if (Array.isArray(v)) return v.map((x) => names[String(x)] ?? String(x)).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return WORDS[key]?.[String(v)] ?? names[String(v)] ?? String(v);
}

export interface Change { label: string; before: string; after: string }
type Obj = Record<string, unknown>;
type Variant = Obj & { id: string; sku: string };

const parse = (json: string | null, alias: Record<string, string>): Obj | null => {
  if (!json) return null;
  const o = JSON.parse(json) as Obj | null;
  return o && Object.fromEntries(Object.entries(o).map(([k, v]) => [alias[k] ?? k, v]));
};

function diff(before: Obj | null, after: Obj | null, names: Record<string, string>, suffix = ''): Change[] {
  const out: Change[] = [];
  // Có cả trước và sau thì chỉ so những gì phần "sau" ghi; phần còn lại của bản cũ coi như không đổi.
  for (const key of Object.keys(after ?? before ?? {})) {
    if (SKIP.has(key)) continue;
    if (key === 'variants') {
      const old = new Map(((before?.variants ?? []) as Variant[]).map((v) => [v.id, v]));
      for (const v of (after?.variants ?? []) as Variant[]) out.push(...diff(old.get(v.id) ?? null, v, names, ` (${v.sku})`).filter((c) => old.has(v.id)));
      continue;
    }
    const a = before?.[key]; const b = after?.[key];
    if (before && after ? JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || (empty(a) && empty(b)) : empty(after ? b : a)) continue;
    // Ảnh được thay: hai bên đều "Có ảnh" nhưng vẫn là một thay đổi.
    out.push({ label: (FIELDS[key] ?? key) + suffix, before: before ? show(key, a, names) : '—', after: after ? show(key, b, names) : '—' });
  }
  return out;
}

export function changesOf(r: AuditRow, names: Record<string, string>): Change[] {
  const alias = ALIASES[r.entity_type] ?? {};
  return diff(parse(r.before_json, alias), parse(r.after_json, alias), names);
}

export function objectName(r: AuditRow, names: Record<string, string>): string {
  if (r.entity_type === 'export') return (r.action === 'export.report' ? reportTypeOf(r.entity_id ?? '')?.label : ({ 'ban-hang': 'Bán hàng', 'khach-hang': 'Khách hàng', 'hang-hoa': 'Hàng hoá', 'don-le': 'Đơn lẻ', 'don-dai-ly': 'Đơn đại lý', 'don-hang': 'Đơn hàng', 'hoan-tien': 'Hoàn tiền', 'dat-truoc': 'Đặt trước', 'ma-giam-gia': 'Mã giảm giá', 'khuyen-mai': 'Chương trình khuyến mãi', 'dai-ly': 'Đại lý', 'bao-hanh': 'Phiếu bảo hành', 'nhat-ky': 'Nhật ký thao tác' } as Record<string, string>)[r.entity_id ?? '']) ?? r.entity_id ?? '';
  if (r.entity_type === 'settings') return '';
  if (r.entity_id && names[r.entity_id]) return names[r.entity_id]!;
  // Đối tượng đã xoá: lấy tên còn ghi trong nhật ký.
  for (const json of [r.after_json, r.before_json]) {
    const o = json ? (JSON.parse(json) as Obj | null) : null;
    const hit = o?.name ?? o?.title ?? o?.code ?? o?.email ?? o?.serial;
    if (typeof hit === 'string' && hit) return hit;
  }
  return r.entity_id ? r.entity_id.slice(0, 8) : '';
}
