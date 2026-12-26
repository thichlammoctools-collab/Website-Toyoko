/** Các trang chính sách. Phí giao, hình thức thanh toán, liên hệ và thông tin công ty lấy từ cấu hình nên luôn khớp với lúc đặt hàng. */
import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import type { SiteConfig } from '../data/catalog';
import type { ShopSettings } from '../data/shop-config';
import type { CompanyInfo, GoogleTags } from '../data/storefront-config';
import { DEFAULT_PHONE, telHref, vnd, zaloHref } from './format';
import { SimplePage } from './pages';

export const RETURN_DAYS = 7;
const UPDATED = '25/12/2026';

export interface PolicyData { site: SiteConfig; settings: ShopSettings; company: CompanyInfo; google: GoogleTags }
interface Policy { slug: string; title: string; description: string; lead: string; Body: (d: PolicyData) => Child }

const vnDate = (iso: string) => iso.split('-').reverse().join('/');
/** Dòng đăng ký doanh nghiệp cho chân trang và trang Điều khoản. Ô chưa nhập thì bỏ qua. */
export const companyLines = (c: CompanyInfo): string[] => [
  c.taxCode && `Mã số thuế, mã số doanh nghiệp: ${c.taxCode}`,
  (c.regDate || c.regPlace) && `Đăng ký lần đầu${c.regDate ? ` ngày ${vnDate(c.regDate)}` : ''}${c.regPlace ? `, nơi cấp: ${c.regPlace}` : ''}`,
  c.representative && `Người đại diện pháp luật: ${c.representative}`,
].filter((x): x is string => !!x);

const phoneOf = (d: PolicyData) => d.site.footer?.phone || DEFAULT_PHONE;
const Contact = ({ d }: { d: PolicyData }) => (
  <ul>
    <li>Hotline: <a href={telHref(phoneOf(d))}>{phoneOf(d)}</a></li>
    <li>Zalo: <a href={zaloHref(phoneOf(d))} target="_blank" rel="noopener">nhắn Zalo {phoneOf(d)}</a></li>
    {d.site.footer?.email && <li>Email: <a href={`mailto:${d.site.footer.email}`}>{d.site.footer.email}</a></li>}
    {(d.site.footer?.address ?? '').split(/\s*\|\s*/).filter(Boolean).map((x) => <li>{raw(x)}</li>)}
    {d.site.footer?.hours && <li>Giờ làm việc: {d.site.footer.hours}</li>}
  </ul>
);

const Returns = (d: PolicyData) => <>
  <h2>Thời hạn đổi trả</h2>
  <p>Khách hàng được yêu cầu đổi hoặc trả hàng trong {RETURN_DAYS} ngày kể từ ngày nhận hàng.</p>
  <h2>Trường hợp được đổi trả</h2>
  <ul>
    <li>Hàng giao sai mẫu, sai mã, thiếu số lượng hoặc thiếu phụ kiện so với đơn đặt.</li>
    <li>Hàng bị hư hỏng, bể vỡ trong lúc vận chuyển.</li>
    <li>Hàng có lỗi kỹ thuật do nhà sản xuất.</li>
    <li>Khách đổi ý: hàng còn mới, chưa sử dụng.</li>
  </ul>
  <h2>Điều kiện hàng đổi trả</h2>
  <ul>
    <li>Còn đủ máy, pin, sạc, phụ kiện, quà tặng kèm và tem, số serial trên máy.</li>
    <li>Có mã đơn hàng, hoá đơn hoặc số điện thoại đã đặt hàng để đối chiếu.</li>
    <li>Với trường hợp đổi ý, hàng còn nguyên hộp và chưa có dấu vết sử dụng.</li>
    <li>Không nhận đổi trả khi máy hỏng do dùng sai hướng dẫn, rơi vỡ, vào nước hoặc đã tự ý tháo sửa.</li>
  </ul>
  <h2>Cách thực hiện</h2>
  <ol>
    <li>Gọi hotline hoặc nhắn Zalo, cho biết mã đơn, lý do và gửi ảnh hoặc video tình trạng hàng.</li>
    <li>Quang Phú phản hồi trong 1 ngày làm việc và hướng dẫn gửi hàng về kho.</li>
    <li>Quang Phú kiểm tra trong 3 ngày làm việc kể từ khi nhận lại hàng, sau đó đổi hàng hoặc hoàn tiền.</li>
  </ol>
  <h2>Chi phí</h2>
  <ul>
    <li>Hàng giao sai, thiếu, hư hỏng hoặc lỗi nhà sản xuất: Quang Phú chịu toàn bộ phí vận chuyển hai chiều.</li>
    <li>Khách đổi ý: khách chịu phí gửi hàng về và phí giao hàng mới. Không thu thêm phí nào khác.</li>
  </ul>
  <h2>Hoàn tiền</h2>
  <p>Tiền được chuyển khoản vào tài khoản khách cung cấp trong 7 ngày làm việc kể từ khi Quang Phú xác nhận đồng ý hoàn tiền. Đơn thanh toán khi nhận hàng cũng được hoàn bằng chuyển khoản hoặc tiền mặt tại cửa hàng.</p>
  <h2>Liên hệ đổi trả</h2>
  <Contact d={d} />
