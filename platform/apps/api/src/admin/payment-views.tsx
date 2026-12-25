import { formatVnd } from '@toyoko/shared';
import type { Child } from 'hono/jsx';
import type { PayMethod } from '../data/receipts';
import { vnDay } from '../lib/vn-time';

export const METHOD_LABEL: Record<string, string> = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản', card: 'Quẹt thẻ' };
const money = (n: number) => n.toLocaleString('vi-VN');
type Form = Record<string, unknown>;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Nơi nhận tiền: một đơn cụ thể (code) hoặc công nợ tổng (code rỗng). */
export interface PayTarget { code: string; label: string; due: number }

/**
 * Pop up ghi nhận thanh toán, dùng chung cho đơn hàng và công nợ. Mỗi hình thức là một dòng có số tiền, mã tham chiếu
 * và chứng từ riêng. Có `form` nghĩa là lần gửi trước bị lỗi: mở sẵn và điền lại dữ liệu đã nhập.
 */
export function PayDialog({ id, action, csrf, due, methods, targets, form, err, prefill, open, children }: { id: string; action: string; csrf: string; due: number; methods: PayMethod[]; targets?: PayTarget[]; form?: Form; err?: string; prefill?: number; open?: boolean; children?: Child }) {
  const amounts = form ? list(form.amount) : [prefill ? money(prefill) : ''];
  const picked = str(form?.order_code);
  const curDue = targets?.find((t) => t.code === picked)?.due ?? due;
  return (
    <dialog id={id} class="ad-dialog" aria-labelledby={`${id}-title`} open={!!form || !!open}>
      <script src="/assets/admin-payment.js?v=2" defer></script>
      <div class="ad-dialog-head"><h2 id={`${id}-title`}>Ghi nhận thanh toán</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
      {form && err && <p class="err" role="alert">{err}</p>}
      <form method="post" action={action} class="stack pay-form" enctype="multipart/form-data" data-webp="1600" data-pay data-due={curDue}>
        <input type="hidden" name="_csrf" value={csrf} />
        <input type="hidden" name="requestId" value={str(form?.requestId) || crypto.randomUUID()} />
        {children}
        {targets && <label>Trừ vào<select name="order_code" data-pay-target>{targets.map((t) => <option value={t.code} data-due={t.due} selected={t.code === picked}>{t.label}</option>)}</select></label>}
        <div data-pay-lines>
          {amounts.map((a, i) => (
            <div class="pay-line" data-pay-line>
              <label>Hình thức<select name="method">{methods.map((m) => <option value={m} selected={list(form?.method)[i] === m}>{METHOD_LABEL[m]}</option>)}</select></label>
              <label>Số tiền (đ)<input name="amount" inputmode="numeric" autocomplete="off" value={str(a)} required={i === 0} data-money /></label>
              <label>Mã tham chiếu (nếu có)<input name="reference" maxlength={100} autocomplete="off" value={str(list(form?.reference)[i])} placeholder="Mã giao dịch, số phiếu thu" /></label>
              <label>Chứng từ (nếu có)<input type="file" name="receipt" accept="image/png,image/jpeg,image/webp,application/pdf" /></label>
              <button type="button" class="btn sm pay-remove" data-pay-remove>Bỏ dòng này</button>
            </div>
          ))}
        </div>
        <button type="button" class="btn sm" data-pay-add>+ Thêm hình thức</button>
        <p class="muted">Chứng từ là ảnh hoặc PDF.{form ? ' Nếu đã chọn chứng từ, vui lòng chọn lại.' : ''}</p>
        <label>Ngày nhận tiền<input type="date" name="paid_on" value={str(form?.paid_on) || vnDay(Date.now())} max={vnDay(Date.now())} /></label>
        <label>Ghi chú<input name="note" maxlength={300} value={str(form?.note)} /></label>
        <div class="ad-dialog-foot"><span data-pay-sum aria-live="polite">Còn phải thu {formatVnd(curDue)}</span><button class="btn primary">Ghi nhận</button></div>
      </form>
    </dialog>
  );
}

interface PayRow { id: string; label: string; amount: number; when: string; staff?: string | null; reference?: string | null; note?: string | null; receipt: boolean; voided: boolean; target?: string | null; voidAction?: string; voidReason?: string | null }
/** Các khoản đã nhận: tiền và nút nằm bên phải, thông tin đối chiếu bên trái. `askReason`: huỷ ghi nhận phải nhập lý do. */
export const PayList = ({ rows, csrf, askReason }: { rows: PayRow[]; csrf: string; askReason?: boolean }) => (
  <ul class="pay-list">{rows.map((r) => (
    <li class={r.voided ? 'voided' : ''}>
      <div class="pay-info">
        <strong>{r.label}</strong>{r.target ? ` · ${r.target}` : ''}{r.voided && <span class="st">Đã huỷ ghi nhận</span>}
        <div class="muted">{r.when}{r.staff ? ` · ${r.staff}` : ''}</div>
        {r.reference && <div>Mã tham chiếu: {r.reference}</div>}
        {r.note && <div>{r.note}</div>}
        {r.voidReason && <div>Lý do huỷ: {r.voidReason}</div>}
      </div>
      <div class="pay-side">
        <strong>{formatVnd(r.amount)}</strong>
        {r.receipt && <a href={`/quan-tri/chung-tu/${r.id}`} target="_blank" rel="noopener">Xem chứng từ</a>}
        {r.voidAction && !r.voided && <form method="post" action={r.voidAction} data-confirm={`Huỷ ghi nhận ${formatVnd(r.amount)}? Dùng khi ghi nhầm, số tiền trở lại phần còn phải thu.`} data-confirm-ok="Huỷ ghi nhận" data-confirm-reason={askReason ? 'Lý do huỷ ghi nhận' : undefined}><input type="hidden" name="_csrf" value={csrf} /><button class="btn sm">Huỷ ghi nhận</button></form>}
      </div>
    </li>
  ))}</ul>
);
