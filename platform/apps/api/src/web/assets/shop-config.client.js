// Trang cấu hình vận chuyển, thanh toán: chép webhook, ẩn hiện ô phụ, xem trước mã VietQR.
(function () {
  document.querySelectorAll('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var el = document.getElementById(b.getAttribute('data-copy'));
      var done = function (t) { b.textContent = t; setTimeout(function () { b.textContent = 'Chép'; }, 1800); };
      var pick = function () { var r = document.createRange(); r.selectNodeContents(el); var s = getSelection(); s.removeAllRanges(); s.addRange(r); done('Đã chọn'); };
      if (!navigator.clipboard) return pick();
      navigator.clipboard.writeText(el.textContent).then(function () { done('Đã chép'); }, pick);
    });
  });

  document.querySelectorAll('[data-toggle]').forEach(function (t) {
    var box = document.querySelector('[data-when="' + t.name + '"]');
    var paint = function () { box.hidden = !t.checked; };
    t.addEventListener('change', paint); paint();
  });

  var qr = document.querySelector('[data-qr]');
  if (!qr) return;
  var form = qr.closest('form'), img = qr.querySelector('img'), empty = qr.querySelector('[data-qr-empty]'), note = qr.querySelector('[data-qr-note]'), timer;
  var plain = function (s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toUpperCase(); };
  var show = function (ok, text) { img.hidden = !ok; note.hidden = !ok; empty.hidden = ok; if (text) empty.textContent = text; };
  var paintQr = function () {
    var no = form.accountNo.value.replace(/[\s.-]/g, ''), name = form.accountName.value.trim();
    if (!form.bankId.value || no.length < 4 || !name) { img.removeAttribute('src'); return show(false, 'Nhập đủ ba ô để xem mã QR.'); }
    var src = 'https://img.vietqr.io/image/' + encodeURIComponent(form.bankId.value) + '-' + encodeURIComponent(no) + '-qr_only.png?amount=10000&addInfo=XEM%20TRUOC&accountName=' + encodeURIComponent(plain(name));
    if (img.src !== src) img.src = src;
  };
  img.addEventListener('load', function () { show(true); });
  img.addEventListener('error', function () { if (img.getAttribute('src')) show(false, 'Chưa tải được mã xem trước.'); });
  form.accountName.addEventListener('blur', function () { form.accountName.value = plain(form.accountName.value.trim()); });
  ['bankId', 'accountNo', 'accountName'].forEach(function (k) { form[k].addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(paintQr, 500); }); });
  paintQr();
})();
