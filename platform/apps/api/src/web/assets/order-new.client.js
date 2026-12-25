// Trang tạo đơn trong quản trị: chọn hàng, tính giá theo máy chủ, gửi đơn. Giá trên máy chủ luôn là giá cuối cùng.
(function () {
  var form = document.getElementById('on-form');
  if (!form) return;
  var data = JSON.parse(document.getElementById('on-data').textContent);
  var BASE = '/quan-tri/don-hang/tao';
  var $ = function (id) { return document.getElementById(id); };
  var fld = form.elements;
  var search = $('on-search'), results = $('on-results'), linesEl = $('on-lines'), errEl = $('on-error'), totals = $('on-totals'), submit = $('on-submit'), submitText = submit.textContent;
  var cart = []; // [{ v, qty }]
  var quoteSeq = 0, timer = 0, sending = false, tried = false;

  function vnd(n) { return new Intl.NumberFormat('vi-VN').format(n) + 'đ'; }
  function plain(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase(); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  /** Số tiền giảm trên mỗi sản phẩm; máy chủ tính lại theo cùng cách. */
  function base(l) { return l.list == null ? l.v.price : l.list; } // giá máy chủ vừa trả về, nếu đã có
  function off(l) {
    var pct = l.kind === 'percent', n = Number(pct ? l.discount.replace(',', '.') : l.discount.replace(/[.,\s]/g, ''));
    if (!n || n < 0) return 0;
    return Math.min(base(l), pct ? Math.floor(base(l) * Math.round(n * 100) / 10000) : n);
  }
  function bare(code) { return code.trim().toLowerCase().replace(/^0+(?=\d{8,}$)/, ''); } // UPC-A và EAN-13 của cùng một mã chỉ khác số 0 đầu
  function byCode(code) {
    var c = bare(code);
    return c && data.variants.find(function (v) { return bare(v.sku) === c || (v.barcode && bare(v.barcode) === c); });
  }
  function stockText(v) {
    if (v.stock == null) return v.backorder ? 'Chưa nhập tồn kho' : 'Hết hàng';
    if (v.stock > 0) return 'Còn ' + v.stock;
    return v.backorder ? 'Hết hàng, vẫn nhận đặt' : 'Hết hàng';
  }
  function maxQty(v) { return v.backorder ? 999 : Math.min(999, Math.max(v.stock || 0, 0)); }
  function short(l) { return !l.v.backorder && l.qty > maxQty(l.v); }

  // ── Kiểm tra trước khi tạo ──
  /** Chưa nhập gì thì khoá nút; đã nhập dở thì cho bấm để chỉ ra chỗ còn thiếu. Vượt tồn kho thì khoá. */
  function lockSubmit() {
    var blank = !cart.length && (data.dealer ? !fld.dealer_id.value : !fld.name.value.trim() && !fld.phone.value.trim());
    submit.disabled = sending || blank || cart.some(short);
  }
  function fieldErr(input, message) {
    var label = input.closest('label'), note = label.querySelector('.field-err');
    input.classList.toggle('bad', !!message);
    if (!message) { if (note) note.remove(); return; }
    if (!note) label.appendChild(note = el('small', 'field-err'));
    note.textContent = message;
  }
  function phoneOk(s) {
    s = s.replace(/[\s.\-()]/g, '').replace(/^\+84/, '0');
    if (s.length === 11 && s.indexOf('84') === 0) s = '0' + s.slice(2);
    return /^0[35789]\d{8}$/.test(s);
  }
  /** Đánh dấu chỗ thiếu ngay tại ô; trả về ô đầu tiên còn lỗi. */
  function check() {
    var picked = !data.dealer || !!fld.dealer_id.value;
    if (data.dealer) fieldErr($('on-dealer'), picked ? '' : 'Vui lòng chọn đại lý.');
    // Chưa chọn đại lý thì người liên hệ và số điện thoại sẽ được điền sẵn, chưa cần báo
    fieldErr(fld.name, !picked || fld.name.value.trim() ? '' : data.dealer ? 'Vui lòng nhập người liên hệ.' : 'Vui lòng nhập họ và tên.');
    var phone = fld.phone.value.trim();
    fieldErr(fld.phone, !picked || phoneOk(phone) ? '' : phone ? 'Số điện thoại chưa đúng.' : 'Vui lòng nhập số điện thoại.');
    var empty = $('on-empty');
    empty.classList.toggle('bad', !cart.length);
    empty.textContent = cart.length ? emptyText : emptyText + ' Cần ít nhất một sản phẩm.';
    return form.querySelector('.bad:not(#on-empty)') || (cart.length ? null : search);
  }
  var emptyText = $('on-empty').textContent;
  data.variants.forEach(function (v) { v.key = plain(v.name + ' ' + v.sku + ' ' + (v.barcode || '')); });

  function call(url, body) {
    return fetch(url, { method: body ? 'POST' : 'GET', body: body, credentials: 'same-origin' }).then(function (r) {
      if (r.redirected) throw new Error('Phiên làm việc đã hết hạn, vui lòng đăng nhập lại');
      return r.json().catch(function () { throw new Error('Không thực hiện được, vui lòng tải lại trang'); }).then(function (j) {
        if (!r.ok) throw new Error((j.error && j.error.message) || 'Lỗi hệ thống, vui lòng thử lại');
        return j.data;
      });
    }, function () { throw new Error('Mất kết nối mạng, vui lòng thử lại'); });
  }

  function chosenDealer() { return data.dealer ? data.dealers.find(function (d) { return d.id === fld.dealer_id.value; }) : null; }
  /** Danh sách gợi ý dưới một ô: mũi tên để di chuyển, Escape để đóng. */
  function listKeys(list, input, close) {
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') close();
      var first = e.key === 'ArrowDown' && !list.hidden && list.parentNode.contains(input) && list.querySelector('button');
      if (first) { e.preventDefault(); first.focus(); }
    });
    list.addEventListener('keydown', function (e) {
      if (!list.parentNode.contains(input)) return;
      var at = document.activeElement, to = e.key === 'ArrowDown' ? at.nextElementSibling : e.key === 'ArrowUp' ? at.previousElementSibling || input : null;
      if (to) { e.preventDefault(); to.focus(); }
      if (e.key === 'Escape') { input.focus(); close(); }
    });
  }

  // ── Chọn sản phẩm ──
  function renderResults() {
    var words = plain(search.value.trim()).split(/\s+/).filter(Boolean);
    results.textContent = '';
    results.hidden = !words.length && document.activeElement !== search;
    if (results.hidden) return;
    var found = data.variants.filter(function (v) { return words.every(function (w) { return v.key.indexOf(w) >= 0; }); });
    if (!found.length) results.appendChild(el('p', 'muted', 'Không tìm thấy sản phẩm.'));
    found.slice(0, 30).forEach(function (v) {
      var b = el('button'); b.type = 'button';
      var left = el('span', '', v.name); left.appendChild(el('small', '', v.sku + ' · ' + stockText(v)));
      b.appendChild(left); b.appendChild(el('b', '', v.price ? vnd(v.price) : 'Chưa có giá'));
      b.disabled = !v.price || maxQty(v) < 1;
      b.addEventListener('click', function () { add(v); });
      results.appendChild(b);
    });
    if (found.length > 30) results.appendChild(el('p', 'muted', 'Còn ' + (found.length - 30) + ' sản phẩm khác, gõ thêm để lọc.'));
  }
  /** Lời báo ngay dưới một ô; kind là 'fine' hoặc 'bad'. */
  function say(id, message, kind) { var n = $(id); n.textContent = message || ''; n.className = 'on-note' + (message && kind ? ' ' + kind : ''); }
  function why(v) { return v.price ? 'đã hết hàng trong kho' : 'chưa có giá bán'; }
  /** Nút Thêm sản phẩm: còn đúng một sản phẩm khớp thì thêm luôn, còn lại thì nói rõ phải làm gì. */
  function addTyped() {
    var text = search.value.trim();
    search.focus(); renderResults();
    if (!data.variants.length) return say('on-add-note', 'Cửa hàng chưa có sản phẩm nào đang bán.', 'bad');
    if (!text) return say('on-add-note', 'Chọn sản phẩm trong danh sách bên dưới, hoặc gõ tên, mã để tìm.');
    var words = plain(text).split(/\s+/).filter(Boolean), exact = byCode(text);
    var found = exact ? [exact] : data.variants.filter(function (v) { return words.every(function (w) { return v.key.indexOf(w) >= 0; }); });
    if (!found.length) return say('on-add-note', 'Không tìm thấy sản phẩm nào khớp “' + text + '”.', 'bad');
    if (found.length > 1) return say('on-add-note', 'Có ' + found.length + ' sản phẩm khớp, chọn một sản phẩm bên dưới.');
    if (!found[0].price || maxQty(found[0]) < 1) return say('on-add-note', found[0].name + ': ' + why(found[0]) + ' nên chưa thêm được.', 'bad');
    add(found[0]);
  }
  function add(v) {
    var line = cart.find(function (l) { return l.v === v; });
    if (line) line.qty = Math.max(line.qty, Math.min(line.qty + 1, maxQty(v))); else cart.push(line = { v: v, qty: 1, kind: 'amount', discount: '', note: '' });
    search.value = ''; results.hidden = true;
    renderCart(); say('on-add-note', 'Đã thêm ' + v.name + ', số lượng ' + line.qty + '.', 'fine');
    return line;
  }
  $('on-scan').addEventListener('click', function () {
    window.openScanner(function (code) {
      var v = byCode(code);
      if (!v) return { ok: false, text: 'Chưa có sản phẩm mang mã ' + code + '. Thêm mã vạch ở trang sản phẩm.' };
      if (!v.price) return { ok: false, text: v.name + ': chưa có giá' };
      if (maxQty(v) < 1) return { ok: false, text: v.name + ': hết hàng' };
      var had = cart.find(function (l) { return l.v === v; });
      if (had && had.qty >= maxQty(v)) return { ok: false, text: v.name + ': chỉ còn ' + maxQty(v) };
      return { ok: true, text: v.name + ' × ' + add(v).qty };
    });
  });
  $('on-add').addEventListener('click', function (e) { e.stopPropagation(); addTyped(); });
  search.addEventListener('input', function () { say('on-add-note', ''); renderResults(); });
  search.addEventListener('focus', renderResults);
  search.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') results.hidden = true;
    if (e.key === 'Enter') { e.preventDefault(); // Máy quét cầm tay gõ mã rồi Enter: trùng SKU hoặc mã vạch thì thêm đúng sản phẩm đó
      if (!search.value.trim()) return;
      var exact = byCode(search.value);
      if (exact) { addTyped(); return; }
      renderResults();
      var first = results.querySelector('button:not(:disabled)'); if (first) first.click(); else addTyped();
    }
  });
  document.addEventListener('click', function (e) { if (e.target !== search && !results.contains(e.target)) results.hidden = true; });

  function renderCart() {
    linesEl.textContent = '';
    $('on-empty').hidden = cart.length > 0; $('on-cols').hidden = !cart.length;
    cart.forEach(function (l) {
      var row = el('div', 'on-line');
      var name = el('span', '', l.v.name); var info = el('small');
      var price = el('span', 'on-price'), sum = el('b'), warn = el('p', 'on-short');
      function total() {
        sum.textContent = '';
        info.textContent = 'Mã: ' + l.v.sku + ' · ' + stockText(l.v);
        price.textContent = vnd(base(l) - off(l));
        if (off(l)) price.insertBefore(el('s', '', vnd(base(l))), price.firstChild);
        sum.appendChild(document.createTextNode(vnd((base(l) - off(l)) * l.qty)));
        row.classList.toggle('short', short(l)); warn.hidden = !short(l);
        warn.textContent = short(l) ? 'Kho chỉ còn ' + maxQty(l.v) + ', thiếu ' + (l.qty - maxQty(l.v)) + '. Giảm số lượng để tạo được đơn.' : '';
      }
      var q = el('span', 'on-qty');
      var minus = el('button', 'btn', '−'), input = el('input'), plus = el('button', 'btn', '+');
      minus.type = plus.type = 'button'; minus.setAttribute('aria-label', 'Bớt một'); plus.setAttribute('aria-label', 'Thêm một');
      input.inputMode = 'numeric'; input.value = l.qty; input.setAttribute('aria-label', 'Số lượng ' + l.v.name);
      function set(n) { l.qty = Math.max(1, Math.min(999, Math.floor(n) || 1)); input.value = l.qty; total(); sync(); }
      minus.addEventListener('click', function () { set(l.qty - 1); });
      plus.addEventListener('click', function () { set(l.qty + 1); });
      input.addEventListener('change', function () { set(Number(input.value)); });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
      q.appendChild(minus); q.appendChild(input); q.appendChild(plus);
      var extra = el('span', 'on-extra');
      var disc = el('input'), kind = el('select'), note = el('input');
      disc.inputMode = 'decimal'; disc.maxLength = 13; disc.placeholder = 'Giảm giá'; disc.value = l.discount; disc.setAttribute('aria-label', 'Giảm giá mỗi sản phẩm ' + l.v.name);
      [['amount', 'đ'], ['percent', '%']].forEach(function (o) { var x = el('option', '', o[1]); x.value = o[0]; kind.appendChild(x); });
      kind.value = l.kind; kind.setAttribute('aria-label', 'Giảm theo tiền hoặc phần trăm');
      note.maxLength = 200; note.placeholder = 'Ghi chú'; note.value = l.note; note.setAttribute('aria-label', 'Ghi chú cho ' + l.v.name);
      // Chỉ chấm hàng nghìn khi giảm theo tiền; phần trăm có thể là số lẻ như 7,5
      function discMode() { disc.toggleAttribute('data-money', l.kind === 'amount'); if (l.kind === 'amount') window.adminMoney(disc); }
      discMode();
      disc.addEventListener('input', function () { l.discount = disc.value; total(); sync(); });
      kind.addEventListener('change', function () {
        if (l.kind === 'amount') disc.value = disc.value.replace(/\./g, '');
        l.kind = kind.value; discMode(); l.discount = disc.value; total(); sync(); });
      note.addEventListener('input', function () { l.note = note.value; writeItems(); });
      [disc, note].forEach(function (i) { i.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } }); });
      l.refresh = total; total();
      var del = el('button', 'on-del'); del.type = 'button';
      del.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.66602 4.66667H13.3327M3.99935 4.66667L4.66602 14H11.3327L11.9993 4.66667M6.66602 2.66667H9.33268"/></svg>'; del.setAttribute('aria-label', 'Xoá ' + l.v.name);
      del.addEventListener('click', function () { cart.splice(cart.indexOf(l), 1); say('on-add-note', ''); renderCart(); });
      [disc, kind, note].forEach(function (n) { extra.appendChild(n); });
      name.appendChild(info);
      [name, q, price, sum, del, extra, warn].forEach(function (n) { row.appendChild(n); });
      linesEl.appendChild(row);
    });
    sync();
  }

  // ── Tính giá ──
  function writeItems() { fld.items.value = JSON.stringify(cart.map(function (l) { return { id: l.v.id, qty: l.qty, discountKind: l.kind, discount: l.discount, note: l.note }; })); }
  /** Cột tóm tắt bên phải luôn khớp với biểu mẫu. */
  function summary() {
    var pick = chosenDealer(), way = form.querySelector('[name=payment]:checked + span');
    $('on-who').textContent = data.dealer ? (pick ? pick.label : '—') : fld.name.value.trim() || '—';
    $('on-count').textContent = cart.reduce(function (n, l) { return n + l.qty; }, 0) + ' sản phẩm';
    $('on-pay').textContent = way ? way.textContent : '';
    lockSubmit(); if (tried) check();
  }
  function sync() {
    writeItems(); summary();
    clearTimeout(timer); timer = setTimeout(quote, 250);
  }
  function row(label, value, cls) { var d = el('div', cls); d.appendChild(el('span', '', label)); d.appendChild(el('span', '', value)); totals.appendChild(d); }
  function quote() {
    var seq = ++quoteSeq;
    var code = fld.couponCode.value.trim();
    if (!code) say('on-coupon-note', '');
    if (!cart.length || (data.dealer && !fld.dealer_id.value)) { if (code) checkCode(seq); totals.textContent = ''; errEl.textContent = ''; if (!cart.length) row('Tổng cộng', '0đ', 'sum'); return; }
    call(BASE + '/tinh-gia', new FormData(form)).then(function (q) {
      if (seq !== quoteSeq) return;
      q.lines.forEach(function (s) { var l = cart.find(function (x) { return x.v.id === s.id; }); if (l) { l.list = s.unitPrice + s.unitDiscount; l.refresh(); } });
      totals.textContent = ''; errEl.textContent = '';
      var needProvince = fld.delivery.value !== 'pickup' && !fld.provinceCode.value && !fld.shipping_fee.value.trim() && q.shippingFee > 0;
      row('Tạm tính', vnd(q.subtotal));
      if (q.groupDiscount) row('Chiết khấu nhóm', '−' + vnd(q.groupDiscount));
      if (q.discount - q.groupDiscount > 0) row('Mã giảm giá', '−' + vnd(q.discount - q.groupDiscount));
      row('Phí giao hàng', needProvince ? 'Chọn tỉnh/thành' : q.shippingFee ? vnd(q.shippingFee) : 'Miễn phí');
      row(needProvince ? 'Tổng (chưa gồm phí giao)' : 'Tổng cộng', vnd(q.total - (needProvince ? q.shippingFee : 0)), 'sum');
      if (q.coupon) say('on-coupon-note', q.coupon.applied ? 'Đã áp dụng mã ' + q.coupon.code + (q.discount - q.groupDiscount > 0 ? ', giảm ' + vnd(q.discount - q.groupDiscount) + '.' : '.') : q.coupon.message, q.coupon.applied ? 'fine' : 'bad');
    }).catch(function (e) { if (seq === quoteSeq) { say('on-coupon-note', ''); totals.textContent = ''; errEl.textContent = e.message; } });
  }

  /** Chưa có sản phẩm thì chưa tính giá được, nhưng vẫn báo ngay mã có dùng được không. */
  function checkCode(seq) {
    say('on-coupon-note', 'Đang kiểm tra mã…');
    call(BASE + '/kiem-ma', new FormData(form)).then(function (r) { if (seq === quoteSeq) say('on-coupon-note', r.message, r.ok ? 'fine' : 'bad'); }, function (e) { if (seq === quoteSeq) say('on-coupon-note', e.message, 'bad'); });
  }
  function applyCode() {
    if (!fld.couponCode.value.trim()) { say('on-coupon-note', 'Nhập mã giảm giá trước.', 'bad'); fld.couponCode.focus(); return; }
    say('on-coupon-note', 'Đang kiểm tra mã…'); sync();
  }
  $('on-coupon').addEventListener('click', applyCode);
  fld.couponCode.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); applyCode(); } });
  fld.couponCode.addEventListener('input', function () { say('on-coupon-note', ''); });

  // ── Đại lý ──
  var profile = null, other = null; // hồ sơ của đại lý đang chọn; địa chỉ khác đã nhập cho đơn này
  var ADDRESS = ['provinceCode', 'ward', 'street'];
  function setAddress(a) { ADDRESS.forEach(function (k) { fld[k].value = (a && a[k]) || ''; }); }
  function getAddress() { var a = {}; ADDRESS.forEach(function (k) { a[k] = fld[k].value; }); return a; }
  /** Hiện địa chỉ đã đăng ký. Chỉ mở các ô nhập khi địa chỉ đó thiếu phần mà đơn hàng bắt buộc có. */
  function showRegistered() {
    var box = $('on-registered'), reg = profile && profile.registered, mine = fld.delivery.value === 'dealer';
    var missing = reg ? [['provinceCode', 'tỉnh/thành'], ['ward', 'phường/xã'], ['street', 'số nhà, tên đường']].filter(function (x) { return !reg[x[0]]; }) : [];
    box.textContent = '';
    box.hidden = !mine && !(profile && !reg);
    $('on-address-fields').hidden = mine && !missing.length;
    if (!profile) box.textContent = 'Chọn đại lý để lấy địa chỉ đã đăng ký.';
    else if (reg) {
      box.textContent = reg.text;
      if (missing.length) box.appendChild(el('small', '', 'Chưa nhận ra ' + missing.map(function (x) { return x[1]; }).join(' và ') + ' trong địa chỉ này. Kiểm tra và điền thêm bên dưới.'));
    } else box.textContent = 'Đại lý chưa có địa chỉ đăng ký.' + (profile.last ? ' Bên dưới là địa chỉ của đơn gần nhất.' : ' Nhập địa chỉ giao cho đơn này.');
    if (profile && data.canEditDealer && (!reg || missing.length)) {
      var a = el('a', '', 'Sửa hồ sơ đại lý'); a.href = '/quan-tri/dai-ly?q=' + encodeURIComponent(profile.email); a.target = '_blank';
      box.appendChild(document.createTextNode(' ')); box.appendChild(a);
    }
  }
  if (data.dealer) {
    // Một ô vừa tìm vừa chọn: bấm vào thì hiện danh sách, gõ để lọc; chọn xong ô đổi thành thẻ đại lý kèm nút đổi
    var find = $('on-dealer'), found = $('on-dealers'), box = $('on-dealer-box');
    data.dealers.forEach(function (d) { d.key = plain(d.label + ' ' + d.email + ' ' + d.phone); });
    var closeDealers = function () {
      var d = chosenDealer();
      found.hidden = true; find.value = '';
      $('on-dealer-find').hidden = !!d; $('on-chosen').hidden = !d;
      if (!d) return;
      var text = $('on-chosen').firstChild; text.textContent = d.label;
      text.appendChild(el('small', '', dealerSub(d)));
    };
    var dealerSub = function (d) { return [d.phone, d.email].filter(Boolean).join(' · '); };
    var showDealers = function () {
      var words = plain(find.value.trim()).split(/\s+/).filter(Boolean);
      found.textContent = ''; found.hidden = false;
      var hit = data.dealers.filter(function (d) { return words.every(function (w) { return d.key.indexOf(w) >= 0; }); });
      if (!hit.length) found.appendChild(el('p', 'muted', 'Không tìm thấy đại lý.'));
      hit.slice(0, 30).forEach(function (d) {
        var b = el('button'), left = el('span', '', d.label); b.type = 'button';
        left.appendChild(el('small', '', dealerSub(d))); b.appendChild(left);
        b.addEventListener('click', function () {
          var same = fld.dealer_id.value === d.id;
          fld.dealer_id.value = d.id; closeDealers(); $('on-change').focus({ preventScroll: true });
          if (!same) fld.dealer_id.dispatchEvent(new Event('change', { bubbles: true })); // chọn lại đúng đại lý đó thì giữ những gì đã sửa
        });
        found.appendChild(b);
      });
      if (hit.length > 30) found.appendChild(el('p', 'muted', 'Còn ' + (hit.length - 30) + ' đại lý khác, gõ thêm để lọc.'));
    };
    find.addEventListener('input', showDealers);
    find.addEventListener('focus', showDealers);
    find.addEventListener('click', function () { if (found.hidden) showDealers(); });
    find.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      var first = find.value.trim() && !found.hidden && found.querySelector('button'); if (first) first.click();
    });
    listKeys(found, find, closeDealers);
    $('on-change').addEventListener('click', function () { $('on-chosen').hidden = true; $('on-dealer-find').hidden = false; find.focus(); });
    document.addEventListener('click', function (e) { if (!found.hidden && !e.composedPath().includes(box)) closeDealers(); });
    form.addEventListener('focusin', function (e) { if (!found.hidden && !box.contains(e.target)) closeDealers(); });
    var was = fld.delivery.value;
    form.addEventListener('change', function (e) {
      if (e.target.name !== 'delivery') return;
      if (was === 'ship') other = getAddress();
      was = fld.delivery.value;
      if (was === 'dealer') setAddress(profile && profile.registered);
      if (was === 'ship') setAddress(other);
      showRegistered();
    });
    fld.dealer_id.addEventListener('change', function () {
      var id = fld.dealer_id.value, terms = $('on-terms'), credit = $('on-credit'), mineRadio = form.querySelector('[name=delivery][value=dealer]');
      terms.textContent = ''; credit.hidden = true;
      if (fld.payment.value === 'credit') fld.payment.value = 'cod';
      // Xoá thông tin của đại lý trước để không giao nhầm địa chỉ
      profile = other = null; mineRadio.disabled = false;
      if (fld.delivery.value !== 'pickup') fld.delivery.value = was = 'dealer';
      setAddress(null);
      ['name', 'phone', 'inv_company', 'inv_tax', 'inv_address'].forEach(function (k) { fld[k].value = ''; });
      showRegistered();
      sync();
      if (!id) return;
      call(BASE + '/dai-ly/' + encodeURIComponent(id)).then(function (d) {
        if (fld.dealer_id.value !== id) return;
        var p = profile = d.prefill, reg = p.registered;
        [['name', p.name], ['phone', p.phone], ['inv_company', p.companyName], ['inv_tax', p.taxCode], ['inv_address', reg && reg.text]].forEach(function (x) { if (x[1] && !fld[x[0]].value) fld[x[0]].value = x[1]; });
        if (!reg) {
          mineRadio.disabled = true; other = p.last;
          if (fld.delivery.value === 'dealer') { fld.delivery.value = was = 'ship'; setAddress(other); }
        } else if (fld.delivery.value === 'dealer') setAddress(reg);
        showRegistered();
        terms.textContent = d.group ? 'Nhóm ' + d.group.name + (d.group.discount ? ', chiết khấu ' + d.group.discount + '%' : '') : 'Chưa thuộc nhóm nào, không có chiết khấu và công nợ.';
        if (d.credit) {
          credit.hidden = false;
          credit.querySelector('span').textContent = 'Ghi công nợ ' + d.credit.days + ' ngày' + (d.credit.mode === 'monthly' ? ' (chốt tháng)' : '') + (d.credit.remaining != null ? ', hạn mức còn ' + vnd(d.credit.remaining) : '');
        }
        sync();
      }).catch(function (e) { if (fld.dealer_id.value === id) errEl.textContent = e.message; });
    });
  }

  // ── Khách lẻ đã có: gõ ở ô tên hoặc số điện thoại thì gợi ý ──
  if ($('on-customers')) (function () {
    var list = $('on-customers'), picked = $('on-picked'), wait = 0, seq = 0, last = null; // last: khách vừa chọn
    var inputs = [fld.name, fld.phone];
    function hide() { clearTimeout(wait); seq++; list.hidden = true; }
    function place(a) {
      var p = a && [].find.call(fld.provinceCode.options, function (o) { return a.provinceCode && o.value === a.provinceCode; });
      return a ? [a.street, a.ward, p && p.textContent].filter(Boolean).join(', ') : '';
    }
    /** Bỏ email và địa chỉ đã điền theo khách chọn trước, để không gửi nhầm người. Giữ những gì nhân viên tự nhập. */
    function forget() {
      if (!last) return;
      if (fld.email.value === last.email) fld.email.value = '';
      if (last.address && ADDRESS.every(function (k) { return fld[k].value === (last.address[k] || ''); })) setAddress(null);
      last = null; picked.hidden = true;
    }
    function pick(c) {
      hide(); forget();
      fld.name.value = c.name; fld.phone.value = c.phone; fld.email.value = c.email;
      if (c.address) setAddress(c.address);
      last = c;
      picked.hidden = false;
      picked.textContent = c.address ? 'Đã điền thông tin và địa chỉ giao: ' + place(c.address) + '.' : 'Đã điền thông tin khách. Khách này chưa có địa chỉ đã lưu.';
      sync();
      if (!c.phone) fld.phone.focus();
      else if (matchMedia('(hover:hover)').matches) { search.focus({ preventScroll: true }); results.hidden = true; } // điện thoại: không bật bàn phím
    }
    function show(customers) {
      list.textContent = ''; list.hidden = !customers.length;
      customers.forEach(function (c) {
        var b = el('button'), left = el('span', '', c.name || c.email), at = place(c.address); b.type = 'button';
        left.appendChild(el('small', '', [c.phone || 'Chưa có số điện thoại', c.email].filter(Boolean).join(' · ')));
        if (at) left.appendChild(el('small', '', at));
        b.appendChild(left); b.appendChild(el('small', 'on-times', c.orders ? c.orders + ' đơn' : 'Có tài khoản'));
        b.addEventListener('click', function () { pick(c); });
        list.appendChild(b);
      });
    }
    inputs.forEach(function (input) {
      input.addEventListener('input', function () {
        hide();
        var q = input.value.trim(), mine = seq;
        // Đổi số điện thoại hoặc xoá tên để gõ lại là sang khách khác; chỉ sửa chính tả tên thì vẫn là khách đó
        if (last && (input === fld.phone ? last.phone && q.replace(/\D/g, '') !== last.phone : q.length < 2)) {
          if (input === fld.name && fld.phone.value === last.phone) fld.phone.value = '';
          forget(); sync();
        }
        if (q.length < 2) return;
        wait = setTimeout(function () {
          call(BASE + '/khach?q=' + encodeURIComponent(q)).then(function (customers) {
            if (mine !== seq || document.activeElement !== input) return;
            input.closest('.on-sug').appendChild(list); show(customers);
          }, function () { /* gợi ý lỗi thì vẫn nhập tay được */ });
        }, 250);
      });
      listKeys(list, input, hide);
    });
    document.addEventListener('click', function (e) { if (!list.contains(e.target) && inputs.indexOf(e.target) < 0) hide(); });
    form.addEventListener('focusin', function (e) { if (!list.hidden && !list.parentNode.contains(e.target)) hide(); });
  })();

  // ── Ô phụ thuộc và gửi đơn ──
  form.addEventListener('input', summary);
  form.addEventListener('change', function (e) {
    summary();
    $('on-address').hidden = fld.delivery.value === 'pickup';
    $('on-invoice').hidden = !fld.invoice.checked;
    if (['delivery', 'provinceCode', 'shipping_fee', 'couponCode', 'phone'].indexOf(e.target.name) >= 0) sync();
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (sending || cart.some(short)) return;
    tried = true;
    var wrong = check();
    if (wrong) { wrong.scrollIntoView({ block: 'center' }); wrong.focus({ preventScroll: true }); return; }
    sending = true; submit.disabled = true; submit.textContent = 'Đang tạo đơn…'; errEl.textContent = '';
    clearTimeout(timer); quoteSeq++;
    call(BASE, new FormData(form)).then(function (o) { location.href = o.url; }, function (err) {
      sending = false; submit.textContent = submitText; lockSubmit();
      quoteSeq++; errEl.textContent = err.message;
    });
  });
  renderCart();
})();
