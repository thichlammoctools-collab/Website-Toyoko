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

// Menu tài khoản ở đáy: bấm ra ngoài hoặc phím Esc thì đóng. Phần trên cuộn sẵn tới mục đang mở.
(function () {
  document.addEventListener('DOMContentLoaded', function () {
    var acct = document.querySelector('.ad-acct'), nav = document.querySelector('.ad-side>nav');
    if (!acct || !nav) return;
    document.addEventListener('click', function (e) { if (acct.open && !acct.contains(e.target)) acct.open = false; });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && acct.open) { acct.open = false; acct.querySelector('summary').focus(); }
    });
    var on = nav.querySelector('a.on');
    if (on && on.offsetTop + on.offsetHeight > nav.offsetTop + nav.clientHeight) nav.scrollTop = on.offsetTop - nav.offsetTop - nav.clientHeight / 2;
  });
})();

// Ảnh đại diện: chọn xong thì cắt vuông ở giữa, thu về 320px rồi gửi luôn. Trình duyệt không xử lý được thì gửi nguyên bản.
(function () {
  var SIZE = 320;
  function square(file) {
    return new Promise(function (resolve) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(url);
        var s = Math.min(img.naturalWidth, img.naturalHeight), c = document.createElement('canvas');
        c.width = c.height = SIZE;
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, SIZE, SIZE); g.imageSmoothingQuality = 'high';
        g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, SIZE, SIZE);
        // Safari không xuất được WebP thì tự trả về PNG; khi đó dùng JPEG cho nhẹ.
        c.toBlob(function (b) {
          if (b && b.type === 'image/webp') return resolve(new File([b], 'avatar.webp', { type: b.type }));
          c.toBlob(function (j) { resolve(j ? new File([j], 'avatar.jpg', { type: 'image/jpeg' }) : file); }, 'image/jpeg', 0.85);
        }, 'image/webp', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  document.addEventListener('DOMContentLoaded', function () {
    var form = document.querySelector('form[data-avatar]');
    if (!form || !window.DataTransfer) return;
    form.classList.add('av-js');
    var input = form.querySelector('input[type=file]');
    input.addEventListener('change', function () {
      if (!input.files[0]) return;
      form.querySelector('[data-avatar-state]').textContent = 'Đang lưu ảnh…';
      square(input.files[0]).then(function (f) {
        var dt = new DataTransfer(); dt.items.add(f); input.files = dt.files; form.submit();
      });
    });
  });
})();

// Cấp bậc nhân sự: chỉ cho chọn quản lý ở cấp cao hơn cấp đang chọn (máy chủ vẫn kiểm tra lại).
(function () {
  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('form[data-levels]').forEach(function (form) {
      var level = form.querySelector('[data-level]'), manager = form.querySelector('[data-manager]');
      function sync() {
        [].forEach.call(manager.options, function (o) { if (o.value) o.disabled = o.hidden = +o.dataset.level >= +level.value; });
        if (manager.selectedOptions[0] && manager.selectedOptions[0].disabled) manager.value = '';
      }
      level.addEventListener('change', sync); sync();
    });
  });
})();

// Phân quyền: tích quyền thao tác thì tự tích quyền xem đi kèm; bỏ quyền xem thì bỏ luôn thao tác (máy chủ vẫn kiểm tra lại).
(function () {
  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('form[data-perms]').forEach(function (form) {
      var boxes = [].slice.call(form.querySelectorAll('input[name=perm]'));
      form.addEventListener('change', function (e) {
        var t = e.target;
        if (t.hasAttribute('data-copy')) {
          var keys = t.value.split(' ');
          boxes.forEach(function (b) { b.checked = keys.indexOf(b.value) >= 0; });
        } else if (t.name === 'perm') {
          boxes.forEach(function (b) {
            if (t.checked && b.value === t.dataset.needs) b.checked = true;
            if (!t.checked && b.dataset.needs === t.value) b.checked = false;
          });
        }
      });
    });
  });
})();

