/* Toyoko Quang Phú – JavaScript nhẹ cho trang khách: giỏ hàng (lưu trên máy), ảnh, số lượng. */
(function () {
  'use strict';
  var KEY = 'toyoko_cart_v1';
  var fmt = function (n) { return n > 0 ? new Intl.NumberFormat('vi-VN').format(n) + 'đ' : 'Liên hệ'; };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  function read() { try { var v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function write(items) { localStorage.setItem(KEY, JSON.stringify(items)); renderCount(); }
  /* Số lượng tối đa một mặt hàng: khách lẻ 99; dòng đặt từ trang đại lý (dealer) 999. */
  function cap(i) { return Math.min(i.dealer ? 999 : 99, i.maxQty || 999); }
  function add(item, qty, replace) {
    var items = read();
    var found = items.find(function (i) { return i.variantId === item.variantId; });
    var max = cap({ dealer: found && found.dealer, maxQty: item.maxQty || (found && found.maxQty) });
    var next = replace ? qty : (found ? found.quantity : 0) + qty;
    if (next > max) return max < 99 ? 'Sản phẩm chỉ còn ' + max + ' trong kho. Bạn đang có ' + (found ? found.quantity : 0) + ' trong giỏ.' : 'Giỏ hàng tối đa ' + max + ' sản phẩm cho mỗi mặt hàng. Bạn đang có ' + (found ? found.quantity : 0) + ' trong giỏ.';
    if (found) { found.quantity = next; if (item.maxQty) found.maxQty = item.maxQty; }
    else items.push(Object.assign({}, item, { quantity: qty }));
    write(items);
    return '';
  }
  function renderCount() {
    var n = read().reduce(function (s, i) { return s + i.quantity; }, 0);
    document.querySelectorAll('[data-cart-count]').forEach(function (el) { el.textContent = n > 99 ? '99+' : String(n); el.hidden = n === 0; });
  }
  function toast(msg) {
    var t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2200);
  }
  function qtyError(msg) {
    var box = document.querySelector('[data-qty-error]');
    if (box) { box.textContent = msg; box.hidden = !msg; }
    if (msg) toast(msg);
  }
  /* Số lượng khách gõ: sai thì báo rõ và trả về 0 để dừng, không tự đổi ngầm thành 1.
     Trang danh sách (thêm giỏ nhanh) không có ô số lượng thì mặc định 1. */
  function qtyValue() {
    var i = document.querySelector('[data-qty-input]');
    if (!i) return 1;
    var max = parseInt(i.getAttribute('data-max-qty'), 10) || 99;
    var raw = String(i.value).trim();
    var n = /^[0-9]+$/.test(raw) ? parseInt(raw, 10) : NaN;
    if (!n || n < 1) { qtyError('Số lượng phải từ 1 trở lên.'); i.focus(); return 0; }
    if (n > max) { qtyError(max < 99 ? 'Sản phẩm chỉ còn ' + max + ' trong kho, bạn giảm số lượng giúp nhé.' : 'Số lượng tối đa là 99 cho mỗi mặt hàng.'); i.focus(); return 0; }
    qtyError('');
    return n;
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-add-to-cart],[data-buy-now],[data-qty-inc],[data-qty-dec],[data-gallery-thumb],[data-cart-remove],[data-cart-inc],[data-cart-dec]');
    if (!t) return;
    if (t.hasAttribute('data-add-to-cart') || t.hasAttribute('data-buy-now')) {
      // Nút trên thẻ sản phẩm luôn mua 1, không lấy ô số lượng của trang chi tiết.
      var qty = t.closest('.card') ? 1 : qtyValue(); if (!qty) return;
      var err = add(JSON.parse(t.getAttribute(t.hasAttribute('data-buy-now') ? 'data-buy-now' : 'data-add-to-cart')), qty, t.hasAttribute('data-buy-now'));
      if (err) { if (t.closest('.card')) toast(err); else qtyError(err); return; }
      if (t.hasAttribute('data-buy-now')) location.href = '/thanh-toan';
      else toast('Đã thêm vào giỏ hàng');
    }
    else if (t.hasAttribute('data-qty-inc') || t.hasAttribute('data-qty-dec')) {
      var input = document.querySelector('[data-qty-input]');
      var max = parseInt(input.getAttribute('data-max-qty'), 10) || 99;
      var cur = parseInt(input.value, 10);
      if (!cur || cur < 1) cur = 1;
      var nextQty = cur + (t.hasAttribute('data-qty-inc') ? 1 : -1);
      if (nextQty > max) { qtyError(max < 99 ? 'Sản phẩm chỉ còn ' + max + ' trong kho.' : 'Số lượng tối đa là 99 cho mỗi mặt hàng.'); return; }
      qtyError('');
      input.value = Math.max(1, nextQty);
    } else if (t.hasAttribute('data-gallery-thumb')) {
      var main = document.querySelector('[data-gallery-main]'); if (main) { main.src = t.getAttribute('data-gallery-thumb'); main.alt = t.getAttribute('data-gallery-alt') || main.alt; }
      document.querySelectorAll('[data-gallery-thumb]').forEach(function (b) { b.classList.toggle('on', b === t); });
    } else {
      var id = t.getAttribute('data-id'); var items = read();
      var it = items.find(function (i) { return i.variantId === id; }); if (!it) return;
      if (t.hasAttribute('data-cart-remove')) items = items.filter(function (i) { return i !== it; });
      else if (t.hasAttribute('data-cart-inc') && it.quantity >= cap(it)) { toast(cap(it) < 99 ? 'Sản phẩm chỉ còn ' + cap(it) + ' trong kho.' : 'Số lượng tối đa là ' + cap(it) + ' cho mỗi mặt hàng.'); return; }
      else it.quantity = Math.max(1, Math.min(cap(it), it.quantity + (t.hasAttribute('data-cart-inc') ? 1 : -1)));
      write(items); renderCart();
    }
  });

  /* Mặt hàng đã ngừng bán: mã biến thể → đường dẫn danh mục để tìm hàng tương tự. */
  var gone = {};
  function checkCart() {
    var items = read();
    if (!document.querySelector('[data-cart-list]') || !items.length) return;
    var ids = items.slice(0, 50).map(function (i) { return i.variantId; });
    fetch('/api/v1/cart/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: ids }) })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (r) {
        if (!r) return;
        var found = {};
        r.data.forEach(function (v) { found[v.variantId] = v; });
        gone = {};
        ids.forEach(function (id) {
          var v = found[id];
          if (!v || !v.available) gone[id] = v && v.category_slug ? '/danh-muc/' + encodeURIComponent(v.category_slug) : '/san-pham';
        });
        renderCart();
      })
      .catch(function () {});
  }

  function cartSummary(items) {
    var live = items.filter(function (i) { return !gone[i.variantId]; });
    var dead = items.length - live.length;
    document.querySelector('[data-cart-qty-sum]').textContent = live.reduce(function (s, i) { return s + i.quantity; }, 0) + ' sản phẩm';
    document.querySelector('[data-cart-subtotal]').textContent = live.length ? fmt(live.reduce(function (s, i) { return s + i.price * i.quantity; }, 0)) : '0đ';
    var warn = document.querySelector('[data-cart-warn]');
    warn.hidden = !dead; warn.textContent = dead ? dead + ' sản phẩm trong giỏ không còn bán, chưa đặt hàng được.' : '';
    document.querySelector('[data-cart-note]').hidden = !dead;
    var go = document.querySelector('[data-cart-checkout]');
    go.classList.toggle('is-disabled', !!dead);
    if (dead) { go.removeAttribute('href'); go.setAttribute('aria-disabled', 'true'); }
    else { go.setAttribute('href', '/thanh-toan'); go.removeAttribute('aria-disabled'); }
  }

  function renderCart() {
    var list = document.querySelector('[data-cart-list]'); if (!list) return;
    var skel = document.querySelector('[data-cart-skel]'); if (skel) skel.remove();
    var items = read(); var summary = document.querySelector('[data-cart-summary]');
    if (!items.length) { list.innerHTML = '<div class="empty"><p>Giỏ hàng đang trống.</p><a class="btn btn-primary" href="/san-pham">Xem sản phẩm</a></div>'; summary.hidden = true; document.querySelector('[data-cart-warn]').hidden = true; return; }
    list.innerHTML = items.map(function (i) {
      var href = '/san-pham/' + esc(i.slug) + (i.sku ? '?sku=' + encodeURIComponent(i.sku) : '');
      if (gone[i.variantId]) return '<div class="cart-item is-gone"><img src="' + esc(i.image) + '" alt="">' +
        '<div class="cart-t"><h3>' + esc(i.name) + '</h3><span class="st st-warn">Ngừng bán</span><p>Sản phẩm này không còn bán. Bỏ khỏi giỏ để đặt hàng tiếp.</p>' +
        '<div class="acts"><button type="button" class="btn btn-primary" data-cart-remove data-id="' + esc(i.variantId) + '">Bỏ khỏi giỏ</button><a class="btn btn-ghost" href="' + esc(gone[i.variantId]) + '">Xem hàng tương tự</a></div></div></div>';
      return '<div class="cart-item"><a href="' + href + '"><img src="' + esc(i.image) + '" alt=""></a>' +
        '<div class="cart-t"><h3><a href="' + href + '">' + esc(i.name) + '</a></h3><small>' + (i.sku ? 'Mã ' + esc(i.sku) + ' · ' : '') + 'Đơn giá ' + fmt(i.price) + '</small>' +
        '<button class="rm" data-cart-remove data-id="' + esc(i.variantId) + '">Xoá</button></div>' +
        '<div class="qty"><button data-cart-dec data-id="' + esc(i.variantId) + '" aria-label="Giảm">−</button><input type="number" min="1" max="' + cap(i) + '" value="' + i.quantity + '" data-cart-qty data-id="' + esc(i.variantId) + '" aria-label="Số lượng"><button data-cart-inc data-id="' + esc(i.variantId) + '" aria-label="Tăng">+</button></div><strong class="price">' + fmt(i.price * i.quantity) + '</strong></div>';
    }).join('');
    summary.hidden = false;
    cartSummary(items);
  }

  /* Gõ số lượng trực tiếp trong giỏ: sai thì báo rõ và giữ số cũ, không đổi ngầm thành 1. */
  document.addEventListener('change', function (e) {
    var input = e.target.closest ? e.target.closest('[data-cart-qty]') : null;
    if (!input) return;
    var items = read();
    var it = items.find(function (i) { return i.variantId === input.getAttribute('data-id'); });
    if (!it) return;
    var raw = String(input.value).trim();
    var n = /^[0-9]+$/.test(raw) ? parseInt(raw, 10) : NaN;
    var maxQty = cap(it);
    if (!n || n < 1 || n > maxQty) {
      toast(!n || n < 1 ? 'Số lượng phải từ 1 trở lên. Muốn bỏ mặt hàng này, bạn bấm Xoá nhé.' : maxQty < 99 ? 'Sản phẩm chỉ còn ' + maxQty + ' trong kho.' : 'Số lượng tối đa là ' + maxQty + ' cho mỗi mặt hàng.');
      input.value = it.quantity;
      return;
    }
    it.quantity = n; write(items); renderCart();
  });

  window.QPCart = { read: read, write: write };
  renderCount(); renderCart(); checkCart();
  window.addEventListener('storage', function (e) { if (e.key === KEY) { renderCount(); renderCart(); checkCart(); } });
})();

