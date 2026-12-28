/* Trang thêm và sửa sản phẩm: định dạng giá, tự điền từ tên, xem trước Google, tải nhiều ảnh, thanh lưu.
   Không có JavaScript thì các form vẫn gửi bình thường. */
(function () {
  'use strict';
  var main = document.getElementById('pf');
  if (!main) return;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return [].slice.call((root || document).querySelectorAll(sel)); };
  var digits = function (s) { return String(s).replace(/\D/g, ''); };
  var group = function (s) { return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  var plain = function (s) { return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'); };
  var slugify = function (s) { return plain(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100).replace(/-+$/, ''); };
  document.documentElement.classList.add('js');

  var money = window.adminMoney; // admin.client.js: chấm hàng nghìn khi gõ
  function priceHint(box) {
    var out = $('[data-price-hint]', box); if (!out) return;
    var val = function (k) { var i = $('[data-money=' + k + ']', box); return i && i.value ? Number(digits(i.value)) : null; };
    var r = val('retail'), d = val('dealer'), c = val('compare'), msg = [], warn = false;
    if (r === 0) msg.push('Giá 0: web hiện "Liên hệ", khách không đặt được.');
    if (r && c) { if (c > r) msg.push('Web hiện giảm ' + Math.round((1 - r / c) * 100) + '%.'); else { msg.push('Giá gạch phải cao hơn giá bán lẻ thì web mới hiện giảm giá.'); warn = true; } }
    if (r && d) { if (d > r) { msg.push('Giá đại lý đang cao hơn giá bán lẻ.'); warn = true; } else if (d < r) msg.push('Đại lý rẻ hơn ' + group(String(r - d)) + 'đ.'); }
    out.textContent = msg.join(' '); out.classList.toggle('warn', warn);
  }

  /* Cùng quy tắc với productLead và autoDescription (web/product-text.ts, web/seo.ts) */
  var HEADING = /^(thông số( sản phẩm| kỹ thuật| kĩ thuật)?|thông tin sản phẩm|(đặc |ưu )?điểm nổi bật|đặc điểm|ưu điểm|tính năng( nổi bật)?|công dụng|ứng dụng|phụ kiện( đi kèm)?|bộ sản phẩm( gồm)?)\s*:?$/i;
  function lead(s) {
    var out = [];
    s.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean).some(function (x) { if (HEADING.test(x)) return true; out.push(x); return false; });
    var t = out.join(' '); return t.length < 30 ? '' : t;
  }
  function sample(f, phone) {
    var w = Number(f.warranty_months.value), tail = '. ' + (w > 0 ? 'Bảo hành ' + w + ' tháng, giao' : 'Giao') + ' hàng toàn quốc. Hotline ' + phone;
    return f.name.value.trim().slice(0, 160 - tail.length) + tail;
  }

  /* Tìm kiếm Google: đếm ký tự và xem trước */
  function seo() {
    var box = $('[data-seo]'); if (!box) return;
    var f = main.elements, title = f.meta_title.value.trim() || f.name.value.trim() + ' | Toyoko Quang Phú';
    $('[data-g-title]').textContent = title.length > 60 ? title.slice(0, 59) + '…' : title;
    $('[data-g-url]').textContent = '/san-pham/' + f.slug.value;
    var desc = f.meta_description.value.trim() || lead(f.short_description.value) || sample(f, box.getAttribute('data-phone'));
    $('[data-g-desc]').textContent = desc.length > 160 ? desc.slice(0, 159) + '…' : desc;
    $$('[data-count]').forEach(function (el) {
      var i = f[el.getAttribute('data-count')], n = i.value.trim().length, max = Number(el.getAttribute('data-max'));
      el.textContent = n ? n + '/' + max + ' ký tự' + (n > max ? ', Google sẽ cắt bớt' : '') : 'Để trống sẽ tự tạo';
      el.classList.toggle('warn', n > max);
    });
  }

  /* Thêm mới: gõ tên thì tự điền đường dẫn, mã SKU, danh mục cho tới khi người dùng tự sửa ô đó */
  var auto = {};
  if (main.hasAttribute('data-new')) ['slug', 'sku', 'category_id'].forEach(function (k) { auto[k] = !main.elements[k].value; });
  function autofill() {
    var name = main.elements.name.value;
    if (auto.slug) main.elements.slug.value = slugify(name);
    if (auto.sku) { var m = /(?:^|\s)([A-Z]{1,5}-?\d[A-Z0-9-]*)(?=[\s,–]|$)/.exec(name); main.elements.sku.value = m ? m[1] : ''; }
    if (auto.category_id) {
      var p = ' ' + slugify(name).replace(/-/g, ' ') + ' ', best = null;
      [].forEach.call(main.elements.category_id.options, function (o) {
        var t = slugify(o.text).replace(/-/g, ' ');
        if (o.value && p.indexOf(' ' + t + ' ') >= 0 && (!best || t.length > best.t.length)) best = { v: o.value, t: t };
      });
      main.elements.category_id.value = best ? best.v : '';
    }
  }

  /* Bảng thông số: thêm, xoá, đưa dòng lên; đã nhập một ô thì bắt buộc nhập ô còn lại */
  var specs = $('[data-specs]');
  function specRow() {
    var row = $('[data-spec-row]').content.firstElementChild.cloneNode(true);
    specs.appendChild(row); return row;
  }
  function specCheck() {
    if (!specs) return;
    var rows = $$('[data-spec]', specs);
    rows.forEach(function (r) {
      var i = $$('input', r), any = i[0].value.trim() || i[1].value.trim();
      i[0].required = i[1].required = !!any;
    });
    $('[data-spec-add]').disabled = rows.length >= Number(specs.getAttribute('data-max'));
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-spec-add],[data-spec-del],[data-spec-up]'); if (!b || !specs) return;
    var row = b.closest('[data-spec]');
    if (!row) $('input', specRow()).focus();
    else if (b.hasAttribute('data-spec-del')) {
      var next = row.nextElementSibling || row.previousElementSibling;
      row.remove(); $('input', next || specRow()).focus();
    } else if (row.previousElementSibling) { specs.insertBefore(row, row.previousElementSibling); b.focus(); }
    refresh();
  });

  /* Thanh lưu: báo khi có thay đổi chưa lưu, hỏi lại khi rời trang */
  var bar = $('[data-savebar]'), leaving = false, isNew = main.hasAttribute('data-new');
  /* Dòng thông số trống không tính là thay đổi */
  var state = function () {
    var data = new FormData(main), rows = [], names = data.getAll('spec_name[]'), values = data.getAll('spec_value[]');
    names.forEach(function (n, i) { if (n || values[i]) rows.push([n, values[i]]); });
    data.delete('spec_name[]'); data.delete('spec_value[]');
    return new URLSearchParams(data).toString() + JSON.stringify(rows);
  };
  function dirty() { return state() !== start; }
  function refresh() {
    $$('[data-prices]').forEach(priceHint); seo(); specCheck();
    $$('[data-variant]').forEach(function (v) { v.classList.toggle('off', !$('[name^=active_]', v).checked); });
    var d = dirty(); bar.classList.toggle('dirty', d);
    if (!isNew) $('[data-save-state]').textContent = d ? 'Có thay đổi chưa lưu' : '';
  }
  $$('[data-money]').forEach(money); // trước khi chụp trạng thái ban đầu
  var start = state();
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.classList.contains('oneline') && /\n/.test(t.value)) t.value = t.value.replace(/\s*\n\s*/g, ' ');
    if (t.form === main) { if (t.name in auto) auto[t.name] = !t.value; if (t.name === 'name') autofill(); }
    refresh();
  });
  document.addEventListener('change', refresh);
  main.addEventListener('submit', function () { leaving = true; });
  /* Bỏ phần đang sửa: tải lại trang để lấy lại dữ liệu đã lưu */
  $('[data-discard]').addEventListener('click', function () { leaving = true; location.replace(location.pathname); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) leaving = false; });
  window.addEventListener('beforeunload', function (e) { if (!leaving && dirty()) { e.preventDefault(); e.returnValue = ''; } });
  /* Ô sai nằm trong mục đang thu gọn thì mở mục đó ra, nếu không trình duyệt chặn lưu mà không báo */
  document.addEventListener('invalid', function (e) { var d = e.target.closest('details'); if (d) d.open = true; }, true);

  function toast(msg, bad) {
    var t = document.createElement('div'); t.className = 'ad-toast' + (bad ? ' bad' : ''); t.setAttribute('role', bad ? 'alert' : 'status'); t.textContent = msg;
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, bad ? 6000 : 2500);
  }
  /* Gửi form phụ (ảnh, phiên bản) không tải lại trang, để không mất phần đang sửa dở */
  function send(action, data) {
    return fetch(action, { method: 'POST', body: data, credentials: 'same-origin' }).then(function (r) {
      return r.text().then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html'), err = $('.err', doc);
        if (!r.ok || !doc.getElementById('pf')) throw new Error(err ? err.textContent : r.status === 401 || r.redirected ? 'Phiên đăng nhập đã hết, bạn đăng nhập lại nhé.' : 'Chưa thực hiện được, bạn thử lại nhé.');
        return doc;
      });
    });
  }
  function apply(doc) {
    var wasDirty = dirty();
    ['#anh', '#video'].forEach(function (id) { var now = $(id), next = $(id, doc); if (now.innerHTML !== next.innerHTML) now.replaceWith(next); });
    var fresh = $$('[data-variant]', doc), ids = fresh.map(function (v) { return v.id; }), list = $('[data-variants]');
    $$('[data-variant]').forEach(function (v) { if (ids.indexOf(v.id) < 0) v.remove(); });
    fresh.forEach(function (v) { if (!document.getElementById(v.id)) { list.appendChild(v); $$('[data-money]', v).forEach(money); } });
    list.classList.toggle('many', fresh.length > 1);
    $('#xoa-phien-ban').replaceWith($('#xoa-phien-ban', doc));
    if (!wasDirty) start = state();
    refresh();
  }
  var busy = false;
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (e.defaultPrevented || !form.hasAttribute('data-partial')) return;
    e.preventDefault();
    if (busy) return;
    busy = true;
    send(form.action, new FormData(form)).then(function (doc) {
      apply(doc); toast(form.getAttribute('data-partial'));
      if (form.id === 'vf') { form.reset(); $$('[data-money]').forEach(money); $('#them-phien-ban').open = false; refresh(); }
    }).catch(function (x) { toast(x.message, true); }).then(function () { busy = false; });
  });
  /* Chọn ảnh xong là tải lên ngay, được chọn nhiều ảnh một lần */
  document.addEventListener('change', function (e) {
    var input = e.target, form = input.form;
    if (!input.hasAttribute('data-upload') || !input.files.length || busy) return;
    var room = Number(input.getAttribute('data-upload')), files = [].slice.call(input.files, 0, room), skipped = input.files.length - files.length;
    var csrf = form.elements._csrf.value, action = form.action, last = null, done = 0;
    busy = true;
    var step = function (i) {
      if (i >= files.length) return Promise.resolve();
      $('[data-upload-state]').textContent = 'Đang tải ' + (i + 1) + '/' + files.length + '…';
      return window.adminToWebp(files[i], 1600).then(function (f) {
        var data = new FormData(); data.append('_csrf', csrf); data.append('image', f);
        return send(action, data);
      }).then(function (doc) { last = doc; done++; return step(i + 1); });
    };
    step(0).then(function () { toast('Đã thêm ' + done + ' ảnh' + (skipped ? ', bỏ qua ' + skipped + ' ảnh vì tối đa 12' : '')); }, function (x) { toast((done ? 'Đã thêm ' + done + ' ảnh, ảnh tiếp theo lỗi: ' : '') + x.message, true); })
      .then(function () { busy = false; if (last) apply(last); else { input.value = ''; $('[data-upload-state]').textContent = 'Thêm ảnh'; } });
  });

  refresh();
})();