// Ô tiền (data-money): tự chấm hàng nghìn khi gõ, giữ đúng vị trí con trỏ. Máy chủ tự bỏ dấu chấm khi nhận.
// Nghe ở pha capture để các script khác đọc được giá trị đã chấm.
(function () {
  function digits(s) { return s.replace(/\D/g, ''); }
  function money(el) {
    var before = digits(el.value.slice(0, el.selectionStart || 0)).length;
    var next = digits(el.value).replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    if (next === el.value) return;
    el.value = next;
    if (document.activeElement !== el) return;
    var pos = 0;
    for (var n = 0; pos < next.length && n < before; pos++) if (next[pos] !== '.') n++;
    el.setSelectionRange(pos, pos);
  }
  window.adminMoney = money;
  document.addEventListener('input', function (e) { if (e.target.hasAttribute('data-money')) money(e.target); }, true);
  function all() { document.querySelectorAll('[data-money]').forEach(money); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
})();

// Đơn lẻ: bấm hình con mắt thì đổi thẻ xem nhanh ở cột phải, không tải lại trang. Màn hình hẹp không có cột phải nên mở thẳng đơn.
document.addEventListener('click', function (e) {
  var eye = e.target.closest('[data-peek]'), card = document.querySelector('.peek-card');
  if (!eye || !card || !card.offsetParent || e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  card.querySelectorAll('.peek').forEach(function (p) { p.hidden = p.id !== eye.getAttribute('data-peek'); });
  document.querySelectorAll('.order-cards tr.on').forEach(function (r) { r.classList.remove('on'); });
  eye.closest('tr').classList.add('on');
});

// Đóng gói: đếm số sản phẩm đã đối chiếu; đủ mọi dòng thì tự tích mục kiểm tra đầu tiên.
// Chưa tích mục nào thì khoá nút xác nhận; còn thiếu mục mà bấm thì báo rõ mục còn thiếu.
(function () {
  function checksOf(form) { return [].slice.call(form.querySelectorAll('.checks input')); }
  function button(form) { return form.querySelector('[data-pack-err] ~ button'); }
  function missing(form) { return checksOf(form).filter(function (c) { return !c.checked; }); }
  function mark(form, show) {
    var err = form.querySelector('[data-pack-err]'), left = missing(form);
    if (!err) return;
    checksOf(form).forEach(function (c) { c.parentNode.classList.toggle('bad', show && !c.checked); });
    err.textContent = show && left.length ? 'Còn ' + left.length + ' mục chưa kiểm tra: ' + left.map(function (c) { return c.parentNode.querySelector('strong').textContent.toLowerCase(); }).join(', ') + '.' : '';
  }
  function refresh(form) {
    var n = checksOf(form).length - missing(form).length, tag = form.querySelector('[data-checked]'), b = button(form);
    tag.textContent = n + '/3 đã kiểm tra'; tag.classList.toggle('st-packed', n === 3); tag.classList.toggle('st-part', n < 3);
    if (b) b.disabled = n === 0;
    if (form.querySelector('[data-pack-err]:not(:empty)')) mark(form, true);
  }
  document.addEventListener('change', function (e) {
    var form = e.target.closest && e.target.closest('[data-pack]');
    if (!form) return;
    var lines = [].slice.call(form.querySelectorAll('[data-line]')), checks = checksOf(form);
    if (e.target.hasAttribute('data-line')) checks[0].checked = lines.every(function (l) { return l.checked; });
    else if (e.target === checks[0]) lines.forEach(function (l) { l.checked = checks[0].checked; });
    form.querySelector('[data-counted]').textContent = lines.reduce(function (n, l) { return n + (l.checked ? +l.dataset.line : 0); }, 0);
    refresh(form);
  });
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.hasAttribute || !form.hasAttribute('data-pack') || !missing(form).length) return;
    e.preventDefault(); mark(form, true);
  });
  function init() {
    document.querySelectorAll('[data-pack]').forEach(function (form) {
      if (!form.querySelector('[data-pack-err]')) return;
      form.noValidate = true; refresh(form);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