</>;

const Shipping = (d: PolicyData) => {
  const s = d.settings.shipping;
  return <>
    <h2>Phạm vi và cách giao hàng</h2>
    <p>Quang Phú giao hàng trên toàn quốc. Hàng do nhân viên Quang Phú giao hoặc gửi qua đơn vị vận chuyển{s.ghn ? ', trong đó có Giao Hàng Nhanh (GHN)' : ''}.</p>
    {s.pickup && <p>Khách có thể nhận hàng miễn phí tại {s.pickupAddress}{s.pickupHours ? ` (${s.pickupHours})` : ''}.</p>}
    <h2>Phí giao hàng</h2>
    <table class="specs"><tbody>
      <tr><th scope="row">TP. Hồ Chí Minh</th><td>{vnd(s.hcmFee)}</td></tr>
      <tr><th scope="row">Tỉnh, thành khác</th><td>{vnd(s.otherFee)}</td></tr>
      {s.freeThreshold > 0 && <tr><th scope="row">Đơn từ {vnd(s.freeThreshold)}</th><td>Miễn phí giao hàng</td></tr>}
    </tbody></table>
    <p>Giá sản phẩm trên website chưa gồm phí giao hàng. Phí giao được hiện rõ trước khi khách xác nhận đặt hàng.</p>
    <h2>Thời gian giao hàng dự kiến</h2>
    <ul>
      <li>TP. Hồ Chí Minh: trong ngày hoặc ngày làm việc kế tiếp sau khi đơn được xác nhận.</li>
      <li>Tỉnh, thành khác: 1 đến 5 ngày làm việc sau khi đơn được xác nhận.</li>
      <li>Hàng đặt trước: Quang Phú báo ngày giao dự kiến khi liên hệ xác nhận.</li>
    </ul>
    <p>Thiên tai, dịch bệnh hoặc địa chỉ khó đi có thể làm đơn đến chậm hơn. Quang Phú sẽ báo cho khách khi có thay đổi, khách có quyền huỷ đơn nếu không đồng ý với ngày giao mới.</p>
    <h2>Kiểm hàng khi nhận</h2>
    <ul>
      <li>Khách được mở thùng kiểm tra mẫu mã, số lượng, phụ kiện và tình trạng bên ngoài trước khi thanh toán. Kiểm hàng không bao gồm dùng thử máy.</li>
      <li>Nếu hàng sai, thiếu hoặc bể vỡ, khách có quyền từ chối nhận và báo ngay cho hotline. Khách không phải trả phí cho lần giao này.</li>
    </ul>
    <h2>Theo dõi đơn hàng</h2>
    <p>Khách xem tình trạng đơn tại trang <a href="/tra-cuu-don">Tra cứu đơn hàng</a> bằng mã đơn và số điện thoại. Quang Phú chịu trách nhiệm về hàng hoá cho tới khi khách nhận được hàng, và cung cấp chứng từ kèm theo hàng khi khách yêu cầu.</p>
    <h2>Liên hệ</h2>
    <Contact d={d} />
  </>;
};

