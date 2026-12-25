import type { Staff } from './auth';
import { Ic } from './icons';

/** Nút và pop up đánh dấu đơn thử, chỉ chủ cửa hàng thấy. */
export const TestFlagButton = ({ on }: { on: boolean }) => <button type="button" class="btn" data-dialog="don-thu">{on ? 'Bỏ đánh dấu đơn thử' : 'Đánh dấu đơn thử'}</button>;

export const TestFlagDialog = ({ staff, code, on, action }: { staff: Staff; code: string; on: boolean; action: string }) => (
  <dialog id="don-thu" class="ad-dialog" aria-labelledby="don-thu-title">
    <div class="ad-dialog-head"><h2 id="don-thu-title">{on ? `Bỏ đánh dấu đơn thử ${code}?` : `Đánh dấu ${code} là đơn thử?`}</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
    <form method="post" action={action} class="cancel-form"><input type="hidden" name="_csrf" value={staff.csrf} />
      {on ? <p>Đơn được tính lại vào doanh thu, báo cáo, công nợ và lương thưởng như đơn bình thường.</p>
        : <p>Đơn thử không tính vào doanh thu, báo cáo, công nợ và lương thưởng. Đơn vẫn nằm trong danh sách, có nhãn “Đơn thử”, và bỏ đánh dấu được bất cứ lúc nào.</p>}
      <p class="muted">Tồn kho không thay đổi. Nếu đơn đã trừ kho mà hàng vẫn còn, hãy chỉnh lại ở mục Tồn kho.</p>
      <label>Lý do<input name="reason" required minlength={3} maxlength={300} placeholder={on ? 'Ví dụ: đánh dấu nhầm' : 'Ví dụ: đơn tạo để kiểm tra hệ thống'} /></label>
      <div class="dlg-acts"><button type="button" class="btn" data-dialog-close>Để sau</button><button class="btn primary">{on ? 'Bỏ đánh dấu' : 'Đánh dấu đơn thử'}</button></div>
    </form>
  </dialog>
);

export const TestNote = () => <p class="tip"><Ic name="info" /><span>Đây là đơn thử: không tính vào doanh thu, báo cáo, công nợ và lương thưởng.</span></p>;
