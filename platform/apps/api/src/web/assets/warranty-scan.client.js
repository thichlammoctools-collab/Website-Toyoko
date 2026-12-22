// Quét QR hoặc mã vạch để điền form kích hoạt bảo hành (trang khách và pop up của nhân viên).
// Nút data-warranty-scan="địa chỉ đọc mã" nằm trong form có ô serial, sku; kết quả hiện ở data-scan-note.
(function () {
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-warranty-scan]');
    if (!b) return;
    var form = b.closest('form'), note = form.querySelector('[data-scan-note]');
    function say(text, bad) { note.textContent = text; note.className = bad ? 'err error' : 'ok'; note.hidden = false; }
    window.openScanner(function (code) {
      say('Đang đọc mã…');
      fetch(b.getAttribute('data-warranty-scan') + '?code=' + encodeURIComponent(code.slice(0, 500)), { credentials: 'same-origin' })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error && j.error.message); return j.data; }); })
        .then(function (d) {
          if (d.kind === 'unknown') return say(d.message, true);
          if (d.sku) form.elements.sku.value = d.sku;
          if (d.kind === 'product') {
            say('Đã nhận sản phẩm: ' + d.name + (form.elements.serial.value ? '.' : '. Quét tiếp mã serial hoặc nhập tay.'));
            return;
          }
          form.elements.serial.value = d.serial;
          say('Đã nhận serial ' + d.serial + (d.name ? ', ' + d.name : '') + (form.elements.sku.value ? '.' : '. Chọn tiếp sản phẩm.'));
        })
        .catch(function (err) { say((err && err.message) || 'Không đọc được mã, vui lòng nhập tay', true); });
    }, true);
  });
})();