const Payment = (d: PolicyData) => {
  const { payment, bank } = d.settings;
  return <>
    <h2>Giá bán</h2>
    <p>Giá trên website là giá bán lẻ đề xuất bằng đồng Việt Nam, đã gồm thuế giá trị gia tăng (VAT), chưa gồm phí vận chuyển. Phí vận chuyển và khoản giảm giá, nếu có, được hiện rõ trước khi khách xác nhận đặt hàng. Xem <a href="/chinh-sach/van-chuyen">phí vận chuyển</a>.</p>
    <h2>Hình thức thanh toán</h2>
    <ul>
      {payment.cod && <li><strong>Thanh toán khi nhận hàng (COD):</strong> khách kiểm tra hàng rồi trả tiền cho người giao.</li>}
      {payment.bankTransfer && bank && <li><strong>Chuyển khoản ngân hàng:</strong> khách quét mã QR có sẵn số tiền và mã đơn. Tên chủ tài khoản nhận tiền là {bank.accountName}. Đơn được giữ {payment.holdWebMinutes} phút để chờ thanh toán.</li>}
      {payment.payos && <li><strong>Thanh toán trực tuyến qua PayOS:</strong> khách quét mã QR trên cổng thanh toán, hệ thống tự ghi nhận tiền về.</li>}
    </ul>
    <p>Đại lý thanh toán theo thoả thuận riêng với Quang Phú.</p>
    <h2>An toàn khi thanh toán</h2>
    <ul>
      <li>Website không lưu số thẻ, mật khẩu ngân hàng hay mã OTP của khách.</li>
      <li>Nhân viên Quang Phú không bao giờ hỏi mật khẩu hoặc mã OTP. Nếu nhận được yêu cầu như vậy, khách không cung cấp và gọi ngay hotline.</li>
    </ul>
    <h2>Hoá đơn</h2>
    <p>Quang Phú xuất hoá đơn giá trị gia tăng theo quy định. Khách cần hoá đơn ghi tên công ty vui lòng gửi tên, mã số thuế, địa chỉ và email nhận hoá đơn khi đặt hàng.</p>
    <h2>Hoàn tiền</h2>
    <p>Đơn đã trả tiền mà bị huỷ hoặc được chấp nhận trả hàng thì tiền được hoàn bằng chuyển khoản trong 7 ngày làm việc. Chi tiết xem <a href="/chinh-sach/doi-tra">Chính sách đổi trả</a>.</p>
    <h2>Liên hệ</h2>
    <Contact d={d} />
  </>;
};

