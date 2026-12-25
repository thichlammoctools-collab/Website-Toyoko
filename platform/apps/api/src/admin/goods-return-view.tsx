import type { ReturnLine } from '../data/goods-return';
import { Ic } from './icons';

/** Thẻ trên chi tiết đơn đã giao: khách trả hàng thì nhập lại kho, toàn bộ hoặc từng phần. */
export const GoodsReturnCard = ({ code, csrf, lines }: { code: string; csrf: string; lines: ReturnLine[] }) => (
  <section class="ad-card" id="nhap-lai">
    <div class="card-h"><i><Ic name="box" size={16} /></i><h2>Khách trả hàng</h2></div>
    <details class="more"><summary>Nhập lại hàng vào kho</summary>
      <form method="post" action={`/quan-tri/don-hang/${code}/nhap-lai-kho`} class="stack">
        <input type="hidden" name="_csrf" value={csrf} />
        {lines.map((l) => <label>{l.name} ({l.sku}), tối đa {l.left}<input name={`qty_${l.variant_id}`} type="number" inputmode="numeric" min="0" max={l.left} step="1" value={l.left} /></label>)}
        <p class="hint">Chỉ nhập số hàng còn bán được. Trạng thái đơn và tiền không đổi; tiền trả khách ghi ở mục Hoàn tiền.</p>
        <div class="right"><button class="btn primary">Nhập lại kho</button></div>
      </form>
    </details>
  </section>
);