/* Thanh toán, kết quả đơn hàng và tra cứu đơn */
(function () {
  'use strict';
  var KEY = 'toyoko_cart_v1';
  var LAST = 'toyoko_last_order_v1';
  var fmt = function (n) { return new Intl.NumberFormat('vi-VN').format(n) + 'đ'; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var cart = function () { try { var v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var TK = 'toyoko_token_v1';
  var token = function () { var t = localStorage.getItem(TK) || ''; return /^[0-9a-f]{64}$/.test(t) ? t : ''; };
  function api(path, opts) {
    var tk = token();
    if (tk) { opts = Object.assign({}, opts); opts.headers = Object.assign({ authorization: 'Bearer ' + tk }, opts.headers); }
    return fetch('/api/v1' + path, opts).then(function (r) { return r.json().then(function (j) { if (!r.ok) { var er = j.error || {}, d = er.code === 'validation_error' && er.details && er.details[0]; var e = new Error((d && d.message) || er.message || 'Có lỗi xảy ra, vui lòng thử lại'); e.status = r.status; e.code = j.error && j.error.code; throw e; } return j.data; }); });
  }
  function putJson(path, body) { return api(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
  function postJson(path, body) { return api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }

  /* Đại lý đặt nhiều hơn số còn trong kho: báo thiếu và đề xuất số mua được ngay. s là {available, backorder}.
     Hàng cho đặt trước thì đại lý phải bấm đồng ý chờ (item.wait) mới đặt tiếp được. pending: chưa chọn cách xử lý. */
  function shortage(item, s) {
    if (!s || s.available == null || item.quantity <= s.available) return { pending: false, html: '' };
    var id = esc(item.variantId), n = s.available, waiting = s.backorder && item.wait === item.quantity;
    var take = '<button type="button" class="btn ' + (waiting ? 'btn-ghost' : 'btn-primary') + '" data-take="' + id + '" data-n="' + n + '">' + (n ? 'Mua ' + n : 'Bỏ khỏi đơn') + '</button>';
    if (waiting) return { pending: false, html: '<div class="short short-wait"><p>Đặt trước: ' + (n ? 'có sẵn ' + n + ', còn ' + (item.quantity - n) + ' chờ hàng về.' : item.quantity + ' chờ hàng về.') + '</p>' + take + '</div>' };
    return { pending: true, html: '<div class="short"><p><strong>Không đủ hàng.</strong> Anh chị cần ' + item.quantity + ', kho ' + (n ? 'còn ' + n + '.' : 'đã hết.') + '</p>' + take +
      (s.backorder ? '<button type="button" class="btn btn-ghost" data-wait="' + id + '">Đặt đủ ' + item.quantity + ', chờ hàng về</button>' : '') + '</div>' };
  }
  /* Bấm nút trong khung báo thiếu: sửa giỏ rồi gọi lại done(variantId, số lượng mới). */
  function onShortage(box, done) {
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-take],[data-wait]'); if (!b) return;
      var id = b.getAttribute('data-take') || b.getAttribute('data-wait'), list = cart();
      var it = list.find(function (i) { return i.variantId === id; }); if (!it) return;
      if (b.hasAttribute('data-wait')) it.wait = it.quantity;
      else { it.quantity = Number(b.getAttribute('data-n')); delete it.wait; }
      window.QPCart.write(list.filter(function (i) { return i.quantity > 0; }));
      done(id, it.quantity);
    });
  }

  /* Web tạm ngừng bán lẻ: nút đặt hàng ẩn sẵn, chỉ hiện lại cho đại lý đã đăng nhập (máy chủ cũng chặn đơn của khách lẻ). */
  var dealerOnly = $$('[data-dealer-only]');
  if (dealerOnly.length && token() && cart().length) {
    postJson('/cart/quote', { items: cart().map(function (i) { return { variantId: i.variantId, quantity: i.quantity }; }) }).then(function (q) {
      if (!q.stock) return;
      dealerOnly.forEach(function (b) { b.hidden = false; });
      $$('[data-buying-paused]').forEach(function (p) { p.hidden = true; });
    }).catch(function () {});
  }

  /* ---- Trang thanh toán ---- */
  var form = $('[data-checkout]');
  if (form) {
    var cartItems = function () { return cart().map(function (i) { return { variantId: i.variantId, quantity: i.quantity }; }); };
    var items = cartItems(), stockPending = false, isDealer = false, stockBox = $('[data-checkout-stock]');
    var errBox = $('[data-checkout-error]');
    var idemKey = (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, '');
    var coupon = '';
    var couponInvalid = false;
    var showErr = function (m) {
      errBox.textContent = m; errBox.hidden = !m;
      if (m && m.indexOf('không còn bán') >= 0) { var a = document.createElement('a'); a.href = '/gio-hang'; a.textContent = ' Mở giỏ hàng'; errBox.appendChild(a); }
    };
    var couponMsg = $('[data-coupon-msg]');
    var showCoupon = function (m, ok) {
      if (!couponMsg) return;
      couponMsg.textContent = m || '';
      couponMsg.className = 'coupon-msg ' + (ok === 'wait' ? 'wait' : ok ? 'ok' : 'err');
      couponMsg.hidden = !m;
    };
    if (!items.length) { form.hidden = true; $('[data-checkout-empty]').hidden = false; }
    else {
      var pickup = function () { var r = form.querySelector('[name=delivery]:checked'); return !!r && r.value === 'pickup'; };
      var asked = 0; // chỉ nhận câu trả lời của lần hỏi giá mới nhất
      var refresh = function () {
        var turn = ++asked;
        var body = { items: items, pickup: pickup() || undefined, provinceCode: form.provinceCode.value || undefined, couponCode: coupon || undefined };
        return postJson('/cart/quote', body).then(function (q) {
          if (turn !== asked) return;
          $('[data-checkout-lines]').innerHTML = q.lines.map(function (l) { return '<div class="co-line"><span>' + esc(l.name) + ' × ' + l.quantity + '</span><span>' + fmt(l.lineTotal != null ? l.lineTotal : l.unit_price * l.quantity) + '</span></div>'; }).join('');
          isDealer = !!q.stock; stockPending = false;
          var mine = cart();
          stockBox.innerHTML = (q.stock || []).map(function (s) {
            var it = mine.find(function (i) { return i.variantId === s.variantId; }), l = q.lines.find(function (x) { return x.variantId === s.variantId; });
            var r = it ? shortage(it, s) : { html: '' }; if (r.pending) stockPending = true;
            return r.html ? '<div class="short-line"><strong>' + esc(l.name) + '</strong>' + r.html + '</div>' : '';
          }).join('');
          $('[data-q-subtotal]').textContent = fmt(q.subtotal);
          $('[data-q-discount]').textContent = q.discount ? '-' + fmt(q.discount) : '0đ';
          $('[data-q-shipping]').textContent = pickup() || form.provinceCode.value ? (q.shippingFee ? fmt(q.shippingFee) : 'Miễn phí') : 'Chọn tỉnh/thành';
          $('[data-q-total]').textContent = fmt(pickup() || form.provinceCode.value ? q.total : q.total - (q.shippingFee || 0));
          $('[data-pay-cod]').hidden = q.paymentMethods.indexOf('cod') < 0;
          $('[data-pay-bank]').hidden = q.paymentMethods.indexOf('bank_transfer') < 0;
          $('[data-pay-payos]').hidden = q.paymentMethods.indexOf('payos') < 0;
          var debt = $('[data-pay-debt]');
          debt.hidden = !q.credit;
          if (q.credit) {
            $('[data-pay-debt-text]').textContent = 'Ghi công nợ (' + (q.credit.mode === 'monthly' ? 'chốt cuối tháng, thanh toán sau ' + q.credit.days + ' ngày' : 'thanh toán sau ' + q.credit.days + ' ngày kể từ khi giao') + (q.credit.remaining != null ? ', hạn mức còn ' + fmt(q.credit.remaining) : '') + ')';
          }
          // Hình thức đang chọn vừa bị ẩn (hoặc chưa chọn gì): chuyển sang hình thức đầu tiên còn dùng được.
          var ways = $$('.pay-ways label.radio').filter(function (l) { return !l.hidden; }), chosen = form.querySelector('[name=paymentMethod]:checked');
          if (ways.length && (!chosen || chosen.closest('label').hidden)) ways[0].querySelector('input').checked = true;
          /* Mã giảm giá sai phải báo rõ cho khách, máy chủ đã trả lý do trong q.coupon. */
          couponInvalid = !!(coupon && q.coupon && !q.coupon.applied);
          if (couponInvalid) showCoupon(q.coupon.message || 'Mã giảm giá không hợp lệ.', false);
          else if (coupon && q.coupon && q.coupon.applied) showCoupon('Đã áp dụng mã ' + q.coupon.code + (q.discount ? ', giảm ' + fmt(q.discount) : '') + '.', true);
          else showCoupon('', false);
          showErr('');
        }).catch(function (e) { if (turn === asked) { showErr(e.message); if (coupon) showCoupon('Chưa kiểm tra được mã: ' + e.message, false); } });
      };
      onShortage(stockBox, function () { items = cartItems(); if (items.length) refresh(); else { form.hidden = true; $('[data-checkout-empty]').hidden = false; } });
      form.provinceCode.addEventListener('change', refresh);
      $$('[name=delivery]').forEach(function (r) { r.addEventListener('change', function () {
        $$('[data-ship]').forEach(function (l) { l.hidden = pickup(); });
        var save = $('[data-save-address]'); if (token() && !$('[data-checkout-account]').hidden) save.hidden = pickup();
        refresh();
      }); });
      var applyBtn = $('[data-apply-coupon]');
      var applyCoupon = function () {
        if (applyBtn.disabled) return;
        coupon = form.couponCode.value.trim();
        if (!coupon) { showCoupon('Bạn nhập mã giảm giá trước rồi bấm Áp dụng nhé.', false); form.couponCode.focus(); return; }
        applyBtn.disabled = true; showCoupon('Đang kiểm tra mã...', 'wait');
        refresh().then(function () { applyBtn.disabled = false; });
      };
      applyBtn.addEventListener('click', applyCoupon);
      // Enter trong ô mã là áp dụng mã, không phải đặt hàng
      form.couponCode.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); applyCoupon(); } });
      form.couponCode.addEventListener('input', function () {
        showCoupon('', false);
        // Xoá trắng ô mã là bỏ mã: tính lại giá và cho đặt hàng tiếp
        if (coupon && !form.couponCode.value.trim()) { coupon = ''; couponInvalid = false; refresh(); }
      });
      refresh();
      /* Đã đăng nhập: điền sẵn các ô còn trống. Phiên hết hạn thì mời đăng nhập lại. */
      if (token()) api('/me').then(function (m) {
        var f = form.elements, ad = m.address || {}, prov = f.provinceCode.value;
        var fill = function (k, v) { if (v && !f[k].value) f[k].value = v; };
        fill('recipientName', m.name); fill('phone', m.phone); fill('email', m.email);
        // Khách đã gõ dở địa chỉ khác thì không trộn với địa chỉ đã lưu.
        if (!prov && !f.ward.value && !f.street.value) { fill('provinceCode', ad.provinceCode); fill('ward', ad.ward); fill('street', ad.street); }
        var note = $('[data-checkout-account]'); note.innerHTML = 'Đơn này sẽ nằm trong tài khoản <strong>' + esc(m.email) + '</strong>.'; note.hidden = false;
        $('[data-save-address]').hidden = pickup(); f.saveAddress.checked = !m.address;
        if (f.provinceCode.value !== prov) refresh();
      }).catch(function (e) { if (e.status === 401) { localStorage.removeItem(TK); $('[data-checkout-login]').hidden = false; refresh(); } });
      else $('[data-checkout-login]').hidden = false;
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var btn = $('[data-checkout-submit]');
        if (btn.disabled) return;
        if (couponInvalid) { showCoupon('Mã giảm giá đang không hợp lệ. Bạn sửa hoặc xoá mã rồi đặt hàng lại nhé.', false); form.couponCode.focus(); return; }
        if (stockPending) { showErr('Có sản phẩm không đủ hàng. Anh chị chọn số lượng mua ở phần Đơn hàng rồi đặt lại.'); stockBox.scrollIntoView({ block: 'center' }); return; }
        var f = form.elements;
        var email = f.email.value.trim();
        var way = form.querySelector('[name=paymentMethod]:checked');
        if (!way || way.closest('label').hidden) { showErr('Cửa hàng đang tạm ngừng nhận đặt hàng trên web. Anh chị vui lòng gọi cửa hàng.'); return; }
        var body = {
          items: items, pickup: pickup() || undefined,
          customer: { name: f.recipientName.value.trim(), phone: f.phone.value.trim(), email: email || undefined },
          shippingAddress: { recipientName: f.recipientName.value.trim(), phone: f.phone.value.trim(), provinceCode: f.provinceCode.value, ward: f.ward.value.trim(), street: f.street.value.trim() },
          paymentMethod: form.querySelector('[name=paymentMethod]:checked').value === 'debt' ? 'cod' : form.querySelector('[name=paymentMethod]:checked').value,
          onCredit: form.querySelector('[name=paymentMethod]:checked').value === 'debt' ? true : undefined,
          couponCode: coupon || undefined, note: f.note.value.trim() || undefined, idempotencyKey: idemKey
        };
        btn.disabled = true; btn.textContent = 'Đang gửi đơn...'; showErr('');
        postJson('/orders', body).then(function (o) {
          localStorage.removeItem(KEY);
          var go = function (url) { location.href = url; };
          if (token() && !$('[data-checkout-account]').hidden) {
            // Lưu địa chỉ không được cũng không sao, đơn đã đặt xong.
            var ad = body.shippingAddress, open = function () { go(o.checkoutUrl || '/tai-khoan/don-hang/' + encodeURIComponent(o.code) + '?new=1'); };
            if (f.saveAddress.checked && !body.pickup) putJson('/me', { name: ad.recipientName, phone: ad.phone, address: { provinceCode: ad.provinceCode, ward: ad.ward, street: ad.street } }).then(open, open);
            else open();
            return;
          }
          go(o.checkoutUrl || '/tra-cuu-don?code=' + encodeURIComponent(o.code) + '&phone=' + encodeURIComponent(body.customer.phone) + '&new=1');
        }).catch(function (err) {
          showErr(err.message); btn.disabled = false; btn.textContent = 'Đặt hàng';
          if (isDealer && err.code === 'out_of_stock') refresh(); // hàng vừa bị đơn khác lấy: hiện lại số còn mua được
        });
      });
    }
  }

  // Hai trạng thái riêng: đơn hàng (giao hàng) và thanh toán. Đơn đã huỷ mà chưa trả tiền thì không cần nhắc thanh toán.
  var TONE = { delivered: 'ok', completed: 'ok', cancelled: 'off', returned: 'off', returning: 'warn' };
  var states = function (o) {
    var pay = o.status === 'cancelled' && o.payment_status === 'unpaid' ? '' : '<span>Thanh toán <span class="st st-' + (o.payment_status === 'paid' ? 'ok' : o.payment_status === 'unpaid' ? 'on' : 'off') + '">' + esc(o.payment_label) + '</span></span>';
    return '<p class="order-states"><span>Giao hàng <span class="st st-' + (TONE[o.status] || 'on') + '">' + esc(o.status_label) + '</span></span>' + pay + '</p>';
  };
  var when = function (t) { return new Date(t).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }); };
  /* Các khối của trang xem đơn, dùng chung cho tra cứu và trang tài khoản. */
  var payBlock = function (o) {
    var p = o.payment;
    if (p && p.qr_url) return '<h2>Chuyển khoản</h2><img class="qr" src="' + esc(p.qr_url) + '" alt="Mã QR chuyển khoản">' +
      '<p>Ngân hàng: <strong>' + esc(p.bank.bankName || p.bank.bankId) + '</strong><br>Số tài khoản: <strong>' + esc(p.bank.accountNo) + '</strong><br>Chủ tài khoản: <strong>' + esc(p.bank.accountName) + '</strong><br>Số tiền: <strong>' + fmt(o.total) + '</strong><br>Nội dung: <strong>' + esc(p.transfer_content) + '</strong></p>' +
      (o.payment_expires_at ? '<p class="muted">Đơn sẽ tự huỷ nếu chưa nhận được tiền trước ' + when(o.payment_expires_at) + '.</p>' : '');
    if (p && p.checkout_url) return '<p><a class="btn btn-primary" href="' + esc(p.checkout_url) + '">Thanh toán ngay</a></p>' + (o.payment_expires_at ? '<p class="muted">Đơn sẽ tự huỷ nếu chưa thanh toán trước ' + when(o.payment_expires_at) + '.</p>' : '');
    return o.payment_method === 'cod' && !o.on_credit ? '<p>Thanh toán khi nhận hàng (COD).</p>' : '';
  };
  var itemsBlock = function (o) {
    return '<h2>Sản phẩm</h2>' + o.items.map(function (i) { return '<div class="co-line"><span>' + esc(i.name) + ' × ' + i.quantity + '</span><span>' + fmt(i.unit_price * i.quantity) + '</span></div>'; }).join('') +
      '<div class="co-line"><span>Vận chuyển</span><span>' + (o.shipping_fee ? fmt(o.shipping_fee) : 'Miễn phí') + '</span></div>' +
      (o.discount ? '<div class="co-line"><span>Giảm giá</span><span>-' + fmt(o.discount) + '</span></div>' : '') +
      '<div class="co-line co-total"><strong>Tổng cộng</strong><strong>' + fmt(o.total) + '</strong></div>';
  };
  var shipBlock = function (o) {
    return o.shipments.map(function (s) {
      return '<h2>Vận đơn</h2><p>Đơn vị giao: <strong>' + esc(s.carrier) + '</strong>' + (s.tracking_code ? '<br>Mã vận đơn: <strong>' + esc(s.tracking_code) + '</strong>' : '') +
        (s.tracking_url ? '<br><a href="' + esc(s.tracking_url) + '" target="_blank" rel="noopener">Xem hành trình trên trang của hãng</a>' : '') + '</p>' +
        (s.events.length ? '<ul>' + s.events.map(function (e) { return '<li>' + when(e.occurred_at) + ': ' + esc(e.description) + '</li>'; }).join('') + '</ul>' : '');
    }).join('');
  };
  var addressBlock = function (o) {
    var a = o.shipping_address || {};
    if (o.pickup) return '<h2>Nhận tại cửa hàng</h2><p>' + esc(o.customer_name) + ' – ' + esc(o.customer_phone) + (o.pickup.address ? '<br>' + esc(o.pickup.address) : '') + (o.pickup.hours ? '<br>' + esc(o.pickup.hours) : '') + '</p>';
    return '<h2>Giao đến</h2><p>' + esc(o.customer_name) + ' – ' + esc(o.customer_phone) + '<br>' + esc([a.street, a.ward, a.provinceName || a.provinceCode].filter(Boolean).join(', ')) + '</p>';
  };
  var stepsBlock = function (o) { return '<h2>Tiến trình</h2><ol>' + o.events.map(function (e) { return '<li>' + esc(e.label) + ' – ' + when(e.created_at) + '</li>'; }).join('') + '</ol>'; };
  /* Đơn đã huỷ / đang hoàn / đã hoàn: báo tình trạng, tiền đã trả và việc cần làm tiếp. */
  var day = function (t) { return new Date(t).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }); };
  var closedBlock = function (o) {
    var c = o.closed, back = o.status === 'returning', cancelled = o.status === 'cancelled';
    var phone = o.store_phone, tel = 'tel:' + String(phone).replace(/[^0-9+]/g, '');
    var head = cancelled ? 'Đơn đã huỷ' + (c.at ? ' ngày ' + day(c.at) : '') : back ? 'Đơn đang được hoàn về cửa hàng' : 'Đơn đã hoàn về cửa hàng';
    var sub = cancelled ? (c.reason ? 'Lý do: ' + c.reason : '') : c.at ? 'Giao hàng ngày ' + day(c.at) + ' không thành công.' : '';
    var html = '<div class="order-note ' + (cancelled ? 'is-red' : 'is-yellow') + '"><strong>' + head + '</strong>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div>';
    if (c.received > 0) {
      var refund = c.pending || c.refunded;
      var pill = c.pending ? ['on', 'Đang chờ hoàn'] : c.refunded ? ['ok', 'Đã hoàn'] : ['on', 'Chưa hoàn'];
      var masked = String(o.customer_phone).replace(/^(\d\d)\d+(\d\d)$/, '$1•• ••• •$2');
      var note = c.pending ? 'Cửa hàng sẽ gọi số ' + masked + ' để xác nhận tài khoản nhận tiền.' : c.refunded ? '' : back ? 'Tiền được hoàn sau khi cửa hàng nhận lại hàng.' : 'Cửa hàng sẽ liên hệ về việc hoàn tiền.';
      html += '<div class="order-box"><h2>Tiền đã thanh toán</h2><div class="co-line"><span>Đã nhận</span><strong>' + fmt(c.received) + '</strong></div>' +
        (c.pending && c.refunded ? '<div class="co-line"><span>Đã hoàn</span><strong>' + fmt(c.refunded) + '</strong></div>' : '') +
        (refund ? '<div class="co-line co-total"><span>Số tiền hoàn</span><strong>' + fmt(refund) + '</strong></div>' : '') +
        '<div class="co-line"><span>Trạng thái hoàn tiền</span><span class="st st-' + pill[0] + '">' + pill[1] + '</span></div>' + (note ? '<p class="muted">' + esc(note) + '</p>' : '') + '</div>';
    }
    var call = '<a class="btn btn-ghost" href="' + esc(tel) + '">Gọi cửa hàng</a>';
    html += '<div class="order-box"><h2>Bước tiếp theo</h2><p>' + (back ? 'Muốn giao lại, anh chị gọi ' + esc(phone) + ' trước khi hàng về tới cửa hàng.' : 'Cần mua lại, anh chị thêm lại sản phẩm vào giỏ.' + (c.received > 0 ? ' Cần hỏi về tiền hoàn, gọi ' + esc(phone) + '.' : '')) + '</p>' +
      '<div class="acts">' + (back ? '<a class="btn btn-primary" href="' + esc(tel) + '">Gọi cửa hàng</a><a class="btn btn-ghost" href="/san-pham">Xem tiếp sản phẩm</a>' : '<button type="button" class="btn btn-primary" data-reorder>Đặt lại đơn này</button>' + call) + '</div></div>';
    return html;
  };
  /* Đặt lại: đưa hàng của đơn cũ vào giỏ theo giá hiện tại; hàng ngừng bán vẫn vào giỏ để khách thấy và bỏ ra. */
  var bindReorder = function (root, o) {
    var b = $('[data-reorder]', root); if (!b) return;
    b.addEventListener('click', function () {
      b.disabled = true;
      postJson('/cart/check', { skus: o.items.map(function (i) { return i.sku; }).slice(0, 50) }).then(function (r) {
        var list = window.QPCart.read(), added = 0;
        o.items.forEach(function (i) {
          var v = r.find(function (x) { return x.sku === i.sku; });
          if (!v) return;
          var dealer = i.quantity > 99;
          var qty = dealer ? i.quantity : Math.min(i.quantity, v.maxQty);
          var it = list.find(function (x) { return x.variantId === v.variantId; });
          if (it) it.quantity = Math.max(it.quantity, qty);
          else list.push({ variantId: v.variantId, slug: v.slug, name: v.name, sku: v.sku, price: v.price, image: v.image, maxQty: dealer ? 999 : v.maxQty, dealer: dealer || undefined, quantity: qty });
          added++;
        });
        if (!added) { b.disabled = false; window.alert('Các sản phẩm của đơn này không còn trong cửa hàng. Anh chị gọi ' + o.store_phone + ' để được tư vấn.'); return; }
        window.QPCart.write(list); location.assign('/gio-hang');
      }).catch(function (e) { b.disabled = false; window.alert(e.message); });
    });
  };
  var skeleton = function (label) {
    var card = '<div class="sk-card" aria-hidden="true"><i class="sk sk-t"></i><i class="sk"></i><i class="sk sk-s"></i></div>';
    return '<div class="sk-wrap" role="status">' + card + card + '<p class="muted">' + esc(label) + '</p></div>';
  };
  window.QP = { skeleton: skeleton, closedBlock: closedBlock, bindReorder: bindReorder, TONE: TONE, shortage: shortage, onShortage: onShortage, api: api, postJson: postJson, putJson: putJson, token: token, TK: TK, fmt: fmt, esc: esc, when: when, states: states, payBlock: payBlock, itemsBlock: itemsBlock, shipBlock: shipBlock, addressBlock: addressBlock, stepsBlock: stepsBlock };
  /* ---- Tra cứu đơn ---- */
  var tf = $('[data-track-form]');
  if (tf) {
    var out = $('[data-track-result]'); var terr = $('[data-track-error]');
    var load = function (code, phone, isNew) {
      terr.hidden = true; out.innerHTML = skeleton('Đang tìm đơn hàng…');
      api('/orders/track?code=' + encodeURIComponent(code) + '&phone=' + encodeURIComponent(phone)).then(function (o) { render(o, phone, isNew); })
        .catch(function (e) { out.innerHTML = ''; terr.textContent = e.message; terr.hidden = false; });
    };
    var render = function (o, phone, isNew) {
      var html = '';
      if (isNew) html += '<div class="order-box box-ok" role="status"><h2>Đặt hàng thành công!</h2><p>Mã đơn của bạn: <strong>' + esc(o.code) + '</strong>. Hãy lưu lại mã này cùng số điện thoại để tra cứu.</p>' + (token() ? '' : '<p>Muốn xem mọi đơn, thanh toán và bảo hành ở một chỗ? <a href="/tai-khoan">Tạo tài khoản bằng email</a>.</p>') + '</div>';
      if (o.closed) {
        html += '<h2 class="ord-title">Đơn ' + esc(o.code) + '</h2>' + closedBlock(o) + '<div class="order-box">' + itemsBlock(o) +
          '<details class="ord-more"><summary>Xem vận đơn, địa chỉ và tiến trình</summary>' + shipBlock(o) + addressBlock(o) + stepsBlock(o) + '</details></div>';
      } else {
        html += '<div class="order-box"><h2>Đơn ' + esc(o.code) + '</h2>' + states(o);
        html += payBlock(o);
        html += itemsBlock(o) + shipBlock(o) + addressBlock(o) + stepsBlock(o);
        if (o.can_cancel) html += '<button class="btn btn-ghost" data-cancel-order>Huỷ đơn</button>';
        html += '</div>';
      }
      out.innerHTML = html;
      bindReorder(out, o);
      var cb = $('[data-cancel-order]', out);
      if (cb) cb.addEventListener('click', function () {
        if (!confirm('Bạn chắc chắn muốn huỷ đơn này?')) return;
        postJson('/orders/' + encodeURIComponent(o.code) + '/cancel', { phone: phone }).then(function () { load(o.code, phone, false); })
          .catch(function (e) { terr.textContent = e.message; terr.hidden = false; });
      });
    };
    tf.addEventListener('submit', function (e) { e.preventDefault(); load(tf.code.value.trim().toUpperCase(), tf.phone.value.trim(), false); });
    var qs = new URLSearchParams(location.search);
    if (qs.get('code') && qs.get('phone')) { tf.phone.value = qs.get('phone'); load(qs.get('code'), qs.get('phone'), qs.get('new') === '1'); history.replaceState(null, '', '/tra-cuu-don'); }
  }
  /* Kích hoạt bảo hành khi đã đăng nhập: gửi kèm phiên để sản phẩm vào tài khoản. */
  var af = $('form[action="/bao-hanh/kich-hoat"]');
  if (af && token()) { var ti = document.createElement('input'); ti.type = 'hidden'; ti.name = 'account_token'; ti.value = token(); af.appendChild(ti); }

  /* ---- Bảo hành điện tử: tra cứu và gửi yêu cầu ---- */
  var wf = $('[data-warranty-form]');
  if (wf) {
    var wout = $('[data-warranty-result]'); var werr = $('[data-warranty-error]');
    var CL = { received: 'Mới nhận', repairing: 'Đang sửa', done: 'Đã xong', rejected: 'Từ chối' };
    var wshow = function (w, serial, phone) {
      var vnDate = { timeZone: 'Asia/Ho_Chi_Minh' };
      var h = '<div class="order-box"><h2>' + esc(w.product) + '</h2><p>Mã bảo hành: <strong>' + esc(w.code) + '</strong><br>Serial: ' + esc(w.serial) + '<br>Kích hoạt: ' + new Date(w.activated_at).toLocaleDateString('vi-VN', vnDate) +
        '<br>Hết hạn: <strong>' + new Date(w.expires_at).toLocaleDateString('vi-VN', vnDate) + '</strong> – ' + (w.active ? '<span class="st st-ok">Còn bảo hành</span>' : '<span class="st st-off">Đã hết hạn</span>') + '</p>';
      if (w.claims.length) h += '<h2>Yêu cầu đã gửi</h2><ul>' + w.claims.map(function (c) { return '<li>' + new Date(c.created_at).toLocaleDateString('vi-VN', vnDate) + ' – ' + esc(CL[c.status] || c.status) + ': ' + esc(c.description) + (c.resolution ? ' → ' + esc(c.resolution) : '') + '</li>'; }).join('') + '</ul>';
      if (w.active) h += '<h2>Gửi yêu cầu bảo hành</h2><form class="track-form" data-claim-form><label>Mô tả lỗi<textarea name="description" rows="4" required minlength="10" maxlength="1000"></textarea></label><button class="btn btn-primary" type="submit">Gửi yêu cầu</button></form>';
      wout.innerHTML = h + '</div>';
      var cf = $('[data-claim-form]', wout);
      if (cf) cf.addEventListener('submit', function (e) {
        e.preventDefault(); werr.hidden = true;
        postJson('/warranty/claims', { serial: serial, phone: phone, description: cf.description.value }).then(function () { toast('Đã gửi yêu cầu bảo hành'); wlook(serial, phone); }).catch(function (er) { werr.textContent = er.message; werr.hidden = false; });
      });
    };
    var wlook = function (serial, phone) {
      werr.hidden = true;
      postJson('/warranty/lookup', { serial: serial, phone: phone }).then(function (w) { wshow(w, serial, phone); }).catch(function (er) { wout.innerHTML = ''; werr.textContent = er.message; werr.hidden = false; });
    };
    wf.addEventListener('submit', function (e) { e.preventDefault(); wlook(wf.serial.value.trim(), wf.phone.value.trim()); });
  }

  /* Video sản phẩm: mở trình phát trong khung nổi. Trình duyệt cũ thì link mở thẳng YouTube, TikTok. */
  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-video]');
    if (!a || !window.HTMLDialogElement || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    var title = a.getAttribute('data-video-title'), box = document.createElement('dialog');
    box.className = 'vbox' + (a.closest('.tall') ? ' tall' : ''); box.setAttribute('aria-label', title);
    box.innerHTML = '<div class="vbox-top"><strong></strong><button type="button" aria-label="Đóng video">✕</button></div><iframe allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe><a target="_blank" rel="noopener"></a>';
    box.querySelector('strong').textContent = title;
    var frame = box.querySelector('iframe'), link = box.querySelector('a');
    frame.title = title; frame.src = a.getAttribute('data-video');
    link.href = a.href; link.textContent = 'Xem trên ' + a.getAttribute('data-video-site');
    box.addEventListener('click', function (ev) { if (ev.target === box || ev.target.closest('button')) box.close(); });
    box.addEventListener('close', function () { box.remove(); a.focus(); });
    document.body.appendChild(box); box.showModal();
  });

  /* Chia sẻ bài viết. Zalo không có link chia sẻ cho website: điện thoại mở bảng chia sẻ có sẵn Zalo, máy tính chép link rồi mở Zalo để dán. */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-share]'); if (!b) return;
    var box = b.closest('[data-share-url]'), url = box.getAttribute('data-share-url'), zalo = b.getAttribute('data-share') === 'zalo';
    var note = function (t) { box.querySelector('[data-share-note]').textContent = t; };
    var copy = function () { return navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject(); };
    var phone = matchMedia('(pointer:coarse)').matches;
    if (zalo && phone && navigator.share) return navigator.share({ title: box.getAttribute('data-share-title'), url: url }).catch(function () {});
    copy().then(function () { note(!zalo ? 'Đã chép link bài viết.' : phone ? 'Đã chép link. Bạn mở Zalo và dán vào tin nhắn hoặc nhật ký.' : 'Đã chép link. Dán vào cuộc trò chuyện trên Zalo vừa mở.'); }, function () { note('Bạn chép link này: ' + url); });
    if (zalo && !phone) window.open('https://chat.zalo.me/', '_blank', 'noopener');
  });

  /* Mục lục bài viết: tô đậm phần đang đọc. */
  var toc = document.querySelector('[data-toc]');
  if (toc) {
    var links = [].slice.call(toc.querySelectorAll('a')), now = null, wait = false;
    var mark = function () {
      wait = false;
      var on = links[0];
      links.forEach(function (a) { var h = document.getElementById(a.hash.slice(1)); if (h && h.getBoundingClientRect().top < 140) on = a; });
      if (on === now) return;
      if (now) now.removeAttribute('aria-current');
      now = on; on.setAttribute('aria-current', 'true');
    };
    addEventListener('scroll', function () { if (!wait) { wait = true; requestAnimationFrame(mark); } }, { passive: true });
    mark();
  }
})();
