/**
 * Số để liên hệ một tài khoản (bảng customer_accounts bí danh `a`): số người liên hệ, rồi số trong hồ sơ,
 * rồi số trên đơn gần nhất.
 */
export const ACCOUNT_PHONE = `COALESCE(NULLIF(a.contact_phone, ''), NULLIF(a.phone, ''), (SELECT o.customer_phone FROM orders o WHERE lower(o.customer_email) = a.email ORDER BY o.created_at DESC LIMIT 1))`;
