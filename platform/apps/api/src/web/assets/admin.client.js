// Xác nhận trước khi xoá: form có data-confirm thì hỏi lại, bấm Huỷ là dừng.
(function () {
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (form.hasAttribute && form.hasAttribute('data-confirm') && !window.confirm(form.getAttribute('data-confirm'))) e.preventDefault();
  });
})();

// Pop up: nút data-dialog="id" mở thẻ dialog, nút data-dialog-close hoặc phím Esc đóng. Bấm ra ngoài không đóng để khỏi mất dữ liệu đang nhập.
(function () {
  document.addEventListener('click', function (e) {
    var open = e.target.closest('[data-dialog]');
    if (open) return document.getElementById(open.getAttribute('data-dialog')).showModal();
    var close = e.target.closest('[data-dialog-close]');
    if (close) close.closest('dialog').close();
  });
  // Máy chủ trả về dialog mở sẵn khi form bị lỗi: chuyển sang dạng pop up có nền mờ.
  function reopen() { document.querySelectorAll('dialog[open]').forEach(function (d) { d.close(); d.showModal(); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', reopen); else reopen();
})();

// Bộ lọc: form data-autosubmit gửi ngay khi đổi một ô chọn (không có JS thì bấm nút Tìm).
document.addEventListener('change', function (e) {
  if (e.target.tagName === 'SELECT' && e.target.form && e.target.form.hasAttribute('data-autosubmit')) e.target.form.submit();
});
