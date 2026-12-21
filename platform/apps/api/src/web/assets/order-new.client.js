// Trang tạo đơn trong quản trị: chọn hàng, tính giá theo máy chủ, gửi đơn. Giá trên máy chủ luôn là giá cuối cùng.
(function () {
  var form = document.getElementById('on-form');
  if (!form) return;
  var data = JSON.parse(document.getElementById('on-data').textContent);
  var BASE = '/quan-tri/don-hang/tao';
  var $ = function (id) { return document.getElementById(id); };
  var fld = form.elements;
  var search = $('on-search'), results = $('on-results'), linesEl = $('on-lines'), errEl = $('on-error'), totals = $('on-totals'), submit = $('on-submit');
  var cart = []; // [{ v, qty }]
  var quoteSeq = 0, timer = 0, sending = false;

  function vnd(n) { return new Intl.NumberFormat('vi-VN').format(n) + 'đ'; }
  function plain(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase(); }
  function price(v) { return data.dealer && v.dealer ? v.dealer : v.retail; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function stockText(v) {
    if (v.stock == null) return v.backorder ? 'Chưa nhập tồn kho' : 'Hết hàng';
    if (v.stock > 0) return 'Còn ' + v.stock;
    return v.backorder ? 'Hết hàng, vẫn nhận đặt' : 'Hết hàng';
  }
  function maxQty(v) { return v.backorder ? 999 : Math.min(999, Math.max(v.stock || 0, 0)); }
  data.variants.forEach(function (v) { v.key = plain(v.name + ' ' + v.sku); });

  function call(url, body) {
    return fetch(url, { method: body ? 'POST' : 'GET', body: body, credentials: 'same-origin' }).then(function (r) {
      if (r.redirected) throw new Error('Phiên làm việc đã hết hạn, vui lòng đăng nhập lại');
      return r.json().catch(function () { throw new Error('Không thực hiện được, vui lòng tải lại trang'); }).then(function (j) {
        if (!r.ok) throw new Error((j.error && j.error.message) || 'Lỗi hệ thống, vui lòng thử lại');
        return j.data;
      });
    }, function () { throw new Error('Mất kết nối mạng, vui lòng thử lại'); });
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
      b.appendChild(left); b.appendChild(el('b', '', price(v) ? vnd(price(v)) : 'Chưa có giá'));
      b.disabled = !price(v) || maxQty(v) < 1;
      b.addEventListener('click', function () { add(v); });
      results.appendChild(b);
    });
    if (found.length > 30) results.appendChild(el('p', 'muted', 'Còn ' + (found.length - 30) + ' sản phẩm khác, gõ thêm để lọc.'));
  }
  function add(v) {
    var line = cart.find(function (l) { return l.v === v; });
    if (line) line.qty = Math.min(line.qty + 1, maxQty(v)); else cart.push({ v: v, qty: 1 });
    search.value = ''; results.hidden = true;
    renderCart();
  }
  search.addEventListener('input', renderResults);
  search.addEventListener('focus', renderResults);
  search.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') results.hidden = true;
    if (e.key === 'Enter') { e.preventDefault(); var first = results.querySelector('button:not(:disabled)'); if (first && search.value.trim()) first.click(); }
  });
  document.addEventListener('click', function (e) { if (e.target !== search && !results.contains(e.target)) results.hidden = true; });

  function renderCart() {
    linesEl.textContent = '';
    $('on-empty').hidden = cart.length > 0;
    cart.forEach(function (l) {
      var row = el('div', 'on-line');
      var name = el('span', '', l.v.name); name.appendChild(el('small', '', l.v.sku + ' · ' + vnd(price(l.v)) + ' · ' + stockText(l.v)));
      var sum = el('b', '', vnd(price(l.v) * l.qty));
      var q = el('span', 'on-qty');
      var minus = el('button', 'btn', '−'), input = el('input'), plus = el('button', 'btn', '+');
      minus.type = plus.type = 'button'; minus.setAttribute('aria-label', 'Bớt một'); plus.setAttribute('aria-label', 'Thêm một');
      input.inputMode = 'numeric'; input.value = l.qty; input.setAttribute('aria-label', 'Số lượng ' + l.v.name);
      function set(n) { l.qty = Math.max(1, Math.min(maxQty(l.v), Math.floor(n) || 1)); input.value = l.qty; sum.textContent = vnd(price(l.v) * l.qty); sync(); }
      minus.addEventListener('click', function () { set(l.qty - 1); });
      plus.addEventListener('click', function () { set(l.qty + 1); });
      input.addEventListener('change', function () { set(Number(input.value)); });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
      q.appendChild(minus); q.appendChild(input); q.appendChild(plus);
      var del = el('button', 'on-del', 'Xoá'); del.type = 'button';
      del.addEventListener('click', function () { cart.splice(cart.indexOf(l), 1); renderCart(); });
      [name, sum, q, del].forEach(function (n) { row.appendChild(n); });
      linesEl.appendChild(row);
    });
    sync();
  }

  // ── Tính giá ──
  function sync() {
    fld.items.value = JSON.stringify(cart.map(function (l) { return { id: l.v.id, qty: l.qty }; }));
    clearTimeout(timer); timer = setTimeout(quote, 250);
  }
  function row(label, value, cls) { var d = el('div', cls); d.appendChild(el('span', '', label)); d.appendChild(el('span', '', value)); totals.appendChild(d); }
  function quote() {
    var seq = ++quoteSeq;
    if (!cart.length || (data.dealer && !fld.dealer_id.value)) { totals.textContent = ''; errEl.textContent = ''; return; }
    call(BASE + '/tinh-gia', new FormData(form)).then(function (q) {
      if (seq !== quoteSeq) return;
      totals.textContent = ''; errEl.textContent = '';
      var needProvince = fld.delivery.value !== 'pickup' && !fld.provinceCode.value && !fld.shipping_fee.value.trim() && q.shippingFee > 0;
      row('Tạm tính', vnd(q.subtotal));
      if (q.groupDiscount) row('Chiết khấu nhóm', '−' + vnd(q.groupDiscount));
      if (q.discount - q.groupDiscount > 0) row('Mã giảm giá', '−' + vnd(q.discount - q.groupDiscount));
      row('Phí giao hàng', needProvince ? 'Chọn tỉnh/thành' : q.shippingFee ? vnd(q.shippingFee) : 'Miễn phí');
      row(needProvince ? 'Tổng (chưa gồm phí giao)' : 'Tổng cộng', vnd(q.total - (needProvince ? q.shippingFee : 0)), 'sum');
      if (q.coupon && !q.coupon.applied) errEl.textContent = q.coupon.message;
    }).catch(function (e) { if (seq === quoteSeq) { totals.textContent = ''; errEl.textContent = e.message; } });
  }

  // ── Đại lý ──
  if (data.dealer) fld.dealer_id.addEventListener('change', function () {
    var id = fld.dealer_id.value, terms = $('on-terms'), credit = $('on-credit');
    terms.textContent = ''; credit.hidden = true;
    if (fld.payment.value === 'credit') fld.payment.value = 'cod';
    // Xoá thông tin của đại lý trước để không giao nhầm địa chỉ
    ['name', 'phone', 'provinceCode', 'ward', 'street', 'inv_company', 'inv_tax', 'inv_address'].forEach(function (k) { fld[k].value = ''; });
    sync();
    if (!id) return;
    call(BASE + '/dai-ly/' + encodeURIComponent(id)).then(function (d) {
      if (fld.dealer_id.value !== id) return;
      var p = d.prefill;
      [['name', p.name], ['phone', p.phone], ['provinceCode', p.provinceCode], ['ward', p.ward], ['street', p.street], ['inv_company', p.companyName], ['inv_tax', p.taxCode]].forEach(function (x) { if (x[1] && !fld[x[0]].value) fld[x[0]].value = x[1]; });
      terms.textContent = d.group ? 'Nhóm ' + d.group.name + (d.group.discount ? ', chiết khấu ' + d.group.discount + '%' : '') : 'Chưa thuộc nhóm nào, không có chiết khấu và công nợ.';
      if (d.credit) {
        credit.hidden = false;
        credit.querySelector('span').textContent = 'Ghi công nợ ' + d.credit.days + ' ngày' + (d.credit.mode === 'monthly' ? ' (chốt tháng)' : '') + (d.credit.remaining != null ? ', hạn mức còn ' + vnd(d.credit.remaining) : '');
      }
      sync();
    }).catch(function (e) { errEl.textContent = e.message; });
  });

  // ── Ô phụ thuộc và gửi đơn ──
  form.addEventListener('change', function (e) {
    $('on-address').hidden = fld.delivery.value === 'pickup';
    $('on-invoice').hidden = !fld.invoice.checked;
    if (['delivery', 'provinceCode', 'shipping_fee', 'couponCode', 'phone'].indexOf(e.target.name) >= 0) sync();
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (sending) return;
    sending = true; submit.disabled = true; submit.textContent = 'Đang tạo đơn…'; errEl.textContent = '';
    clearTimeout(timer); quoteSeq++;
    call(BASE, new FormData(form)).then(function (o) { location.href = o.url; }, function (err) {
      sending = false; submit.disabled = false; submit.textContent = 'Tạo đơn';
      quoteSeq++; errEl.textContent = err.message;
    });
  });
  renderCart();
})();