const Privacy = (d: PolicyData) => <>
  <h2>Thông tin được thu thập</h2>
  <ul>
    <li>Khi đặt hàng, đặt trước: họ tên, số điện thoại, địa chỉ nhận hàng, email (nếu có), nội dung đơn hàng.</li>
    <li>Khi tạo tài khoản hoặc đăng ký đại lý: email, họ tên, số điện thoại, tên cửa hàng, địa chỉ.</li>
    <li>Khi kích hoạt hoặc yêu cầu bảo hành: số serial, số điện thoại, nơi mua, mô tả lỗi và ảnh khách gửi.</li>
    <li>Khi truy cập website: địa chỉ IP và loại thiết bị, dùng để chống gửi tự động và bảo vệ hệ thống.</li>
  </ul>
  <p>Giỏ hàng và phiên đăng nhập được lưu ngay trên trình duyệt của khách. Website không thu thập số thẻ hay mật khẩu ngân hàng.</p>
  <h2>Mục đích sử dụng</h2>
  <ul>
    <li>Xác nhận, giao hàng, thu tiền, xuất hoá đơn và gửi thông báo về đơn hàng.</li>
    <li>Thực hiện bảo hành, đổi trả, hoàn tiền và giải quyết khiếu nại.</li>
    <li>Bảo vệ website, phát hiện gian lận và thực hiện nghĩa vụ theo pháp luật.</li>
  </ul>
  <p>Quang Phú không bán thông tin của khách. Quang Phú chỉ gửi tin quảng cáo khi khách đã đồng ý.</p>
  <h2>Bên được tiếp cận thông tin</h2>
  <ul>
    <li>Nhân viên Quang Phú phụ trách đơn hàng, giao hàng, kế toán, bảo hành.</li>
    <li>Đơn vị vận chuyển, ngân hàng hoặc cổng thanh toán, chỉ nhận phần thông tin cần cho đơn hàng.</li>
    <li>Cloudflare, đơn vị cung cấp máy chủ và dịch vụ gửi email cho website. Máy chủ có thể đặt ngoài lãnh thổ Việt Nam.</li>
    <li>Cơ quan nhà nước có thẩm quyền khi có yêu cầu đúng quy định pháp luật.</li>
  </ul>
  <p>Trang Liên hệ có nhúng bản đồ của Google. Khi khách mở trang này, Google có thể nhận địa chỉ IP và thông tin trình duyệt theo chính sách riêng của Google.</p>
  {d.google.ga4 && <p>Website dùng Google Analytics để đếm lượt xem trang. Công cụ này đặt cookie trên trình duyệt và gửi cho Google trang đã xem, loại thiết bị và khu vực truy cập, không gửi họ tên, số điện thoại hay nội dung đơn hàng. Khách có thể chặn cookie trong cài đặt trình duyệt mà vẫn dùng website bình thường.</p>}
  <h2>Thời gian lưu trữ</h2>
  <p>Thông tin đơn hàng được lưu ít nhất 3 năm và theo thời hạn mà pháp luật về thương mại điện tử, thuế, kế toán quy định. Thông tin bảo hành được lưu trong thời hạn bảo hành và thời gian cần để giải quyết khiếu nại. Thông tin tài khoản được lưu tới khi khách yêu cầu xoá, trừ phần pháp luật buộc phải giữ.</p>
  <h2>Bảo vệ thông tin</h2>
  <p>Website dùng kết nối mã hoá HTTPS. Nhân viên chỉ xem được thông tin theo quyền được giao và các thao tác thay đổi quan trọng được ghi lại. Khi xảy ra sự cố lộ thông tin, Quang Phú thông báo cho khách và cơ quan chức năng theo quy định.</p>
  <h2>Quyền của khách hàng</h2>
  <p>Khách có quyền được biết, xem, chỉnh sửa, yêu cầu xoá, rút lại đồng ý hoặc phản đối việc xử lý thông tin của mình. Khách có tài khoản tự sửa thông tin tại trang <a href="/tai-khoan">Tài khoản</a>. Các yêu cầu khác gửi qua hotline, Zalo hoặc email dưới đây. Quang Phú xác nhận trong 3 ngày làm việc và xử lý trong thời hạn pháp luật về bảo vệ dữ liệu cá nhân quy định.</p>
  <p>Nếu cho rằng thông tin bị sử dụng sai mục đích, khách gửi khiếu nại theo <a href="/chinh-sach/khieu-nai">Quy trình giải quyết khiếu nại</a>.</p>
  <h2>Đơn vị thu thập và quản lý thông tin</h2>
  <p>{d.company.name}</p>
  <Contact d={d} />
</>;

