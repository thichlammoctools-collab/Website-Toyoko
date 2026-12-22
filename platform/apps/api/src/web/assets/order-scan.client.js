// Nút "Quét mã đơn" ở danh sách đơn: đọc mã QR trên phiếu in rồi mở thẳng đơn đó.
document.addEventListener('click', function (e) {
  if (!e.target.closest('[data-order-scan]')) return;
  window.openScanner(function (text) {
    var m = /\/quan-tri\/don-hang\/([a-z0-9]{6,20})\/?$/i.exec(text);
    if (!m) return { ok: false, text: 'Đây không phải mã QR của đơn hàng' };
    location.href = '/quan-tri/don-hang/' + m[1].toUpperCase();
    return { ok: true, text: 'Đang mở đơn ' + m[1].toUpperCase() };
  });
});
