// Thông báo mời cài ứng dụng trên iPhone. Safari không cho web tự mở hộp thoại cài (khác Android, xem pwa.client.js),
// nên chỉ mời ở đầu trang rồi chỉ từng bước. Thông báo nằm trên cùng, đẩy trang xuống chứ không che nội dung.
(function () {
  var ua = navigator.userAgent;
  if (!/iPhone|iPod/.test(ua)) return;
  if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) return;
  // Đặt trước và thanh toán cần tập trung, không mời cài ở đây.
  if (/^\/(dat-truoc\/|thanh-toan)/.test(location.pathname)) return;

  var KEY = 'ios-install-hide', DAYS = 7;
  // Trình duyệt chặn bộ nhớ (chế độ riêng tư): vẫn hiện, chỉ là không nhớ lần đóng.
  try { if (Number(localStorage.getItem(KEY)) > Date.now()) return; } catch (e) { /* bỏ qua */ }

  var staff = location.pathname.indexOf('/quan-tri') === 0;
  var name = staff ? 'Toyoko Quản lý' : 'Toyoko';
  var chrome = /CriOS\//.test(ua);
  // Safari luôn có "Version/". Trình duyệt nằm trong Zalo, Facebook... không có, và không cài được từ đó.
  var version = /Version\/(\d+)/.exec(ua);
  var inApp = /Zalo|FBAN|FBAV|FBIOS|Instagram|Line\//i.test(ua) || (!version && !/(CriOS|FxiOS|EdgiOS)\//.test(ua));

  var ICON = {
    share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.5M8 7l4-4 4 4M7 10.5H5.5V21h13V10.5H17"/></svg>',
    more: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12h.01M12 12h.01M18.5 12h.01" stroke-width="3.2"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM12 8.5v7M8.5 12h7"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    safari: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.8 8.2l-2.3 5.3-5.3 2.3 2.3-5.3z"/></svg>',
  };
  function step(icon, title, note) { return '<li><i>' + ICON[icon] + '</i><div><b>' + title + '</b>' + (note ? '<span>' + note + '</span>' : '') + '</div></li>'; }

  var add = step('plus', 'Chọn “Thêm vào Màn hình chính”', 'Kéo danh sách xuống để tìm. Nếu chưa thấy, bấm “Thêm” hoặc “Xem thêm”.')
    + step('check', 'Bấm “Thêm” ở góc trên', 'Biểu tượng ' + name + ' sẽ hiện trên màn hình chính.');
  var first = chrome ? step('share', 'Bấm nút Chia sẻ', 'Nút nằm bên phải thanh địa chỉ, ở trên cùng.')
    : version && Number(version[1]) >= 26 ? step('more', 'Bấm nút ba chấm, rồi bấm “Chia sẻ”', 'Nút nằm cạnh thanh địa chỉ. Nếu đã thấy sẵn nút Chia sẻ thì bấm luôn nút đó.')
    : version ? step('share', 'Bấm nút Chia sẻ', 'Nút hình ô vuông có mũi tên lên, ở thanh dưới cùng.')
    : step('share', 'Mở menu của trình duyệt, bấm “Chia sẻ”');
  var steps = inApp
    ? step('more', 'Mở menu ở góc màn hình', 'Thường là nút ba chấm ở góc trên bên phải.') + step('safari', 'Chọn mở bằng Safari hoặc trình duyệt', 'Không thấy mục này thì sao chép liên kết bên dưới, mở Safari rồi dán vào.') + step('check', 'Bấm “Cài app” lần nữa trong Safari')
    : first + add;

  function start() {
    var bar = document.createElement('section');
    bar.className = 'ios-bar'; bar.setAttribute('aria-label', 'Cài ứng dụng');
    bar.innerHTML = '<button type="button" class="ios-x" aria-label="Đóng thông báo cài app">×</button><img src="/assets/apple-touch-icon.png?v=2" alt="" width="44" height="44">'
      + '<div class="ios-txt"><b>Cài app ' + name + '</b><span>' + (staff ? 'Mở nhanh từ màn hình chính' : 'Miễn phí, mua nhanh hơn') + '</span></div><button type="button" class="ios-go">Cài app</button>';

    var dlg = document.createElement('dialog');
    dlg.className = 'ios-dlg'; dlg.setAttribute('aria-labelledby', 'ios-title');
    dlg.innerHTML = '<div class="ios-head"><img src="/assets/apple-touch-icon.png?v=2" alt="" width="48" height="48"><div><h2 id="ios-title">' + (inApp ? 'Mở bằng Safari để cài app' : 'Cài app ' + name) + '</h2><p>'
      + (inApp ? 'Trình duyệt trong ứng dụng này không cài được app.' : '3 bước, không cần App Store.') + '</p></div></div><ol>' + steps + '</ol>'
      + '<p class="ios-note">' + (staff ? 'Lần đầu mở app, anh chị đăng nhập lại một lần.' : 'Nếu đã có tài khoản, anh chị đăng nhập lại một lần khi mở app.') + '</p>'
      + (inApp ? '<button type="button" class="ios-copy">Sao chép liên kết</button>' : '') + '<button type="button" class="ios-close">Đã hiểu</button>';

    document.body.prepend(bar);
    document.body.append(dlg);
    bar.querySelector('.ios-go').onclick = function () { dlg.showModal(); };
    bar.querySelector('.ios-x').onclick = function () {
      try { localStorage.setItem(KEY, String(Date.now() + DAYS * 864e5)); } catch (e) { /* bỏ qua */ }
      bar.remove();
    };
    dlg.querySelector('.ios-close').onclick = function () { dlg.close(); };
    dlg.onclick = function (e) { if (e.target === dlg) dlg.close(); };
    var copy = dlg.querySelector('.ios-copy');
    if (copy) copy.onclick = function () {
      var url = location.origin + (staff ? '/quan-tri/' : '/');
      Promise.resolve().then(function () { return navigator.clipboard.writeText(url); })
        .then(function () { copy.textContent = 'Đã sao chép, mở Safari rồi dán vào'; }, function () { copy.textContent = url; });
    };
  }

  // Chỉ iPhone mới tải CSS này; chờ tải xong mới hiện để không nháy.
  var css = document.createElement('link');
  css.rel = 'stylesheet'; css.href = '/assets/ios-install.css?v=1'; css.onload = start;
  document.head.append(css);
})();