const Terms = (d: PolicyData) => <>
  <h2>Chủ sở hữu website</h2>
  <ul><li>{d.company.name}</li>{companyLines(d.company).map((x) => <li>{x}</li>)}</ul>
  <Contact d={d} />
  <h2>Phạm vi áp dụng</h2>
  <p>Điều khoản này áp dụng cho việc xem thông tin và mua hàng trên website quangphugroup.com. Website bán trực tiếp sản phẩm Toyoko do Quang Phú nhập khẩu và phân phối, không cho bên thứ ba bán hàng.</p>
  <h2>Đặt hàng</h2>
  <ol>
    <li>Khách chọn sản phẩm, số lượng và nhập thông tin nhận hàng.</li>
    <li>Khách xem lại sản phẩm, giá, phí giao hàng, tổng tiền và sửa nếu cần trước khi bấm Đặt hàng.</li>
    <li>Website hiện mã đơn hàng để xác nhận đã nhận đơn. Khách tra cứu lại đơn bất cứ lúc nào tại trang <a href="/tra-cuu-don">Tra cứu đơn hàng</a>.</li>
    <li>Quang Phú xác nhận đơn và giao hàng. Hợp đồng mua bán được giao kết khi Quang Phú xác nhận đơn.</li>
  </ol>
  <p>Yêu cầu đặt trước là đề nghị để Quang Phú liên hệ tư vấn, chưa phải là đơn hàng. Có lúc website tạm ngừng nhận đơn trực tuyến, khi đó khách đặt hàng qua hotline hoặc Zalo.</p>
  <h2>Giá và thông tin sản phẩm</h2>
  <p>Giá trên website là giá bán lẻ đề xuất, đã gồm VAT, chưa gồm phí vận chuyển. Đơn đã xác nhận được giữ nguyên giá. Nếu phát hiện giá hoặc thông tin bị sai do lỗi kỹ thuật, Quang Phú liên hệ để khách chọn mua theo thông tin đúng hoặc huỷ đơn và nhận lại toàn bộ tiền đã trả.</p>
  <h2>Huỷ đơn</h2>
  <ul>
    <li>Khách tự huỷ đơn tại trang Tra cứu đơn hàng khi đơn chưa được xử lý và chưa thanh toán. Các trường hợp khác, khách gọi hotline.</li>
    <li>Quang Phú có thể huỷ đơn khi hết hàng hoặc không liên hệ được với khách, có thông báo lý do và hoàn lại toàn bộ tiền đã trả.</li>
  </ul>
  <h2>Quyền và nghĩa vụ của Quang Phú</h2>
  <ul>
    <li>Cung cấp hàng đúng mô tả, đúng chất lượng, đủ nhãn và hướng dẫn sử dụng.</li>
    <li>Thực hiện giao hàng, đổi trả, hoàn tiền, bảo hành đúng chính sách đã công bố.</li>
    <li>Thu hồi, sửa chữa và bồi thường khi hàng hoá có khuyết tật theo quy định pháp luật.</li>
    <li>Bảo vệ thông tin của khách theo <a href="/chinh-sach/bao-mat">Chính sách bảo mật</a>.</li>
  </ul>
  <h2>Quyền và nghĩa vụ của khách hàng</h2>
  <ul>
    <li>Được cung cấp thông tin đầy đủ, được kiểm hàng, đổi trả, bảo hành và khiếu nại.</li>
    <li>Cung cấp thông tin nhận hàng chính xác, thanh toán đủ khi nhận hàng.</li>
    <li>Dùng sản phẩm theo hướng dẫn, không dùng website vào mục đích trái pháp luật.</li>
  </ul>
  <h2>Chính sách kèm theo</h2>
  <ul>{POLICIES.filter((p) => p.slug !== 'dieu-khoan').map((p) => <li><a href={policyPath(p.slug)}>{p.title}</a></li>)}<li><a href="/bao-hanh#chinh-sach">Chính sách bảo hành</a></li></ul>
  <h2>Giải quyết tranh chấp và thay đổi điều khoản</h2>
  <p>Hai bên ưu tiên thương lượng theo <a href="/chinh-sach/khieu-nai">Quy trình giải quyết khiếu nại</a>. Nếu không thống nhất, tranh chấp được giải quyết theo pháp luật Việt Nam. Khi điều khoản thay đổi, bản mới được đăng tại trang này kèm ngày cập nhật và không áp dụng cho đơn đã đặt trước đó.</p>
</>;

