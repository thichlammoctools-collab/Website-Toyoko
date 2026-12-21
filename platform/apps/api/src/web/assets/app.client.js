/* Toyoko Quang Phú – JavaScript nhẹ cho trang khách: giỏ hàng (lưu trên máy), ảnh, số lượng. */
(function () {
  'use strict';
  var KEY = 'toyoko_cart_v1';
  var fmt = function (n) { return n > 0 ? new Intl.NumberFormat('vi-VN').format(n) + 'đ' : 'Liên hệ'; };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  function read() { try { var v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function write(items) { localStorage.setItem(KEY, JSON.stringify(items)); renderCount(); }
  function add(item, qty, replace) {
    var items = read();
    var found = items.find(function (i) { return i.variantId === item.variantId; });
    var max = Math.min(99, item.maxQty || (found && found.maxQty) || 99);
    var next = replace ? qty : (found ? found.quantity : 0) + qty;
    if (next > max) return max < 99 ? 'Sản phẩm chỉ còn ' + max + ' trong kho. Bạn đang có ' + (found ? found.quantity : 0) + ' trong giỏ.' : 'Giỏ hàng tối đa 99 sản phẩm cho mỗi mặt hàng. Bạn đang có ' + (found ? found.quantity : 0) + ' trong giỏ.';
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
      else if (t.hasAttribute('data-cart-inc') && it.quantity >= Math.min(99, it.maxQty || 99)) { toast(it.maxQty && it.maxQty < 99 ? 'Sản phẩm chỉ còn ' + it.maxQty + ' trong kho.' : 'Số lượng tối đa là 99 cho mỗi mặt hàng.'); return; }
      else it.quantity = Math.max(1, Math.min(99, it.maxQty || 99, it.quantity + (t.hasAttribute('data-cart-inc') ? 1 : -1)));
      write(items); renderCart();
    }
  });

  function renderCart() {
    var list = document.querySelector('[data-cart-list]'); if (!list) return;
    var items = read(); var summary = document.querySelector('[data-cart-summary]');
    if (!items.length) { list.innerHTML = '<div class="empty">Giỏ hàng đang trống. <a href="/san-pham">Xem sản phẩm</a></div>'; summary.hidden = true; return; }
    list.innerHTML = items.map(function (i) {
      var href = '/san-pham/' + esc(i.slug) + (i.sku ? '?sku=' + encodeURIComponent(i.sku) : '');
      return '<div class="cart-item"><a href="' + href + '"><img src="' + esc(i.image) + '" alt=""></a>' +
        '<div><h3><a href="' + href + '">' + esc(i.name) + '</a></h3><div class="price">' + fmt(i.price) + '</div>' +
        '<button class="rm" data-cart-remove data-id="' + esc(i.variantId) + '">Xoá</button></div>' +
        '<div class="qty"><button data-cart-dec data-id="' + esc(i.variantId) + '" aria-label="Giảm">−</button><input type="number" min="1" max="99" value="' + i.quantity + '" data-cart-qty data-id="' + esc(i.variantId) + '" aria-label="Số lượng"><button data-cart-inc data-id="' + esc(i.variantId) + '" aria-label="Tăng">+</button></div></div>';
    }).join('');
    summary.hidden = false;
    document.querySelector('[data-cart-subtotal]').textContent = fmt(items.reduce(function (s, i) { return s + i.price * i.quantity; }, 0));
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
    var maxQty = Math.min(99, it.maxQty || 99);
    if (!n || n < 1 || n > maxQty) {
      toast(!n || n < 1 ? 'Số lượng phải từ 1 trở lên. Muốn bỏ mặt hàng này, bạn bấm Xoá nhé.' : maxQty < 99 ? 'Sản phẩm chỉ còn ' + maxQty + ' trong kho.' : 'Số lượng tối đa là 99 cho mỗi mặt hàng.');
      input.value = it.quantity;
      return;
    }
    it.quantity = n; write(items); renderCart();
  });

  renderCount(); renderCart();
  window.addEventListener('storage', function (e) { if (e.key === KEY) { renderCount(); renderCart(); } });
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
  function api(path, opts) {
    var tk = localStorage.getItem('toyoko_token_v1');
    if (tk && /^[0-9a-f]{64}$/.test(tk)) { opts = Object.assign({}, opts); opts.headers = Object.assign({ authorization: 'Bearer ' + tk }, opts.headers); }
    return fetch('/api/v1' + path, opts).then(function (r) { return r.json().then(function (j) { if (!r.ok) { var e = new Error((j.error && j.error.message) || 'Có lỗi xảy ra, vui lòng thử lại'); e.code = j.error && j.error.code; throw e; } return j.data; }); });
  }
  function postJson(path, body) { return api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }

  /* ---- Trang thanh toán ---- */
  var form = $('[data-checkout]');
  if (form) {
    var items = cart().map(function (i) { return { variantId: i.variantId, quantity: i.quantity }; });
    var errBox = $('[data-checkout-error]');
    var idemKey = (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, '');
    var coupon = '';
    var couponInvalid = false;
    var showErr = function (m) { errBox.textContent = m; errBox.hidden = !m; };
    var couponMsg = $('[data-coupon-msg]');
    var showCoupon = function (m, ok) {
      if (!couponMsg) return;
      couponMsg.textContent = m || '';
      couponMsg.className = 'coupon-msg ' + (ok ? 'ok' : 'err');
      couponMsg.hidden = !m;
    };
    if (!items.length) { form.hidden = true; $('[data-checkout-empty]').hidden = false; }
    else {
      var refresh = function () {
        var body = { items: items, provinceCode: form.provinceCode.value || undefined, couponCode: coupon || undefined };
        return postJson('/cart/quote', body).then(function (q) {
          $('[data-checkout-lines]').innerHTML = q.lines.map(function (l) { return '<div class="co-line"><span>' + esc(l.name) + ' × ' + l.quantity + '</span><span>' + fmt(l.lineTotal != null ? l.lineTotal : l.unit_price * l.quantity) + '</span></div>'; }).join('');
          $('[data-q-subtotal]').textContent = fmt(q.subtotal);
          $('[data-q-discount]').textContent = q.discount ? '-' + fmt(q.discount) : '0đ';
          $('[data-q-shipping]').textContent = form.provinceCode.value ? (q.shippingFee ? fmt(q.shippingFee) : 'Miễn phí') : 'Chọn tỉnh/thành';
          $('[data-q-total]').textContent = fmt(form.provinceCode.value ? q.total : q.total - (q.shippingFee || 0));
          $('[data-pay-bank]').hidden = q.paymentMethods.indexOf('bank_transfer') < 0;
          $('[data-pay-payos]').hidden = q.paymentMethods.indexOf('payos') < 0;
          var debt = $('[data-pay-debt]');
          debt.hidden = !q.credit;
          if (q.credit) {
            $('[data-pay-debt-text]').textContent = 'Ghi công nợ (' + (q.credit.mode === 'monthly' ? 'chốt cuối tháng, thanh toán sau ' + q.credit.days + ' ngày' : 'thanh toán sau ' + q.credit.days + ' ngày kể từ khi giao') + (q.credit.remaining != null ? ', hạn mức còn ' + fmt(q.credit.remaining) : '') + ')';
          } else if (debt.querySelector('input').checked) { form.querySelector('[name=paymentMethod][value=cod]').checked = true; }
          /* Mã giảm giá sai phải báo rõ cho khách, máy chủ đã trả lý do trong q.coupon. */
          couponInvalid = !!(coupon && q.coupon && !q.coupon.applied);
          if (couponInvalid) showCoupon(q.coupon.message || 'Mã giảm giá không hợp lệ.', false);
          else if (coupon && q.coupon && q.coupon.applied) showCoupon('Đã áp dụng mã ' + q.coupon.code + (q.discount ? ', giảm ' + fmt(q.discount) : '') + '.', true);
          else showCoupon('', false);
          showErr('');
        }).catch(function (e) { showErr(e.message); });
      };
      form.provinceCode.addEventListener('change', refresh);
      $('[data-apply-coupon]').addEventListener('click', function () {
        coupon = form.couponCode.value.trim();
        if (!coupon) { showCoupon('Bạn nhập mã giảm giá trước rồi bấm Áp dụng nhé.', false); form.couponCode.focus(); return; }
        refresh();
      });
      form.couponCode.addEventListener('input', function () { showCoupon('', false); });
      refresh();
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var btn = $('[data-checkout-submit]');
        if (btn.disabled) return;
        if (couponInvalid) { showCoupon('Mã giảm giá đang không hợp lệ. Bạn sửa hoặc xoá mã rồi đặt hàng lại nhé.', false); form.couponCode.focus(); return; }
        var f = form.elements;
        var email = f.email.value.trim();
        var body = {
          items: items,
          customer: { name: f.recipientName.value.trim(), phone: f.phone.value.trim(), email: email || undefined },
          shippingAddress: { recipientName: f.recipientName.value.trim(), phone: f.phone.value.trim(), provinceCode: f.provinceCode.value, ward: f.ward.value.trim(), street: f.street.value.trim() },
          paymentMethod: form.querySelector('[name=paymentMethod]:checked').value === 'debt' ? 'cod' : form.querySelector('[name=paymentMethod]:checked').value,
          onCredit: form.querySelector('[name=paymentMethod]:checked').value === 'debt' ? true : undefined,
          couponCode: coupon || undefined, note: f.note.value.trim() || undefined, idempotencyKey: idemKey
        };
        btn.disabled = true; btn.textContent = 'Đang gửi đơn...'; showErr('');
        postJson('/orders', body).then(function (o) {
          localStorage.removeItem(KEY);
          if (o.checkoutUrl) { location.href = o.checkoutUrl; return; }
          location.href = '/tra-cuu-don?code=' + encodeURIComponent(o.code) + '&phone=' + encodeURIComponent(body.customer.phone) + '&new=1';
        }).catch(function (err) { showErr(err.message); btn.disabled = false; btn.textContent = 'Đặt hàng'; });
      });
    }
  }

  // Hai trạng thái riêng: đơn hàng (giao hàng) và thanh toán. Đơn đã huỷ mà chưa trả tiền thì không cần nhắc thanh toán.
  var states = function (o) {
    var pay = o.status === 'cancelled' && o.payment_status === 'unpaid' ? '' : '<span>Thanh toán <span class="order-status">' + esc(o.payment_label) + '</span></span>';
    return '<p class="order-states"><span>Giao hàng <span class="order-status">' + esc(o.status_label) + '</span></span>' + pay + '</p>';
  };
  /* ---- Tra cứu đơn ---- */
  var tf = $('[data-track-form]');
  if (tf) {
    var out = $('[data-track-result]'); var terr = $('[data-track-error]');
    var load = function (code, phone, isNew) {
      terr.hidden = true; out.innerHTML = '<p class="muted">Đang tải...</p>';
      api('/orders/track?code=' + encodeURIComponent(code) + '&phone=' + encodeURIComponent(phone)).then(function (o) { render(o, phone, isNew); })
        .catch(function (e) { out.innerHTML = ''; terr.textContent = e.message; terr.hidden = false; });
    };
    var render = function (o, phone, isNew) {
      var a = o.shipping_address || {};
      var html = '';
      if (isNew) html += '<div class="order-box"><h2>Đặt hàng thành công!</h2><p>Mã đơn của bạn: <strong>' + esc(o.code) + '</strong>. Hãy lưu lại mã này cùng số điện thoại để tra cứu.</p></div>';
      html += '<div class="order-box"><h2>Đơn ' + esc(o.code) + '</h2>' + states(o);
      if (o.payment && o.payment.qr_url) {
        html += '<h2>Chuyển khoản</h2><img class="qr" src="' + esc(o.payment.qr_url) + '" alt="Mã QR chuyển khoản">' +
          '<p>Ngân hàng: <strong>' + esc(o.payment.bank.bankId) + '</strong><br>Số tài khoản: <strong>' + esc(o.payment.bank.accountNo) + '</strong><br>Chủ tài khoản: <strong>' + esc(o.payment.bank.accountName) + '</strong><br>Số tiền: <strong>' + fmt(o.total) + '</strong><br>Nội dung: <strong>' + esc(o.payment.transfer_content) + '</strong></p>' +
          (o.payment_expires_at ? '<p class="muted">Đơn sẽ tự huỷ nếu chưa nhận được tiền trước ' + new Date(o.payment_expires_at).toLocaleString('vi-VN') + '.</p>' : '');
      } else if (o.payment && o.payment.checkout_url) {
        html += '<p><a class="btn btn-primary" href="' + esc(o.payment.checkout_url) + '">Thanh toán ngay</a></p>' + (o.payment_expires_at ? '<p class="muted">Đơn sẽ tự huỷ nếu chưa thanh toán trước ' + new Date(o.payment_expires_at).toLocaleString('vi-VN') + '.</p>' : '');
      } else if (o.payment_method === 'cod') html += '<p>Thanh toán khi nhận hàng (COD).</p>';
      html += '<h2>Sản phẩm</h2>' + o.items.map(function (i) { return '<div class="co-line"><span>' + esc(i.name) + ' × ' + i.quantity + '</span><span>' + fmt(i.unit_price * i.quantity) + '</span></div>'; }).join('') +
        '<div class="co-line"><span>Vận chuyển</span><span>' + (o.shipping_fee ? fmt(o.shipping_fee) : 'Miễn phí') + '</span></div>' +
        (o.discount ? '<div class="co-line"><span>Giảm giá</span><span>-' + fmt(o.discount) + '</span></div>' : '') +
        '<div class="co-line"><strong>Tổng cộng</strong><strong>' + fmt(o.total) + '</strong></div>' +
        '<h2>Giao đến</h2><p>' + esc(o.customer_name) + ' – ' + esc(o.customer_phone) + '<br>' + esc([a.street, a.ward, a.provinceName || a.provinceCode].filter(Boolean).join(', ')) + '</p>' +
        '<h2>Tiến trình</h2><ol>' + o.events.map(function (e) { return '<li>' + esc(e.label) + ' – ' + new Date(e.created_at).toLocaleString('vi-VN') + '</li>'; }).join('') + '</ol>';
      if (o.can_cancel) html += '<button class="btn" data-cancel-order>Huỷ đơn</button>';
      html += '</div>';
      out.innerHTML = html;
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
  /* ---- Tài khoản khách: đăng nhập bằng mã email hoặc Google, xem đơn của mình ---- */
  var acc = $('[data-account]');
  if (acc) {
    var TK = 'toyoko_token_v1';
    var aerr = $('[data-account-error]'); var abody = $('[data-account-body]');
    var tok = function () { return localStorage.getItem(TK) || ''; };
    var authApi = function (path, opts) { opts = opts || {}; opts.headers = Object.assign({}, opts.headers, { authorization: 'Bearer ' + tok() }); return api(path, opts); };
    var showErr = function (e) { aerr.textContent = e.message || 'Có lỗi xảy ra'; aerr.hidden = false; };
    var done = function (r) { localStorage.setItem(TK, r.token); showOrders(r.account); };
    var showLogin = function (o) {
      aerr.hidden = true;
      var html = '';
      if (o.otp) html += '<form data-otp-form class="track-form"><label>Email<input name="email" type="email" required autocomplete="email"></label>' +
        '<label data-code-row hidden>Mã 6 số trong email<input name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label>' +
        '<button class="btn btn-primary" type="submit" data-otp-btn>Gửi mã đăng nhập</button></form>';
      if (o.google) html += '<div data-google style="margin-top:12px"></div>';
      if (!o.otp && !o.google) html += '<p class="muted">Đăng nhập chưa được bật. Bạn vẫn đặt hàng và tra cứu đơn bình thường.</p>';
      abody.innerHTML = html;
      var f = $('[data-otp-form]', abody);
      if (f) {
        var sent = false;
        f.addEventListener('submit', function (e) {
          e.preventDefault(); aerr.hidden = true;
          if (!sent) postJson('/auth/otp/request', { email: f.email.value.trim() }).then(function () { sent = true; $('[data-code-row]', f).hidden = false; f.email.readOnly = true; $('[data-otp-btn]', f).textContent = 'Đăng nhập'; f.code.focus(); }).catch(showErr);
          else postJson('/auth/otp/verify', { email: f.email.value.trim(), code: f.code.value.trim() }).then(done).catch(showErr);
        });
      }
      if (o.google && o.googleClientIds[0]) {
        var sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
        sc.onload = function () {
          google.accounts.id.initialize({ client_id: o.googleClientIds[0], callback: function (r) { postJson('/auth/google', { idToken: r.credential }).then(done).catch(showErr); } });
          google.accounts.id.renderButton($('[data-google]', abody), { theme: 'outline', size: 'large', text: 'signin_with', locale: 'vi' });
        };
        document.head.appendChild(sc);
      }
    };
    var showOrders = function (account) {
      abody.innerHTML = '<p>Xin chào <strong>' + esc(account.email) + '</strong> <button class="btn" data-logout>Đăng xuất</button></p><div data-dealer></div><h2>Đơn hàng của tôi</h2><div data-orders><p class="muted">Đang tải...</p></div><div data-order-detail></div>';
      $('[data-logout]', abody).addEventListener('click', function () { authApi('/auth/logout', { method: 'POST' }).catch(function () {}); localStorage.removeItem(TK); init(); });
      if (account.type === 'dealer') authApi('/me/dealer').then(function (d) {
        var r = d.rank, g = d.group, dueTxt = d.debt.nextDue ? ' · hạn gần nhất ' + new Date(d.debt.nextDue).toLocaleDateString('vi-VN') : '';
        $('[data-dealer]', abody).innerHTML = '<div class="order-box"><h2>Đại lý' + (g ? ' – nhóm ' + esc(g.name) : '') + '</h2>' +
          '<div class="co-line"><span>Doanh số 12 tháng gần nhất</span><strong>' + fmt(d.sales) + '</strong></div>' +
          '<div class="co-line"><span>Số đơn đã giao</span><span>' + d.orders + '</span></div>' +
          '<div class="co-line"><span>Hạng hiện tại</span><span>' + esc(r.current || 'Chưa xếp hạng') + '</span></div>' +
          (r.next ? '<p class="muted">Còn ' + fmt(r.missing) + ' doanh số để lên hạng ' + esc(r.next.name) + (r.next.discount ? ' (chiết khấu ' + r.next.discount + '%)' : '') + '.</p>' : '') +
          (g && g.discount ? '<div class="co-line"><span>Chiết khấu của bạn</span><span>' + g.discount + '%</span></div>' : '') +
          (g && g.debtDays ? '<div class="co-line"><span>Công nợ</span><span>' + (d.debt.owed ? fmt(d.debt.owed) + (d.debt.overdue ? ' (quá hạn ' + fmt(d.debt.overdue) + ')' : '') + dueTxt : 'Không có') + '</span></div>' : '') + '</div>';
      }).catch(function () {});
      authApi('/me/orders').then(function (rows) {
        $('[data-orders]', abody).innerHTML = rows.length ? rows.map(function (o) { return '<div class="co-line"><a href="#" data-code="' + esc(o.code) + '">' + esc(o.code) + '</a><span>' + new Date(o.created_at).toLocaleDateString('vi-VN') + ' – ' + fmt(o.total) + '</span></div>' + states(o); }).join('') : '<p class="muted">Chưa có đơn nào dùng email này.</p>';
      }).catch(showErr);
      abody.addEventListener('click', function (e) {
        var a = e.target.closest('[data-code]'); if (!a) return; e.preventDefault();
        authApi('/me/orders/' + encodeURIComponent(a.getAttribute('data-code'))).then(function (o) {
          $('[data-order-detail]', abody).innerHTML = '<div class="order-box"><h2>Đơn ' + esc(o.code) + '</h2>' + states(o) +
            o.items.map(function (i) { return '<div class="co-line"><span>' + esc(i.name) + ' × ' + i.quantity + '</span><span>' + fmt(i.unit_price * i.quantity) + '</span></div>'; }).join('') +
            '<div class="co-line"><strong>Tổng cộng</strong><strong>' + fmt(o.total) + '</strong></div><ol>' + o.events.map(function (ev) { return '<li>' + esc(ev.label) + ' – ' + new Date(ev.created_at).toLocaleString('vi-VN') + '</li>'; }).join('') + '</ol></div>';
        }).catch(showErr);
      });
    };
    var init = function () {
      if (tok()) authApi('/me').then(showOrders).catch(function () { localStorage.removeItem(TK); api('/auth/options').then(showLogin).catch(showErr); });
      else api('/auth/options').then(showLogin).catch(showErr);
    };
    init();
  }
  /* ---- Bảo hành điện tử: tra cứu và gửi yêu cầu ---- */
  var wf = $('[data-warranty-form]');
  if (wf) {
    var wout = $('[data-warranty-result]'); var werr = $('[data-warranty-error]');
    var CL = { received: 'Mới nhận', repairing: 'Đang sửa', done: 'Đã xong', rejected: 'Từ chối' };
    var wshow = function (w, serial, phone) {
      var vnDate = { timeZone: 'Asia/Ho_Chi_Minh' };
      var h = '<div class="order-box"><h2>' + esc(w.product) + '</h2><p>Mã bảo hành: <strong>' + esc(w.code) + '</strong><br>Serial: ' + esc(w.serial) + '<br>Kích hoạt: ' + new Date(w.activated_at).toLocaleDateString('vi-VN', vnDate) +
        '<br>Hết hạn: <strong>' + new Date(w.expires_at).toLocaleDateString('vi-VN', vnDate) + '</strong> – ' + (w.active ? '<span class="order-status">Còn bảo hành</span>' : 'Đã hết hạn') + '</p>';
      if (w.claims.length) h += '<h2>Yêu cầu đã gửi</h2><ul>' + w.claims.map(function (c) { return '<li>' + new Date(c.created_at).toLocaleDateString('vi-VN', vnDate) + ' – ' + esc(CL[c.status] || c.status) + ': ' + esc(c.description) + (c.resolution ? ' → ' + esc(c.resolution) : '') + '</li>'; }).join('') + '</ul>';
      if (w.active) h += '<h2>Gửi yêu cầu bảo hành</h2><form data-claim-form><label>Mô tả lỗi<textarea name="description" rows="4" required minlength="10" maxlength="1000"></textarea></label><button class="btn btn-primary" type="submit">Gửi yêu cầu</button></form>';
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
})();
