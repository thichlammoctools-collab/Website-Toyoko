/* Trang tài khoản của khách: đăng nhập, đơn hàng, giao hàng, thanh toán, bảo hành, thông tin cá nhân.
   Dùng các hàm chung trong app.js (window.QP), tải trước tệp này. */
(function () {
  'use strict';
  var Q = window.QP, root = document.querySelector('[data-account]');
  if (!Q || !root) return;
  var api = Q.api, esc = Q.esc, fmt = Q.fmt;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var body = $('[data-account-body]', root), errBox = $('[data-account-error]', root), nav = $('[data-account-nav]', root);
  var view = root.getAttribute('data-account'), code = root.getAttribute('data-code');
  var qs = new URLSearchParams(location.search);
  var day = function (t) { return new Date(t).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }); };
  var orderUrl = function (c) { return '/tai-khoan/don-hang/' + encodeURIComponent(c); };
  var status = function (text, tone) { return '<span class="st st-' + tone + '">' + esc(text) + '</span>'; };
  var empty = function (text, extra) { return '<div class="empty"><p>' + text + '</p>' + (extra || '') + '</div>'; };

  function showErr(e) {
    if (e && e.status === 401 && Q.token()) { localStorage.removeItem(Q.TK); return start(); }
    errBox.textContent = (e && e.message) || 'Có lỗi xảy ra, vui lòng thử lại'; errBox.hidden = false;
    errBox.scrollIntoView({ block: 'center' });
  }
  function clearErr() { errBox.hidden = true; }
  function toast(msg) {
    var t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2600);
  }
  /* Gửi form: khoá nút trong lúc chờ để không gửi hai lần. */
  function onSubmit(form, run) {
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault(); clearErr();
      var b = form.querySelector('[type=submit]'); if (b.disabled) return;
      b.disabled = true;
      run(form.elements).catch(showErr).then(function () { b.disabled = false; });
    });
  }
  /* Danh sách có nút Xem thêm. load(page) trả {rows, hasMore}. */
  function pagedList(box, load, row, none) {
    var page = 1;
    var next = function () {
      return load(page).then(function (d) {
        var more = $('[data-more]', box); if (more) more.remove();
        if (page === 1) box.innerHTML = d.rows.length ? '' : none;
        box.insertAdjacentHTML('beforeend', d.rows.map(row).join('') + (d.hasMore ? '<button type="button" class="btn btn-ghost btn-block" data-more>Xem thêm</button>' : ''));
        page++;
        if (d.hasMore) $('[data-more]', box).addEventListener('click', function () { this.disabled = true; next().catch(showErr); });
      });
    };
    box.innerHTML = '<p class="muted">Đang tải...</p>';
    next().catch(function (e) { box.innerHTML = ''; showErr(e); });
  }

  /* ───── Đăng nhập, tạo tài khoản ───── */
  // Chỉ quay lại các trang đã biết, để liên kết lạ không lái khách đi nơi khác.
  var nextUrl = ['/thanh-toan', '/gio-hang', '/bao-hanh/kich-hoat', '/tai-khoan/dat-hang'].indexOf(qs.get('next')) >= 0 ? qs.get('next') : '';
  function signedIn(r) {
    localStorage.setItem(Q.TK, r.token); clearErr();
    if (nextUrl) { location.href = nextUrl; return; }
    if (!r.account.name && !code) { location.href = '/tai-khoan/thong-tin?moi=1'; return; }
    start();
  }
  function showLogin(o) {
    nav.hidden = true; root.classList.add('acc-out');
    var html = '<div class="acc-login"><h1 class="page-title">Đăng nhập hoặc tạo tài khoản</h1>';
    if (o.otp) html += '<p class="muted">Nhập email để nhận mã 6 số. Lần đầu dùng email này, tài khoản sẽ được tạo tự động, không cần đặt mật khẩu.</p>' +
      '<form data-otp-form class="track-form"><label>Email<input name="email" type="email" required autocomplete="email"></label>' +
      '<div data-code-row hidden><label>Mã 6 số<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label><p class="muted" data-sent></p></div>' +
      '<button class="btn btn-primary btn-block" type="submit">Gửi mã</button><p class="acc-alt" data-alt hidden><button type="button" class="link" data-resend>Gửi lại mã</button><button type="button" class="link" data-other>Dùng email khác</button></p></form>';
    if (o.google) html += '<div class="acc-google" data-google></div>';
    if (!o.otp && !o.google) html += '<p class="muted">Đăng nhập chưa được bật. Anh chị vẫn đặt hàng và <a href="/tra-cuu-don">tra cứu đơn</a> bình thường.</p>';
    html += '<ul class="acc-perks"><li>Xem mọi đơn hàng và tình trạng giao</li><li>Xem lại các lần thanh toán</li><li>Theo dõi hạn bảo hành, gửi yêu cầu bảo hành</li><li>Tự điền địa chỉ khi đặt hàng</li></ul></div>';
    body.innerHTML = html;
    var f = $('[data-otp-form]', body);
    if (f) {
      var sent = false, btn = $('[type=submit]', f);
      var ask = function () {
        return Q.postJson('/auth/otp/request', { email: f.email.value.trim() }).then(function () {
          sent = true; $('[data-code-row]', f).hidden = false; $('[data-alt]', f).hidden = false; f.code.required = true; f.email.readOnly = true; btn.textContent = 'Đăng nhập';
          $('[data-sent]', f).textContent = 'Đã gửi mã tới ' + f.email.value.trim() + ', có hiệu lực 10 phút. Chưa thấy thì xem thêm mục Thư rác.';
          f.code.value = ''; f.code.focus();
        });
      };
      onSubmit(f, function () { return sent ? Q.postJson('/auth/otp/verify', { email: f.email.value.trim(), code: f.code.value.trim() }).then(signedIn) : ask(); });
      $('[data-resend]', f).addEventListener('click', function () { var b = this; clearErr(); b.disabled = true; ask().then(function () { toast('Đã gửi mã mới'); }).catch(showErr).then(function () { b.disabled = false; }); });
      $('[data-other]', f).addEventListener('click', function () { clearErr(); sent = false; $('[data-code-row]', f).hidden = true; $('[data-alt]', f).hidden = true; f.code.required = false; f.email.readOnly = false; btn.textContent = 'Gửi mã'; f.email.focus(); });
    }
    if (o.google && o.googleClientIds[0]) {
      var sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
      sc.onload = function () {
        google.accounts.id.initialize({ client_id: o.googleClientIds[0], callback: function (r) { Q.postJson('/auth/google', { idToken: r.credential }).then(signedIn).catch(showErr); } });
        google.accounts.id.renderButton($('[data-google]', body), { theme: 'outline', size: 'large', text: 'continue_with', locale: 'vi' });
      };
      document.head.appendChild(sc);
    }
  }
  function logout() { api('/auth/logout', { method: 'POST' }).catch(function () {}).then(function () { localStorage.removeItem(Q.TK); location.href = '/tai-khoan'; }); }

  /* ───── Đơn hàng ───── */
  var TONE = Q.TONE;
  var orderRow = function (o) {
    return '<a class="acc-order" href="' + orderUrl(o.code) + '"><img src="' + esc(o.image || '/assets/placeholder.svg') + '" alt="" width="64" height="64" loading="lazy">' +
      '<span class="acc-order-t"><strong>' + esc(o.first_item || 'Đơn hàng') + (o.item_count > 1 ? ' và ' + (o.item_count - 1) + ' sản phẩm khác' : '') + '</strong><small>' + esc(o.code) + ' · ' + day(o.created_at) + '</small></span>' +
      '<span class="acc-order-s">' + status(o.status_label, TONE[o.status] || 'on') + (o.status === 'cancelled' && o.payment_status === 'unpaid' ? '' : '<small>' + esc(o.payment_label) + '</small>') + '</span><strong class="acc-order-p">' + fmt(o.total) + '</strong></a>';
  };
  var linkBox = function (title, note, fields, button) {
    return '<details class="acc-link"><summary>' + title + '</summary><p class="muted">' + note + '</p><form class="track-form">' + fields + '<button class="btn btn-primary" type="submit">' + button + '</button></form></details>';
  };
  function dealerBox(box) {
    api('/me/dealer').then(function (d) {
      var r = d.rank, g = d.group, dueTxt = d.debt.nextDue ? ' · hạn gần nhất ' + day(d.debt.nextDue) : '';
      box.innerHTML = '<div class="order-box"><h2>Đại lý' + (g ? ' – nhóm ' + esc(g.name) : '') + '</h2>' +
        '<div class="co-line"><span>Doanh số 12 tháng gần nhất</span><strong>' + fmt(d.sales) + '</strong></div>' +
        '<div class="co-line"><span>Số đơn đã giao</span><span>' + d.orders + '</span></div>' +
        '<div class="co-line"><span>Hạng hiện tại</span><span>' + esc(r.current || 'Chưa xếp hạng') + '</span></div>' +
        (r.next ? '<p class="muted">Còn ' + fmt(r.missing) + ' doanh số để lên hạng ' + esc(r.next.name) + (r.next.discount ? ' (chiết khấu ' + r.next.discount + '%)' : '') + '.</p>' : '') +
        (g && g.discount ? '<div class="co-line"><span>Chiết khấu của bạn</span><span>' + g.discount + '%</span></div>' : '') +
        (g && g.debtDays ? '<div class="co-line"><span>Công nợ</span><span>' + (d.debt.owed ? fmt(d.debt.owed) + (d.debt.overdue ? ' (quá hạn ' + fmt(d.debt.overdue) + ')' : '') + dueTxt : 'Không có') + '</span></div>' : '') + '</div>';
    }).catch(function () {});
  }
  function showOrders(me) {
    var groups = [['', 'Tất cả'], ['open', 'Đang xử lý'], ['shipping', 'Đang giao'], ['done', 'Đã giao'], ['cancelled', 'Đã huỷ, hoàn']];
    body.innerHTML = '<div class="sec-head"><h1 class="page-title">Đơn hàng của tôi</h1>' + (me.type === 'dealer' ? '<a class="btn btn-primary" href="/tai-khoan/dat-hang">Đặt hàng</a>' : '') + '</div><div data-dealer></div>' +
      '<div class="sorts" role="group" aria-label="Lọc đơn">' + groups.map(function (g, i) { return '<button type="button" data-group="' + g[0] + '" aria-pressed="' + (i === 0) + '">' + g[1] + '</button>'; }).join('') + '</div><div class="acc-list" data-list></div>' +
      linkBox('Thêm đơn đã đặt trước đây', 'Đơn đặt không đăng nhập và dùng email khác thì thêm bằng mã đơn và số điện thoại lúc đặt.', '<label>Mã đơn hàng<input name="code" placeholder="QP2612xxxxxx" required autocomplete="off"></label><label>Số điện thoại đặt hàng<input name="phone" type="tel" inputmode="tel" required></label>', 'Thêm đơn');
    if (me.type === 'dealer') dealerBox($('[data-dealer]', body));
    var load = function (g) {
      pagedList($('[data-list]', body), function (p) { return api('/me/orders?page=' + p + (g ? '&group=' + g : '')); }, orderRow,
        g ? empty('Không có đơn nào ở mục này.') : empty('Anh chị chưa có đơn hàng nào.', '<a class="btn btn-primary" href="/san-pham">Xem sản phẩm</a>'));
    };
    $('.sorts', body).addEventListener('click', function (e) {
      var b = e.target.closest('[data-group]'); if (!b) return; clearErr();
      this.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      load(b.getAttribute('data-group'));
    });
    onSubmit($('.acc-link form', body), function (f) { return Q.postJson('/me/orders/link', { code: f.code.value.trim(), phone: f.phone.value.trim() }).then(function (r) { location.href = orderUrl(r.code); }); });
    load('');
  }

  var STEPS = ['Đã đặt', 'Xác nhận', 'Đóng gói', 'Đang giao', 'Đã giao'];
  var STEP_OF = { pending_payment: 0, pending_confirm: 0, confirmed: 1, packing: 2, handed_over: 3, shipping: 3, delivered: 4, completed: 4 };
  var stepper = function (st) {
    var n = STEP_OF[st]; if (n == null) return '';
    return '<ol class="steps">' + STEPS.map(function (s, i) { return '<li class="' + (i <= n ? 'done' : '') + '"' + (i === n ? ' aria-current="step"' : '') + '>' + s + '</li>'; }).join('') + '</ol>';
  };
  var METHOD = { cash: 'Tiền mặt', cod: 'Thu khi giao hàng', bank_transfer: 'Chuyển khoản', card: 'Quẹt thẻ', payos: 'PayOS' };
  var KIND = { payment: 'Thanh toán', refund: 'Hoàn tiền', debt: 'Trả công nợ' };
  var payRow = function (p, withCode) {
    return '<div class="acc-pay"><span><strong>' + KIND[p.kind] + (withCode && p.code ? ' đơn <a href="' + orderUrl(p.code) + '">' + esc(p.code) + '</a>' : '') + '</strong><small>' + Q.when(p.at) + ' · ' + esc(METHOD[p.method] || p.method) + (p.reference ? ' · Mã GD ' + esc(p.reference) : '') + '</small></span>' +
      '<strong class="' + (p.kind === 'refund' ? 'in' : '') + '">' + (p.kind === 'refund' ? '+' : '') + fmt(p.amount) + '</strong></div>';
  };
  function showOrder() {
    api('/me/orders/' + encodeURIComponent(code)).then(function (o) {
      var fresh = qs.get('new') === '1';
      if (fresh) history.replaceState(null, '', location.pathname);
      body.innerHTML = (fresh ? '<div class="order-box box-ok" role="status"><strong>Đặt hàng thành công!</strong> ' + (o.status === 'pending_payment' ? 'Anh chị thanh toán theo hướng dẫn dưới đây để giữ hàng.' : 'Cửa hàng sẽ liên hệ xác nhận đơn.') + '</div>' : '') +
        '<div class="sec-head"><h1 class="page-title">Đơn ' + esc(o.code) + '</h1><a class="btn btn-ghost" href="/tai-khoan">← Đơn hàng của tôi</a></div>' +
        (o.closed ? Q.closedBlock(o) : '<div class="order-box">' + Q.states(o) + stepper(o.status) + (o.remaining ? Q.payBlock(o) : '') + (o.can_cancel ? '<p><button type="button" class="btn btn-ghost" data-cancel>Huỷ đơn</button></p>' : '') + '</div>') +
        (o.warranty_skus.length ? '<div class="order-box"><h2>Kích hoạt bảo hành</h2><p>Quét mã trên sản phẩm để bắt đầu tính bảo hành điện tử.</p>' + o.items.filter(function (i) { return o.warranty_skus.indexOf(i.sku) >= 0; }).map(function (i) { return '<div class="co-line acc-act"><span>' + esc(i.name) + '</span><a href="/bao-hanh/kich-hoat?sku=' + encodeURIComponent(i.sku) + '">Kích hoạt</a></div>'; }).join('') + '</div>' : '') +
        '<div class="acc-cols"><div class="order-box">' + Q.itemsBlock(o) + '<h2>Đã thanh toán</h2>' + (o.payments.length ? o.payments.map(function (p) { return payRow(p); }).join('') : '<p class="muted">Chưa ghi nhận khoản nào.</p>') +
        (o.remaining ? '<div class="co-line"><strong>Còn phải trả</strong><strong>' + fmt(o.remaining) + '</strong></div>' : '') + (o.on_credit ? '<p class="muted">Đơn ghi công nợ.</p>' : '') + '</div>' +
        '<div class="order-box">' + Q.shipBlock(o) + Q.addressBlock(o) + Q.stepsBlock(o) + '</div></div>';
      Q.bindReorder(body, o);
      var cb = $('[data-cancel]', body);
      if (cb) cb.addEventListener('click', function () {
        if (!confirm('Bạn chắc chắn muốn huỷ đơn này?')) return;
        clearErr(); cb.disabled = true;
        api('/me/orders/' + encodeURIComponent(code) + '/cancel', { method: 'POST' }).then(function () { toast('Đã huỷ đơn'); showOrder(); }).catch(function (e) { cb.disabled = false; showErr(e); });
      });
    }).catch(function (e) { body.innerHTML = '<p><a class="btn btn-ghost" href="/tai-khoan">← Đơn hàng của tôi</a></p>'; showErr(e); });
  }

  /* ───── Đại lý đặt hàng ───── */
  /* Dùng chung giỏ hàng của trang bán hàng (QPCart), nên hàng đã chọn ở đâu cũng nằm trong một đơn. */
  function showDealerOrder(me) {
    if (me.type !== 'dealer') { body.innerHTML = '<h1 class="page-title">Đặt hàng đại lý</h1>' + empty('Trang này dành cho tài khoản đại lý.', '<a class="btn btn-primary" href="/san-pham">Xem sản phẩm</a>'); return; }
    var C = window.QPCart, plain = function (s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase(); };
    api('/me/dealer/catalog').then(function (d) {
      var pct = d.group ? d.group.discount : 0, by = {}, filter = '', limit = 40, seq = 0, timer = 0, quoteOk = false;
      d.items.forEach(function (v) { v.key = plain(v.name + ' ' + v.sku); by[v.id] = v; });
      var sellable = function (v) { return v.price > 0 && (v.stock == null || v.stock > 0 || v.backorder); };
      var net = function (v) { return Math.round(v.price * (100 - pct) / 100); };
      // Hàng không còn bán thì bỏ khỏi giỏ để đơn không bị chặn ở bước sau; giá trong giỏ đổi sang giá đại lý.
      var before = C.read(), kept = before.filter(function (i) { return by[i.variantId] && by[i.variantId].price > 0; });
      kept.forEach(function (i) { i.dealer = true; i.price = by[i.variantId].price; delete i.maxQty; });
      if (before.length) C.write(kept);
      if (kept.length < before.length) toast('Đã bỏ ' + (before.length - kept.length) + ' sản phẩm không còn bán khỏi giỏ');
      var item = function (id) { return C.read().find(function (i) { return i.variantId === id; }); };

      var cats = d.items.map(function (v) { return v.category; }).filter(function (c, i, a) { return c && a.indexOf(c) === i; });
      var info = [];
      if (pct) info.push('Nhóm <strong>' + esc(d.group.name) + '</strong>: giá dưới đây đã trừ chiết khấu ' + pct + '%');
      if (d.credit) info.push('Công nợ ' + d.credit.days + ' ngày' + (d.credit.remaining != null ? ', hạn mức còn <strong>' + fmt(d.credit.remaining) + '</strong>' : ''));
      body.innerHTML = '<h1 class="page-title">Đặt hàng đại lý</h1>' + (info.length ? '<p class="muted dl-info">' + info.join('<br>') + '</p>' : '') +
        d.promotions.map(function (p) { return '<p class="dl-promo">Đang khuyến mãi: <strong>' + esc(p.name) + '</strong>' + (p.ends_at ? ', đến hết ' + day(p.ends_at) : '') + '</p>'; }).join('') +
        '<div class="dl-find"><input type="search" data-q placeholder="Tìm tên hoặc mã sản phẩm" aria-label="Tìm sản phẩm" autocomplete="off"><select data-cat aria-label="Danh mục"><option value="">Mọi danh mục</option>' + cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
        '<div class="sorts" role="group" aria-label="Lọc sản phẩm">' + [['', 'Tất cả'], ['promo', 'Khuyến mãi'], ['stock', 'Còn hàng'], ['picked', 'Đã chọn']].map(function (g) { return '<button type="button" data-filter="' + g[0] + '" aria-pressed="' + (g[0] === '') + '">' + g[1] + '</button>'; }).join('') + '</div>' +
        '<div class="dl-list" data-list></div><div class="dl-bar" data-bar hidden><div><small data-n></small><strong data-total></strong><small data-off></small></div><button type="button" class="btn btn-primary" data-go>Đặt hàng</button></div>';
      var list = $('[data-list]', body), bar = $('[data-bar]', body), go = $('[data-go]', body), q = $('[data-q]', body), cat = $('[data-cat]', body);

      var stockTag = function (v) {
        if (v.stock == null) return '<span class="dl-stock">Cửa hàng xác nhận tồn kho</span>';
        if (v.stock > 0) return '<span class="dl-stock in">Còn ' + v.stock + '</span>';
        return '<span class="dl-stock out">Hết hàng' + (v.backorder ? ', nhận đặt trước' : '') + '</span>';
      };
      var row = function (v) {
        var it = item(v.id), n = it ? it.quantity : 0, id = esc(v.id);
        return '<div class="dl-row' + (n ? ' on' : '') + '" data-row="' + id + '"><img src="' + esc(v.image || '/assets/placeholder.svg') + '" alt="" width="64" height="64" loading="lazy">' +
          '<div class="dl-t"><a href="/san-pham/' + esc(v.slug) + '?sku=' + encodeURIComponent(v.sku) + '">' + esc(v.name) + '</a><small>' + esc(v.sku) + '</small>' + (v.promotion ? '<small class="dl-tag">' + esc(v.promotion) + '</small>' : '') + '</div>' +
          '<div class="dl-p">' + (v.price > 0 ? '<strong>' + fmt(net(v)) + '</strong>' + (net(v) < v.retail ? '<small>Giá lẻ <s>' + fmt(v.retail) + '</s></small>' : '') : '<strong>Liên hệ báo giá</strong>') + stockTag(v) + '</div>' +
          (sellable(v) || n ? '<div class="qty"><button type="button" data-step="-1" aria-label="Bớt ' + esc(v.name) + '">−</button><input inputmode="numeric" maxlength="3" value="' + n + '" data-qty aria-label="Số lượng ' + esc(v.name) + '"><button type="button" data-step="1" aria-label="Thêm ' + esc(v.name) + '">+</button></div>' : '') +
          '<div class="dl-short" role="status" data-short>' + (it ? Q.shortage(it, { available: v.stock, backorder: v.backorder }).html : '') + '</div></div>';
      };
      function render() {
        var words = plain(q.value.trim()).split(/\s+/).filter(Boolean), picked = {};
        C.read().forEach(function (i) { picked[i.variantId] = true; });
        var found = d.items.filter(function (v) {
          return words.every(function (w) { return v.key.indexOf(w) >= 0; }) && (!cat.value || v.category === cat.value) &&
            (!filter || (filter === 'promo' ? v.price < v.list : filter === 'stock' ? v.stock > 0 : picked[v.id]));
        });
        list.innerHTML = found.length ? found.slice(0, limit).map(row).join('') + (found.length > limit ? '<button type="button" class="btn btn-ghost btn-block" data-more>Xem thêm ' + (found.length - limit) + ' sản phẩm</button>' : '') : empty(filter === 'picked' ? 'Chưa chọn sản phẩm nào.' : 'Không tìm thấy sản phẩm.');
      }
      function refreshRow(id) {
        var r = [].find.call(list.querySelectorAll('[data-row]'), function (x) { return x.getAttribute('data-row') === id; }); if (!r) return;
        var it = item(id), v = by[id];
        r.classList.toggle('on', !!it); $('[data-qty]', r).value = it ? it.quantity : 0;
        $('[data-short]', r).innerHTML = it ? Q.shortage(it, { available: v.stock, backorder: v.backorder }).html : '';
      }
      function setQty(id, n) {
        var items = C.read(), v = by[id], it = items.find(function (i) { return i.variantId === id; });
        n = Math.max(0, Math.min(999, n));
        if (!n) items = items.filter(function (i) { return i !== it; });
        else if (it) { it.quantity = n; if (it.wait !== n) delete it.wait; }
        else items.push({ variantId: id, sku: v.sku, slug: v.slug, name: v.name, price: v.price, image: v.image || '/assets/placeholder.svg', quantity: n, dealer: true });
        C.write(items); refreshRow(id); total();
      }
      /* Tổng tiền do máy chủ tính; cùng lúc cập nhật lại tồn kho mới nhất của các dòng đã chọn. */
      function total() {
        var items = C.read(); bar.hidden = !items.length; clearTimeout(timer); quoteOk = false; var mine = ++seq;
        if (!items.length) return;
        $('[data-n]', bar).textContent = items.length + ' mã, ' + items.reduce(function (s, i) { return s + i.quantity; }, 0) + ' sản phẩm';
        $('[data-total]', bar).textContent = 'Đang tính...'; $('[data-off]', bar).textContent = '';
        timer = setTimeout(function () {
          Q.postJson('/cart/quote', { items: items.map(function (i) { return { variantId: i.variantId, quantity: i.quantity }; }) }).then(function (r) {
            if (mine !== seq) return;
            quoteOk = true; clearErr();
            $('[data-total]', bar).textContent = fmt(r.subtotal - r.discount);
            $('[data-off]', bar).textContent = 'Chưa gồm phí giao' + (r.discount ? ', đã trừ chiết khấu ' + fmt(r.discount) : '');
            (r.stock || []).forEach(function (s) { var v = by[s.variantId]; if (v && v.stock !== s.available) { v.stock = s.available; refreshRow(v.id); } });
          }).catch(function (e) { if (mine === seq) { $('[data-total]', bar).textContent = 'Chưa tính được'; showErr(e); } });
        }, 350);
      }
      list.addEventListener('click', function (e) {
        var b = e.target.closest('[data-step]'), r = e.target.closest('[data-row]');
        if (b) { var it = item(r.getAttribute('data-row')); setQty(r.getAttribute('data-row'), (it ? it.quantity : 0) + Number(b.getAttribute('data-step'))); }
        else if (e.target.closest('[data-more]')) { limit += 40; render(); }
      });
      Q.onShortage(list, function (id) { refreshRow(id); total(); });
      list.addEventListener('focusin', function (e) { if (e.target.matches('[data-qty]')) e.target.select(); });
      list.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.matches('[data-qty]')) e.target.blur(); });
      list.addEventListener('change', function (e) {
        if (!e.target.matches('[data-qty]')) return;
        var id = e.target.closest('[data-row]').getAttribute('data-row'), raw = e.target.value.trim();
        if (/^\d{1,3}$/.test(raw)) setQty(id, Number(raw)); else { toast('Số lượng từ 0 đến 999'); refreshRow(id); }
      });
      q.addEventListener('input', function () { limit = 40; render(); });
      cat.addEventListener('change', function () { limit = 40; render(); });
      $('.sorts', body).addEventListener('click', function (e) {
        var b = e.target.closest('[data-filter]'); if (!b) return;
        this.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        filter = b.getAttribute('data-filter'); limit = 40; render();
      });
      go.addEventListener('click', function () {
        var items = C.read(), bad = items.filter(function (i) { return Q.shortage(i, { available: by[i.variantId].stock, backorder: by[i.variantId].backorder }).pending; });
        if (bad.length) {
          // Dòng thiếu có thể đang bị bộ lọc giấu: mở mục Đã chọn rồi đưa tới dòng đầu tiên.
          q.value = ''; cat.value = ''; $('[data-filter="picked"]', body).click(); limit = 999; render();
          toast(bad.length + ' mã không đủ hàng, anh chị chọn số lượng mua'); $('.short', list).scrollIntoView({ block: 'center' }); return;
        }
        if (!quoteOk) { toast('Đang tính lại giá, anh chị bấm lại sau giây lát'); return; }
        if (items.length > 100) { showErr({ message: 'Mỗi đơn tối đa 100 mã sản phẩm' }); return; }
        location.href = '/thanh-toan';
      });
      window.addEventListener('storage', function () { render(); total(); });
      render(); total();
    }).catch(function (e) { body.innerHTML = ''; showErr(e); });
  }

  /* ───── Giao hàng ───── */
  function showDelivery() {
    body.innerHTML = '<h1 class="page-title">Theo dõi giao hàng</h1><div class="acc-list" data-list></div><h2 class="acc-h2">Đã giao gần đây</h2><div class="acc-list" data-done></div>';
    var CARRIER = { store: 'Cửa hàng giao', ghn: 'GHN', ghtk: 'GHTK', viettelpost: 'Viettel Post' };
    pagedList($('[data-list]', body), function (p) { return api('/me/orders?group=delivery&page=' + p); }, function (o) {
      return '<div class="acc-ship">' + orderRow(o) + stepper(o.status) + (o.carrier ? '<p class="muted">' + esc(CARRIER[o.carrier] || o.carrier) + (o.tracking_code ? ' · Mã vận đơn <strong>' + esc(o.tracking_code) + '</strong>' : '') + '</p>' : '') + '</div>';
    }, empty('Không có đơn nào đang chờ giao.'));
    api('/me/orders?group=done').then(function (d) { $('[data-done]', body).innerHTML = d.rows.length ? d.rows.slice(0, 5).map(orderRow).join('') : empty('Chưa có đơn nào đã giao.'); }).catch(showErr);
  }

  /* ───── Thanh toán ───── */
  function showPayments() {
    body.innerHTML = '<h1 class="page-title">Thanh toán</h1><div data-due></div><h2 class="acc-h2">Lịch sử thanh toán</h2><div class="acc-list acc-pays" data-list></div>';
    pagedList($('[data-list]', body), function (p) {
      return api('/me/payments?page=' + p).then(function (d) {
        if (p === 1 && d.due.length) $('[data-due]', body).innerHTML = '<h2 class="acc-h2">Cần thanh toán</h2><div class="acc-list acc-pays">' + d.due.map(function (o) {
          return '<div class="acc-pay"><span><strong>Đơn <a href="' + orderUrl(o.code) + '">' + esc(o.code) + '</a></strong><small>' +
            (o.status === 'pending_payment' ? 'Chờ thanh toán' + (o.payment_expires_at ? ', trước ' + Q.when(o.payment_expires_at) : '') : 'Trả khi nhận hàng') + '</small></span><span class="acc-pay-r"><strong>' + fmt(o.remaining) + '</strong>' +
            (o.status === 'pending_payment' ? '<a class="btn btn-primary" href="' + orderUrl(o.code) + '">Thanh toán</a>' : '') + '</span></div>';
        }).join('') + '</div>';
        return d;
      });
    }, function (p) { return payRow(p, true); }, empty('Chưa có khoản thanh toán nào được ghi nhận.'));
  }

  /* ───── Bảo hành ───── */
  var CL = { received: 'Mới nhận', repairing: 'Đang sửa', done: 'Đã xong', rejected: 'Từ chối' };
  function showWarranty() {
    api('/me/warranties').then(function (d) {
      var html = '<div class="sec-head"><h1 class="page-title">Bảo hành của tôi</h1><a class="btn btn-primary" href="/bao-hanh/kich-hoat">Kích hoạt sản phẩm mới</a></div>';
      html += d.requests.map(function (r) {
        return '<div class="order-box acc-w"><div class="acc-w-h"><strong>' + esc(r.product) + '</strong>' + (r.status === 'pending' ? status('Chờ cửa hàng duyệt', 'on') : status('Chưa được chấp nhận', 'off')) + '</div><p class="muted">Serial ' + esc(r.serial) + ' · Gửi ngày ' + day(r.created_at) + (r.reject_reason ? '<br>Lý do: ' + esc(r.reject_reason) : '') + '</p></div>';
      }).join('');
      html += d.warranties.map(function (w) {
        var left = Math.ceil((w.expires_at - Date.now()) / 86400000), busy = w.claims.some(function (c) { return c.status === 'received' || c.status === 'repairing'; });
        return '<div class="order-box acc-w"><div class="acc-w-h"><strong>' + esc(w.product) + '</strong>' + (w.active ? status('Còn bảo hành', 'ok') : status('Hết bảo hành', 'off')) + '</div>' +
          '<p class="muted">Mã bảo hành ' + esc(w.code) + ' · Serial ' + esc(w.serial) + '<br>Từ ' + day(w.activated_at) + ' đến <strong>' + day(w.expires_at) + '</strong>' + (w.active ? ' (còn ' + left + ' ngày)' : '') + '</p>' +
          (w.claims.length ? '<ul class="acc-claims">' + w.claims.map(function (c) { return '<li>' + day(c.created_at) + ' · <strong>' + esc(CL[c.status] || c.status) + '</strong>: ' + esc(c.description) + (c.resolution ? '<br>Kết quả: ' + esc(c.resolution) : '') + '</li>'; }).join('') + '</ul>' : '') +
          (w.active && !busy ? '<details class="acc-claim"><summary>Gửi yêu cầu bảo hành</summary><form class="track-form" data-claim="' + esc(w.code) + '"><label>Mô tả lỗi<textarea name="description" rows="3" required minlength="10" maxlength="1000"></textarea></label><button class="btn btn-primary" type="submit">Gửi yêu cầu</button></form></details>' : '') + '</div>';
      }).join('');
      if (!d.requests.length && !d.warranties.length) html += empty('Chưa có sản phẩm nào trong tài khoản.');
      html += linkBox('Thêm sản phẩm đã kích hoạt', 'Sản phẩm do cửa hàng kích hoạt hoặc kích hoạt khi chưa đăng nhập thì thêm bằng số serial và số điện thoại đã đăng ký.', '<label>Số serial<input name="serial" required autocomplete="off" autocapitalize="characters"></label><label>Số điện thoại đã đăng ký<input name="phone" type="tel" inputmode="tel" required></label>', 'Thêm sản phẩm');
      body.innerHTML = html;
      onSubmit($('.acc-link form', body), function (f) { return Q.postJson('/me/warranties/link', { serial: f.serial.value.trim(), phone: f.phone.value.trim() }).then(function () { toast('Đã thêm sản phẩm'); showWarranty(); }); });
      body.querySelectorAll('[data-claim]').forEach(function (form) {
        onSubmit(form, function (f) { return Q.postJson('/me/warranties/' + encodeURIComponent(form.getAttribute('data-claim')) + '/claims', { description: f.description.value }).then(function () { toast('Đã gửi yêu cầu bảo hành'); showWarranty(); }); });
      });
    }).catch(function (e) { body.innerHTML = ''; showErr(e); });
  }

  /* ───── Thông tin cá nhân ───── */
  function showProfile(me) {
    var a = me.address || {};
    body.innerHTML = '<h1 class="page-title">Thông tin cá nhân</h1>' + (qs.get('moi') ? '<div class="order-box box-ok" role="status"><strong>Tạo tài khoản thành công!</strong> Điền thông tin dưới đây để lần sau đặt hàng nhanh hơn.</div>' : '') +
      '<form class="track-form order-box" data-profile novalidate><label>Email<input value="' + esc(me.email) + '" readonly></label>' +
      '<label>Họ tên<input name="name" autocomplete="name" value="' + esc(me.name || '') + '"></label><label>Số điện thoại<input name="phone" type="tel" inputmode="tel" autocomplete="tel" value="' + esc(me.phone || '') + '"></label>' +
      '<h2>Địa chỉ giao hàng</h2><label>Tỉnh/Thành phố<select name="provinceCode"><option value="">Chọn tỉnh/thành</option>' + $('[data-provinces]', root).innerHTML + '</select></label>' +
      '<label>Phường/Xã<input name="ward" autocomplete="address-level3" value="' + esc(a.ward || '') + '"></label><label>Số nhà, tên đường<input name="street" autocomplete="street-address" value="' + esc(a.street || '') + '"></label>' +
      '<div class="acc-acts"><button class="btn btn-primary" type="submit">Lưu thông tin</button></div></form><p><button type="button" class="btn btn-ghost" data-logout>Đăng xuất</button></p>';
    var f = $('[data-profile]', body); f.provinceCode.value = a.provinceCode || '';
    onSubmit(f, function (e) {
      // Bỏ trống cả ba ô địa chỉ nghĩa là chưa muốn lưu địa chỉ.
      var ad = { provinceCode: e.provinceCode.value, ward: e.ward.value.trim(), street: e.street.value.trim() };
      return Q.putJson('/me', { name: e.name.value.trim(), phone: e.phone.value.trim(), address: ad.provinceCode || ad.ward || ad.street ? ad : null }).then(function (m) { toast('Đã lưu thông tin'); who(m); });
    });
    $('[data-logout]', body).addEventListener('click', logout);
  }

  function who(me) { $('[data-account-who]', nav).innerHTML = '<strong>' + esc(me.name || 'Khách hàng') + '</strong><small>' + esc(me.email) + '</small>'; }
  function start() {
    if (!Q.token()) { api('/auth/options').then(showLogin).catch(showErr); return; }
    api('/me').then(function (me) {
      root.classList.remove('acc-out'); nav.hidden = false; who(me);
      if (me.type === 'dealer') { nav.classList.add('acc-nav-dl'); $('[data-dealer-only]', nav).hidden = false; }
      if (code) showOrder();
      else ({ dealer: showDealerOrder, orders: showOrders, delivery: showDelivery, payments: showPayments, warranty: showWarranty, profile: showProfile })[view](me);
    }).catch(function (e) { body.innerHTML = ''; showErr(e); });
  }
  start();
})();