const Complaints = (d: PolicyData) => <>
  <h2>Nơi tiếp nhận</h2>
  <Contact d={d} />
  <h2>Các bước giải quyết</h2>
  <ol>
    <li>Khách gửi khiếu nại kèm họ tên, số điện thoại, mã đơn hoặc số serial, nội dung và hình ảnh liên quan.</li>
    <li>Quang Phú xác nhận đã nhận khiếu nại theo thời hạn trong bảng dưới đây, chậm nhất 3 ngày làm việc.</li>
    <li>Quang Phú kiểm tra, trao đổi với khách và đưa ra cách giải quyết: đổi hàng, sửa chữa, hoàn tiền, bồi thường hoặc giải thích rõ lý do nếu từ chối.</li>
    <li>Quang Phú thực hiện phương án đã thống nhất và báo kết quả cho khách.</li>
  </ol>
  <h2>Thời hạn dự kiến</h2>
  <table class="specs policy-times">
    <thead><tr><th scope="col">Vấn đề</th><th scope="col">Phản hồi đầu tiên</th><th scope="col">Giải quyết</th></tr></thead>
    <tbody>
      {[['Giao sai, thiếu, hư hỏng', '1 ngày', '3 ngày'], ['Đổi trả, hoàn tiền', '1 ngày', '7 ngày'], ['Bảo hành, lỗi kỹ thuật', '1 ngày', '15 ngày'], ['Thông tin cá nhân và vấn đề khác', '3 ngày', '15 ngày']].map((r) => <tr><th scope="row">{r[0]}</th><td>{r[1]}</td><td>{r[2]}</td></tr>)}
    </tbody>
  </table>
  <p>Thời hạn tính theo ngày làm việc kể từ khi nhận đủ thông tin. Vụ việc phức tạp cần thêm thời gian thì Quang Phú báo trước cho khách lý do và ngày dự kiến xong.</p>
  <h2>Khi hai bên chưa thống nhất</h2>
  <p>Khách có quyền yêu cầu hoà giải, gửi đơn tới cơ quan quản lý nhà nước hoặc tổ chức xã hội về bảo vệ quyền lợi người tiêu dùng tại địa phương, hoặc đưa vụ việc ra trọng tài, toà án theo quy định pháp luật.</p>
  <p>Khách không phải trả phí cho việc gửi và giải quyết khiếu nại tại Quang Phú.</p>
</>;

export const POLICIES: Policy[] = [
  { slug: 'doi-tra', title: 'Chính sách đổi trả', lead: 'Điều kiện, thời hạn và cách đổi trả, hoàn tiền khi mua sản phẩm Toyoko tại Quang Phú.', description: `Đổi trả trong ${RETURN_DAYS} ngày kể từ khi nhận hàng: điều kiện, các bước thực hiện, chi phí và thời hạn hoàn tiền tại Toyoko Quang Phú.`, Body: Returns },
  { slug: 'van-chuyen', title: 'Chính sách vận chuyển', lead: 'Phí giao hàng, thời gian giao dự kiến và quyền kiểm hàng của khách.', description: 'Phí giao hàng, thời gian giao dự kiến, kiểm hàng khi nhận và cách theo dõi đơn hàng Toyoko Quang Phú trên toàn quốc.', Body: Shipping },
  { slug: 'thanh-toan', title: 'Chính sách thanh toán', lead: 'Cách tính giá, các hình thức thanh toán và hoá đơn.', description: 'Giá bán đã gồm VAT, các hình thức thanh toán, hoá đơn và cách hoàn tiền khi mua hàng tại Toyoko Quang Phú.', Body: Payment },
  { slug: 'bao-mat', title: 'Chính sách bảo mật thông tin', lead: 'Quang Phú thu thập thông tin gì, dùng vào việc gì và khách có những quyền nào.', description: 'Cách Toyoko Quang Phú thu thập, sử dụng, lưu trữ và bảo vệ thông tin cá nhân, cùng các quyền của khách hàng.', Body: Privacy },
  { slug: 'dieu-khoan', title: 'Điều khoản mua hàng', lead: 'Quyền và nghĩa vụ của Quang Phú và khách khi mua hàng trên website.', description: 'Thông tin chủ sở hữu website, cách đặt hàng, giá bán, huỷ đơn, quyền và nghĩa vụ của hai bên khi mua hàng tại Toyoko Quang Phú.', Body: Terms },
  { slug: 'khieu-nai', title: 'Quy trình giải quyết khiếu nại', lead: 'Nơi tiếp nhận, các bước và thời hạn giải quyết phản ánh, khiếu nại.', description: 'Nơi tiếp nhận, các bước và thời hạn giải quyết phản ánh, khiếu nại của khách hàng tại Toyoko Quang Phú.', Body: Complaints },
];
export const policyPath = (slug: string) => `/chinh-sach/${slug}`;

