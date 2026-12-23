import type { Staff } from './auth';
import { addressOf, type Detail, ORDER_LIST, Row } from './order-views';
import { AdminLayout, type Flash, FlashMsg, fmtTime } from './views';
import { Ic } from './icons';

/** Trang của kho: đối chiếu hàng và nhãn rồi xác nhận kiện đã đóng; xong thì hiện kết quả của cùng đơn đó. */
export function PackPage({ staff, d, flash }: { staff: Staff; d: Detail; flash?: Flash }) {
  const o = d.order; const a = d.address;
  const packed = !!o.packed_at;
  const pickup = a.ward === '';
  const base = `/quan-tri/don-hang/${o.code}`;
  const total = d.items.reduce((n, i) => n + i.quantity, 0);
  const receiver = a.recipientName || o.customer_name; const phone = a.phone || o.customer_phone;
  const checks: [string, string][] = [
    ['Đúng sản phẩm và số lượng', d.items.length === 1 ? `Mã ${d.items[0]!.sku} và số lượng khớp với đơn.` : `${d.items.length} mã sản phẩm và số lượng khớp với đơn.`],
    pickup ? ['Đúng thông tin người nhận', 'Tên và số điện thoại khách nhận tại cửa hàng đã đối chiếu.'] : ['Đúng thông tin trên nhãn giao', 'Người nhận, số điện thoại và địa chỉ đã đối chiếu.'],
    pickup ? ['Kiện đã đóng và ghi mã đơn', 'Kiện đã niêm phong, mã đơn nhìn rõ.'] : ['Kiện đã đóng và dán nhãn', 'Kiện đã niêm phong, nhãn nhìn rõ và chắc chắn.'],
  ];
  return (
    <AdminLayout title={packed ? 'Đã đóng gói' : 'Đóng gói'} staff={staff} nav={ORDER_LIST[o.customer_type === 'dealer' ? 'dealer' : 'retail'].nav} parent={{ path: base, title: o.code }}>
      <FlashMsg f={flash} />
      <div class="ad-head">
        <h1>{packed ? 'Đơn đã đóng gói' : 'Xử lý đơn cần đóng gói'}</h1>
        <div class="actions"><a class="btn" href={base}>← Về đơn {o.code}</a>{!pickup && <a class="btn" href={`${base}/in?mau=giao`} target="_blank">In đơn vận chuyển</a>}</div>
        <p class="sub">{packed ? `Đóng gói lúc ${fmtTime(o.packed_at)}${o.packed_by_name ? `, ${o.packed_by_name}` : ''}.` : 'Đối chiếu hàng và nhãn giao trước khi xác nhận kiện đã được đóng gói.'}</p>
      </div>
      <div class={`banner${packed ? ' good' : ''}`}>
        <i><Ic name={packed ? 'check' : 'box'} size={18} /></i>
        <p><strong>{o.customer_type === 'dealer' ? 'Đơn đại lý' : 'Đơn lẻ'} {o.code}</strong><span>{total} sản phẩm · {receiver}</span></p>
        <span class="banner-tag">{packed ? 'Đã đóng gói' : 'Cần đóng gói'}</span>
      </div>
      <form method="post" action={`${base}/da-dong-goi`} class="cols pack" data-pack>
        <input type="hidden" name="_csrf" value={staff.csrf} />
        <div class="stackv">
          <section class="ad-card">
            <h2>{packed ? 'Hàng đã đóng gói' : 'Hàng cần đóng gói'}</h2>
            <p class="sub">{packed ? 'Mã sản phẩm và số lượng đã được đối chiếu.' : 'So khớp mã sản phẩm và số lượng trước khi cho vào kiện.'}</p>
            <div class="table-wrap cards"><table>
              <thead><tr><th>Sản phẩm</th><th>Mã sản phẩm</th><th class="num">SL theo đơn</th><th class="num">SL đối chiếu</th></tr></thead>
              <tbody>{d.items.map((i) => (
                <tr><td><strong>{i.name}</strong>{i.note && <small>Ghi chú: {i.note}</small>}</td><td data-l="Mã sản phẩm">{i.sku}</td><td class="num" data-l="SL theo đơn"><strong>{i.quantity}</strong></td>
                  <td class="num" data-l="SL đối chiếu">{packed ? <strong class="good">{i.quantity}</strong> : <label class="tick"><input type="checkbox" data-line={i.quantity} aria-label={`Đã đếm đủ ${i.quantity} ${i.name}`} />Đủ {i.quantity}</label>}</td></tr>
              ))}</tbody>
            </table></div>
            <p class="pack-sum"><span>Tổng số lượng <b>{total}</b></span><span class="good"><b data-counted>{packed ? total : 0}</b> / {total} sản phẩm đã đối chiếu</span></p>
          </section>
          <section class="ad-card">
            <h2>{pickup ? 'Thông tin người nhận' : 'Thông tin nhãn giao'}</h2>
            <p class="sub">{pickup ? 'Khách nhận hàng tại cửa hàng.' : packed ? 'Thông tin đã đối chiếu với nhãn dán trên kiện.' : 'Đối chiếu người nhận và địa chỉ với nhãn dán trên kiện.'}</p>
            <dl class="lines">
              <Row label="Người nhận">{receiver}</Row>
              <Row label="Số điện thoại">{phone}</Row>
              <Row label="Địa chỉ nhận">{pickup ? 'Tại cửa hàng' : addressOf(a)}</Row>
              {o.customer_note && <Row label="Khách ghi chú">{o.customer_note}</Row>}
            </dl>
          </section>
        </div>
        <section class="ad-card side">
          <div class="list-h"><h2>{packed ? 'Kết quả kiểm tra' : 'Kiểm tra đóng gói'}</h2><span class={`st ${packed ? 'st-packed' : ''}`} data-checked>{packed ? '3/3 đã kiểm tra' : '0/3 đã kiểm tra'}</span></div>
          <div class="checks">{checks.map(([t, s], i) => (
            <label><input type="checkbox" name={`check${i + 1}`} value="1" required={!packed} checked={packed} disabled={packed} /><span><strong>{t}</strong><small>{s}</small></span></label>
          ))}</div>
          {packed
            ? <><p class="tip"><Ic name="info" /><span>Kiện chưa được bàn giao cho đơn vị vận chuyển.</span></p><a class="btn primary block" href={base}><Ic name="truck" size={15} />Giao cho bên vận chuyển</a><a class="btn block" href="/quan-tri/tong-quan">Về Tổng quan</a></>
            : <><p class="err" role="alert" data-pack-err></p><button class="btn primary block"><Ic name="check" size={15} />Xác nhận đã đóng gói</button><p class="muted">Xác nhận đóng gói không đồng nghĩa với đã bàn giao vận chuyển.</p></>}
        </section>
      </form>
    </AdminLayout>
  );
}
