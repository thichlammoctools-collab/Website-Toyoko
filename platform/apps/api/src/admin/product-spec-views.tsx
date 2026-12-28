import { MAX_SPECS, type ProductSpec } from '../data/product-specs';
import { extraTextSpecs, realSpecs } from '../web/product-text';

const Row = ({ s }: { s?: ProductSpec }) => (
  <li data-spec>
    <input name="spec_name[]" value={s?.name ?? ''} maxlength={100} autocomplete="off" placeholder="Tên, ví dụ: Công suất" aria-label="Tên thông số" />
    <input name="spec_value[]" value={s?.value ?? ''} maxlength={500} autocomplete="off" placeholder="Giá trị, ví dụ: 1100W" aria-label="Giá trị" />
    <div class="spec-acts">
      <button type="button" class="btn sm" data-spec-up aria-label="Đưa dòng này lên trên" title="Đưa lên trên">↑</button>
      <button type="button" class="btn sm danger" data-spec-del aria-label="Xoá dòng này" title="Xoá dòng">Xoá</button>
    </div>
  </li>
);

/** Bảng thông số trong form sửa sản phẩm, lưu cùng nút Lưu thay đổi. Luôn có sẵn một dòng trống ở cuối để nhập tiếp. */
export function SpecsCard({ specs, description }: { specs: ProductSpec[]; description: string | null }) {
  const own = realSpecs(specs);
  const extra = extraTextSpecs(own, description);
  return (
    <section class="ad-card" id="thong-so">
      <h2>Bảng thông số kỹ thuật</h2>
      <input type="hidden" name="specs" value="1" />
      <ul class="specs" data-specs data-max={MAX_SPECS}>{own.map((s) => <Row s={s} />)}<Row /></ul>
      <template data-spec-row><Row /></template>
      <button type="button" class="btn" data-spec-add>+ Thêm dòng</button>
      <p class="hint">Mã sản phẩm và thương hiệu tự hiện trên trang sản phẩm, không cần nhập lại.</p>
      {extra.length > 0 && <p class="hint">Trang sản phẩm còn hiện {extra.length} dòng lấy từ ô Mô tả: {extra.map((x) => x.name).join(', ')}. Muốn sửa hoặc xoá các dòng này thì sửa trong ô Mô tả bên dưới; nhập dòng cùng tên ở đây thì web dùng dòng ở đây.</p>}
    </section>
  );
}
