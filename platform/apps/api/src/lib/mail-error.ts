/** Lỗi do chính địa chỉ nhận: thử lại ngay cũng vô ích, và gửi tiếp còn làm giảm uy tín của tên miền gửi. */
export const isBlockedRecipient = (err: string | null) => !!err && /E_RECIPIENT_SUPPRESSED|suppressed/i.test(err);
export const isPermanent = (err: string) => isBlockedRecipient(err) || /^E_(RECIPIENT_NOT_ALLOWED|VALIDATION_ERROR)\b/.test(err);

const TEXT: [RegExp, string][] = [
  [/E_RECIPIENT_SUPPRESSED|suppressed/i, 'Địa chỉ này đang bị chặn gửi vì thư trước đó bị trả lại hoặc bị báo là thư rác. Cần gỡ chặn trong Cloudflare hoặc đổi địa chỉ khác rồi mới gửi lại được.'],
  [/E_DAILY_LIMIT_EXCEEDED/, 'Đã hết lượt gửi email trong ngày. Gửi lại vào ngày mai.'],
  [/E_RATE_LIMIT_EXCEEDED|telegram_429/, 'Gửi quá nhanh nên bị tạm giới hạn. Gửi lại sau ít phút.'],
  [/E_ACCOUNT_SUSPENDED/, 'Cloudflare đang tạm dừng quyền gửi email của tài khoản. Cần xử lý trong Cloudflare.'],
  [/E_SENDER_|E_EMAIL_SENDING_NOT_READY|email_not_configured/, 'Tên miền hoặc địa chỉ gửi chưa sẵn sàng. Kiểm tra phần Email Sending trong Cloudflare.'],
  [/E_RECIPIENT_(NOT_ALLOWED|PLAN_RESTRICTED)/, 'Tài khoản Cloudflare hiện không được phép gửi tới địa chỉ này.'],
  [/E_VALIDATION_ERROR/, 'Địa chỉ email hoặc nội dung thư không hợp lệ.'],
  [/E_DELIVERY_FAILED/, 'Hộp thư nhận từ chối thư.'],
  [/^telegram_/, 'Telegram từ chối tin nhắn. Kiểm tra cấu hình bot.'],
];
/** Lời giải thích cho chủ cửa hàng. Lỗi lạ vẫn có câu chung, lời gốc của bên gửi luôn hiện kèm. */
export const mailErrorText = (err: string) => TEXT.find(([re]) => re.test(err))?.[1] ?? 'Bên gửi thư báo lỗi. Có thể gửi lại sau ít phút.';

/** Giữ cả mã lỗi (vd. E_RECIPIENT_SUPPRESSED) để biết nguyên nhân về sau. */
export function errorDetail(e: unknown): string {
  const message = String(e instanceof Error ? e.message : e);
  const code = (e as { code?: unknown } | null)?.code;
  return (typeof code === 'string' && !message.includes(code) ? `${code}: ${message}` : message).slice(0, 300);
}
