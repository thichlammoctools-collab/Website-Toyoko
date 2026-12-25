// Xác nhận trước khi xoá: form có data-confirm thì hỏi lại bằng pop up trong trang. Không dùng window.confirm vì nhiều trình duyệt
// trong ứng dụng chặn hộp thoại đó, bấm nút không thấy gì. data-confirm-reason="Tên ô" thì bắt buộc nhập lý do, gửi kèm tên "reason".
(function () {
  var ok = null; // form vừa được xác nhận, cho qua đúng một lần
  function make(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; }
  function ask(form, button) {
    var text = form.getAttribute('data-confirm'), end = text.indexOf('?') + 1, label = form.getAttribute('data-confirm-reason'), input = null;
    var box = make('dialog', 'ad-dialog ask'), inner = make('form', 'cancel-form'), acts = make('div', 'dlg-acts');
    var title = make('h2', '', end ? text.slice(0, end) : text), head = make('div', 'ad-dialog-head');
    title.id = 'ask-title'; box.setAttribute('aria-labelledby', 'ask-title');
    head.appendChild(title); inner.method = 'dialog'; box.appendChild(head); box.appendChild(inner);
    if (end && text.slice(end).trim()) inner.appendChild(make('p', '', text.slice(end).trim()));
    if (label) {
      var row = make('label', '', label); input = make('input'); input.required = true; input.minLength = 3; input.maxLength = 300;
      row.appendChild(input); inner.appendChild(row);
    }
    var no = make('button', 'btn', 'Không'), yes = make('button', 'btn primary', form.getAttribute('data-confirm-ok') || (button && button.textContent.trim()) || 'Đồng ý');
    no.type = 'button'; acts.appendChild(no); acts.appendChild(yes); inner.appendChild(acts);
    no.addEventListener('click', function () { box.close(); });
    inner.addEventListener('submit', function (e) {
      e.preventDefault(); e.stopPropagation();
      if (input) {
        if (input.value.trim().length < 3) { input.value = input.value.trim(); input.reportValidity(); return; }
        var hidden = form.querySelector('input[name=reason]') || form.appendChild(make('input'));
        hidden.type = 'hidden'; hidden.name = 'reason'; hidden.value = input.value.trim();
      }
      box.close(); ok = form;
      if (button && button.form === form) form.requestSubmit(button); else form.requestSubmit();
      ok = null;
    });
    box.addEventListener('close', function () { box.remove(); });
    document.body.appendChild(box); box.showModal(); (input || no).focus();
  }
  // Bắt ở pha capture để chạy trước mọi đoạn khác đang nghe sự kiện gửi form
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.hasAttribute || !form.hasAttribute('data-confirm') || form === ok) return;
    e.preventDefault(); e.stopImmediatePropagation();
    ask(form, e.submitter);
  }, true);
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
  // Ảnh chọn lúc thêm nhân viên: xem trước, chưa chọn thì hiện chữ cái đầu của tên. Lưu cùng nút Tạo tài khoản.
  document.addEventListener('DOMContentLoaded', function () {
    var form = document.querySelector('form[data-new-staff]');
    if (!form) return;
    var input = form.querySelector('input[type=file]'), name = form.querySelector('input[name=name]');
    var box = form.querySelector('[data-photo-preview]'), label = form.querySelector('[data-photo-label]');
    var clear = form.querySelector('[data-photo-clear]'), url = null;
    function show() {
      if (url) URL.revokeObjectURL(url);
      url = input.files[0] ? URL.createObjectURL(input.files[0]) : null;
      if (url) { var img = new Image(); img.alt = ''; img.src = url; box.textContent = ''; box.appendChild(img); }
      else box.textContent = name.value.trim().charAt(0).toUpperCase() || '?';
      clear.hidden = !url;
      label.textContent = url ? 'Đổi ảnh' : 'Chọn ảnh đại diện';
    }
    input.addEventListener('change', function () {
      if (!input.files[0] || !window.DataTransfer) return show();
      square(input.files[0]).then(function (f) {
        var dt = new DataTransfer(); dt.items.add(f); input.files = dt.files; show();
      });
    });
    clear.addEventListener('click', function () { input.value = ''; show(); });
    name.addEventListener('input', function () { if (!url) show(); });
  });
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
// Đơn đang hiện sẵn trong thẻ thì bấm lần nữa mở chi tiết, để nút luôn có tác dụng nhìn thấy được.
document.addEventListener('click', function (e) {
  var eye = e.target.closest('[data-peek]'), card = document.querySelector('.peek-card');
  if (!eye || !card || !card.offsetParent || e.ctrlKey || e.metaKey || eye.closest('tr').classList.contains('on')) return;
  e.preventDefault();
  card.querySelectorAll('.peek').forEach(function (p) { p.hidden = p.id !== eye.getAttribute('data-peek'); });
  document.querySelectorAll('.order-cards tr.on').forEach(function (r) { r.classList.remove('on'); });
  eye.closest('tr').classList.add('on');
  // Chớp viền thẻ để thấy nội dung vừa đổi.
  card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash');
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

// Chuông thông báo: tải ô "việc mới" về mỗi phút, bấm chuông thì mở.
(function () {
  function start() {
    var pop = document.getElementById('nf-pop');
    if (!pop) return;
    var bells = document.querySelectorAll('[data-notif]');
    var last = '';
    function paint(html) {
      if (html === last) return; // không vẽ lại khi người dùng sắp bấm vào một dòng
      last = html;
      pop.innerHTML = html; // máy chủ đã escape
      var root = pop.firstElementChild;
      var n = root ? Number(root.getAttribute('data-unread')) : 0;
      bells.forEach(function (b) {
        var badge = b.querySelector('[data-notif-count]');
        badge.hidden = !n;
        badge.textContent = n ? root.getAttribute('data-label') : '';
        b.setAttribute('aria-label', n ? 'Thông báo, ' + n + ' chưa đọc' : 'Thông báo');
      });
    }
    var loaded = false;
    function load() {
      return fetch('/quan-tri/thong-bao/moi', { credentials: 'same-origin' }).then(function (r) {
        // Hết phiên thì máy chủ chuyển sang trang đăng nhập: không chèn vào ô.
        if (!r.ok || r.redirected) return;
        return r.text().then(function (t) { loaded = true; paint(t); });
      }).catch(function () {});
    }
    function show(open) {
      pop.hidden = !open;
      bells.forEach(function (b) { b.setAttribute('aria-expanded', String(open)); });
    }
    document.addEventListener('click', function (e) {
      var bell = e.target.closest('[data-notif]');
      // Chưa tải được thì để liên kết đưa sang trang Thông báo
      if (bell) { if (!loaded) return; e.preventDefault(); show(pop.hidden); if (!pop.hidden) load(); return; }
      if (!pop.hidden && !e.target.closest('#nf-pop')) show(false);
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') show(false); });
    pop.addEventListener('submit', function (e) {
      var f = e.target.closest('[data-notif-read]');
      if (!f) return;
      e.preventDefault();
      fetch(f.action, { method: 'POST', credentials: 'same-origin', body: new URLSearchParams(new FormData(f)) }).then(load);
    });
    load();
    setInterval(function () { if (!document.hidden) load(); }, 60000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

// Thu gọn menu trái trên máy tính; admin-menu.js đã áp lựa chọn cũ trước khi vẽ trang.
(function () {
  function paint(btn) {
    var on = document.documentElement.classList.contains('ad-small');
    btn.setAttribute('aria-pressed', on);
    btn.title = on ? 'Mở rộng menu' : 'Thu gọn menu';
  }
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-mini]');
    if (!btn) return;
    var on = document.documentElement.classList.toggle('ad-small');
    try { localStorage.setItem('ad-menu', on ? 'mini' : ''); } catch (x) { /* trình duyệt chặn lưu: chỉ giữ tới khi rời trang */ }
    paint(btn);
  });
  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.querySelector('[data-mini]');
    if (btn) paint(btn);
  });
})();

// Ô ảnh danh mục: xem trước ảnh vừa chọn; "Bỏ ảnh" thì quay về ảnh lấy từ sản phẩm (nếu có) và chỉ lưu khi bấm nút Lưu.
(function () {
  document.addEventListener('DOMContentLoaded', function () {
    [].forEach.call(document.querySelectorAll('form[data-img-field]'), function (form) {
      var input = form.querySelector('input[type=file]'), box = form.querySelector('[data-img-preview]');
      var label = form.querySelector('[data-img-label]'), clear = form.querySelector('[data-img-clear]');
      var remove = form.querySelector('[data-img-remove]'), url = null, start = box.innerHTML;
      function img(src) { var i = new Image(); i.alt = ''; i.src = src; box.textContent = ''; box.appendChild(i); }
      input.addEventListener('change', function () {
        if (url) URL.revokeObjectURL(url);
        url = input.files[0] ? URL.createObjectURL(input.files[0]) : null;
        if (!url) { box.innerHTML = start; return; }
        remove.value = ''; img(url); clear.hidden = false; label.textContent = 'Đổi ảnh';
      });
      clear.addEventListener('click', function () {
        input.value = ''; remove.value = '1'; clear.hidden = true; label.textContent = 'Chọn ảnh';
        if (box.dataset.fallback) img(box.dataset.fallback); else box.textContent = '';
      });
    });
  });
})();
