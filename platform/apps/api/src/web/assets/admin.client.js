// Tự nén ảnh trước khi tải lên: đổi sang WebP, cạnh dài tối đa 1600px. Lỗi thì gửi nguyên bản (máy chủ vẫn kiểm tra).
(function () {
  var MAX = 1600, QUALITY = 0.8;
  function toWebp(file) {
    return new Promise(function (resolve) {
      if (!/^image\/(png|jpeg)$/.test(file.type)) return resolve(file);
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(url);
        var k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) {
          if (!b || b.type !== 'image/webp' || b.size >= file.size) return resolve(file);
          resolve(new File([b], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp' }));
        }, 'image/webp', QUALITY);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  window.adminToWebp = toWebp; // trang sửa sản phẩm dùng lại
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.hasAttribute || !form.hasAttribute('data-webp') || form.__done) return;
    var input = form.querySelector('input[type=file]');
    if (!input || !input.files || !input.files[0] || !window.DataTransfer) return;
    e.preventDefault();
    toWebp(input.files[0]).then(function (f) {
      var dt = new DataTransfer(); dt.items.add(f); input.files = dt.files;
      form.__done = true; form.submit();
    });
  });
})();

// Xác nhận trước khi xoá: form có data-confirm thì hỏi lại, bấm Huỷ là dừng.
(function () {
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (form.hasAttribute && form.hasAttribute('data-confirm') && !window.confirm(form.getAttribute('data-confirm'))) e.preventDefault();
  });
})();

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
