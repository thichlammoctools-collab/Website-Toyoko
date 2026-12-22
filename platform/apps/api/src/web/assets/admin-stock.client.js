// Tồn kho: bấm "Nhập kho" / "Kiểm kê" mở hộp nhập số ngay tại danh sách. Lỗi hoặc trình duyệt cũ thì link vẫn dẫn tới trang chi tiết.
(function () {
  var tab = document.querySelector('.tabs .on');
  if (tab) tab.parentNode.scrollLeft = tab.offsetLeft - tab.parentNode.offsetLeft - 16;
  var dlg = document.querySelector('.sk-dialog');
  if (!dlg || !dlg.showModal) return;
  var form = dlg.querySelector('form'), qty = form.elements.qty;
  var $ = function (s) { return dlg.querySelector(s); };
  var after = $('[data-after]'), submit = $('[data-submit]');
  var mode = '', onHand = null;

  function preview() {
    var n = qty.value === '' ? NaN : Number(qty.value);
    if (onHand === null || !Number.isInteger(n) || n < 0) { after.textContent = onHand === null ? '' : 'Tồn hiện tại: ' + onHand; return; }
    var next = mode === 'nhap' ? onHand + n : n, d = next - onHand;
    after.textContent = 'Tồn ' + onHand + ' → ' + next + (mode === 'kiem-ke' ? (d === 0 ? ' (khớp)' : d > 0 ? ' (thừa ' + d + ')' : ' (thiếu ' + -d + ')') : '');
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-stock]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    var d = a.dataset;
    mode = d.stock; onHand = d.onHand === '' ? null : Number(d.onHand);
    var receive = mode === 'nhap';
    form.action = dlg.dataset.base + '/' + encodeURIComponent(d.id) + '/' + mode + dlg.dataset.query;
    $('h2').textContent = (receive ? 'Nhập kho ' : onHand === null ? 'Nhập tồn ' : 'Kiểm kê ') + d.sku;
    $('.sk-dialog-name').textContent = d.name;
    dlg.querySelectorAll('[data-now]').forEach(function (el) { el.textContent = d[el.dataset.now] || 'Chưa nhập'; el.classList.toggle('none', !d[el.dataset.now]); });
    $('[data-label]').textContent = receive ? 'Số lượng nhập thêm' : onHand === null ? 'Số lượng đang có trong kho (không tính hàng luân chuyển)' : 'Số đếm được trong kho (gồm hàng đang giữ, không tính hàng luân chuyển)';
    $('[data-quick]').hidden = !receive;
    submit.textContent = receive ? 'Nhập kho' : 'Lưu số lượng';
    submit.disabled = false;
    qty.min = receive ? 1 : 0; qty.max = receive ? 100000 : 1000000; qty.value = '';
    preview();
    dlg.showModal(); qty.focus();
  });
  qty.addEventListener('input', preview);
  dlg.addEventListener('click', function (e) {
    var add = e.target.closest('[data-add]');
    if (add) { qty.value = (Number(qty.value) || 0) + Number(add.dataset.add); preview(); }
    else if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  });
  // Chặn bấm hai lần làm nhập kho gấp đôi.
  form.addEventListener('submit', function () { submit.disabled = true; });
  window.addEventListener('pageshow', function () { submit.disabled = false; if (dlg.open) dlg.close(); });
})();
