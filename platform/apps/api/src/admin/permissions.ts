/** Danh mục quyền. Vai trò chủ cửa hàng có dấu '*' (mọi quyền) và không sửa được. */
export const PERMISSION_GROUPS: { title: string; items: { key: string; label: string }[] }[] = [
  { title: 'Đơn hàng', items: [
    { key: 'orders.read', label: 'Xem đơn hàng' },
    { key: 'orders.write', label: 'Xác nhận, đóng gói, huỷ đơn, ghi chú, tạo yêu cầu hoàn tiền' },
    { key: 'refunds.write', label: 'Duyệt hoàn tiền' },
    { key: 'payments.write', label: 'Ghi nhận thanh toán của đơn không công nợ' },
    { key: 'payments.read', label: 'Xem thanh toán' },
  ] },
  { title: 'Khách hàng, sản phẩm', items: [
    { key: 'customers.read', label: 'Xem khách hàng' },
    { key: 'debts.read', label: 'Xem công nợ' },
    { key: 'debts.write', label: 'Ghi nhận thanh toán công nợ' },
    { key: 'customers.write', label: 'Đặt khách là đại lý, sửa thông tin công ty' },
    { key: 'sales.assign', label: 'Phân công sale cho đại lý và kênh bán lẻ' },
    { key: 'dealers.approve', label: 'Duyệt, từ chối đăng ký đại lý' },
    { key: 'groups.write', label: 'Tạo, sửa nhóm khách và mức giá' },
    { key: 'products.read', label: 'Xem sản phẩm' },
    { key: 'products.write', label: 'Sửa sản phẩm, giá' },
    { key: 'posts.write', label: 'Viết, sửa, đăng và hẹn giờ bài viết trên web' },
    { key: 'coupons.write', label: 'Tạo mã giảm giá và chương trình khuyến mãi' },
  ] },
  { title: 'Kho, vận chuyển', items: [
    { key: 'inventory.read', label: 'Xem tồn kho' },
    { key: 'inventory.write', label: 'Nhập, xuất, kiểm kho' },
    { key: 'shipments.write', label: 'Tạo và quản lý vận đơn' },
    { key: 'deliveries.own', label: 'Giao hàng: chỉ xem và cập nhật đơn được giao cho mình' },
  ] },
  { title: 'Bảo hành', items: [
    { key: 'warranty.read', label: 'Xem bảo hành' },
    { key: 'warranty.write', label: 'Kích hoạt, xử lý bảo hành' },
  ] },
  { title: 'Báo cáo, kế toán', items: [
    { key: 'reports.read', label: 'Xem báo cáo' },
    { key: 'reports.export', label: 'Xuất báo cáo ra Excel, bản in' },
    { key: 'exports.write', label: 'Xuất file cho MISA, danh sách đơn và khách' },
    { key: 'payroll.write', label: 'Xem và thiết lập lương thưởng của mọi nhân viên' },
    { key: 'audit.read', label: 'Xem nhật ký thao tác' },
  ] },
];
/** Ai xử lý hoặc theo dõi tiền thì xem được trang hoàn tiền; chỉ xem đơn (như kho) thì không. */
export const REFUND_VIEW = ['refunds.write', 'payments.read', 'payments.write', 'orders.write'];
/** Người xử lý đơn hoặc kế toán ghi nhận được tiền của đơn thường; đơn công nợ theo debts.write. */
export const PAY_RECORD = ['orders.write', 'payments.write'];
/** Người xử lý được đăng ký đại lý: gọi khách, duyệt hoặc từ chối. */
export const APPLICATION_HANDLE = ['dealers.approve', 'customers.write'];
/** Người đi giao: có trang Đơn tôi giao. Chủ cửa hàng có mọi quyền nhưng đã làm việc này ở trang đơn nên không thêm mục cho rối. */
export const isCourier = (s: { permissions: string[] }) => s.permissions.includes('deliveries.own');
/** Người xử lý đơn hoặc kế toán công nợ nhập được số hóa đơn. */
export const INVOICE_EDIT = ['orders.write', 'debts.write'];
/** Quyền thao tác luôn cần quyền xem trang chứa thao tác đó. */
export const NEEDS: Record<string, string> = {
  'orders.write': 'orders.read', 'refunds.write': 'orders.read', 'payments.read': 'orders.read', 'payments.write': 'orders.read', 'shipments.write': 'orders.read',
  'customers.write': 'customers.read', 'debts.write': 'debts.read', 'products.write': 'products.read', 'inventory.write': 'inventory.read', 'warranty.write': 'warranty.read',
  'dealers.approve': 'customers.read', 'sales.assign': 'customers.read', 'groups.write': 'customers.read', 'reports.export': 'reports.read',
};
export const withRequiredReads = (perms: string[]) => [...new Set(perms.flatMap((p) => (NEEDS[p] ? [p, NEEDS[p]] : [p])))];
export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key));