export const PolicyPage = ({ p, d }: { p: Policy; d: PolicyData }) => (
  <SimplePage title={p.title} lead={p.lead}>
    <article class="box prose policy"><p.Body {...d} /><p class="muted">Cập nhật ngày {p.slug === 'bao-mat' && d.google.ga4 ? '26/12/2026' : UPDATED}</p></article>
  </SimplePage>
);

/** Đặt trong trang /bao-hanh, dưới phần tra cứu. */
export const WarrantyPolicy = ({ d }: { d: PolicyData }) => (
  <article class="box prose policy" id="chinh-sach">
    <h2>Chính sách bảo hành</h2>
    <h3>Thời hạn</h3>
    <ul>
      <li>Sản phẩm Toyoko được bảo hành 6 tháng. Sản phẩm có thời hạn khác thì theo thời hạn ghi trên trang sản phẩm.</li>
      <li>Thời hạn tính từ ngày kích hoạt bảo hành điện tử. Sản phẩm chưa kích hoạt thì tính từ ngày mua trên hoá đơn hoặc đơn hàng.</li>
      <li>Thời gian sửa chữa không tính vào thời hạn bảo hành.</li>
    </ul>
    <h3>Được bảo hành</h3>
    <p>Sản phẩm còn thời hạn và có lỗi kỹ thuật do vật liệu, linh kiện hoặc lắp ráp của nhà sản xuất.</p>
    <h3>Không thuộc bảo hành</h3>
    <ul>
      <li>Hư hỏng do rơi vỡ, vào nước, cháy nổ, dùng sai điện áp, quá tải hoặc sai hướng dẫn sử dụng.</li>
      <li>Máy đã bị tháo, sửa ở nơi không do Quang Phú chỉ định.</li>
      <li>Số serial bị tẩy xoá, không đọc được và không có chứng từ mua hàng.</li>
      <li>Chi tiết hao mòn tự nhiên như chổi than, mũi khoan, đá mài, lưỡi cắt.</li>
    </ul>
    <p>Các trường hợp này Quang Phú vẫn nhận sửa chữa có tính phí và báo giá trước khi làm.</p>
    <h3>Cách yêu cầu bảo hành</h3>
    <ol>
      <li>Tra cứu sản phẩm ở phần trên rồi gửi yêu cầu, hoặc gọi hotline, nhắn Zalo.</li>
      <li>Gửi máy về Quang Phú hoặc mang tới đại lý đã mua. Quang Phú cấp phiếu hoặc mã tiếp nhận.</li>
      <li>Thời gian xử lý dự kiến tối đa 15 ngày làm việc kể từ khi nhận máy. Cần lâu hơn thì Quang Phú báo trước.</li>
    </ol>
    <h3>Trách nhiệm của Quang Phú</h3>
    <ul>
      <li>Sửa chữa, thay linh kiện miễn phí và chịu phí vận chuyển đi và về cho sản phẩm được bảo hành.</li>
      <li>Đổi sản phẩm mới tương tự hoặc hoàn tiền khi hết thời gian xử lý mà không sửa được lỗi, hoặc đã bảo hành từ 3 lần trở lên mà lỗi vẫn còn.</li>
    </ul>
    <h3>Nơi tiếp nhận</h3>
    <Contact d={d} />
    <p class="muted">Cập nhật ngày {UPDATED}</p>
  </article>
);
