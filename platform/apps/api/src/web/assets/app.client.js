/* Toyoko Quang Phú – JavaScript nhẹ cho trang khách: giỏ hàng (lưu trên máy), ảnh, số lượng. */
(function () {
  'use strict';
  var KEY = 'toyoko_cart_v1';
  var fmt = function (n) { return n > 0 ? new Intl.NumberFormat('vi-VN').format(n) + 'đ' : 'Liên hệ'; };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  function read() { try { var v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function write(items) { localStorage.setItem(KEY, JSON.stringify(items)); renderCount(); }
  function add(item, qty) {
    var items = read();
    var found = items.find(function (i) { return i.variantId === item.variantId; });
    if (found) found.quantity = Math.min(99, found.quantity + qty);
    else items.push(Object.assign({}, item, { quantity: qty }));
    write(items);
  }
  function renderCount() {
    var n = read().reduce(function (s, i) { return s + i.quantity; }, 0);
    document.querySelectorAll('[data-cart-count]').forEach(function (el) { el.textContent = n > 99 ? '99+' : String(n); el.hidden = n === 0; });
  }
  function toast(msg) {
    var t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2200);
  }
  function qtyValue() { var i = document.querySelector('[data-qty-input]'); var n = i ? parseInt(i.value, 10) : 1; return n >= 1 && n <= 99 ? n : 1; }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-add-to-cart],[data-buy-now],[data-qty-inc],[data-qty-dec],[data-gallery-thumb],[data-cart-remove],[data-cart-inc],[data-cart-dec]');
    if (!t) return;
    if (t.hasAttribute('data-add-to-cart')) { add(JSON.parse(t.getAttribute('data-add-to-cart')), qtyValue()); toast('Đã thêm vào giỏ hàng'); }
    else if (t.hasAttribute('data-buy-now')) { add(JSON.parse(t.getAttribute('data-buy-now')), qtyValue()); location.href = '/gio-hang'; }
    else if (t.hasAttribute('data-qty-inc') || t.hasAttribute('data-qty-dec')) {
      var input = document.querySelector('[data-qty-input]');
      input.value = Math.max(1, Math.min(99, qtyValue() + (t.hasAttribute('data-qty-inc') ? 1 : -1)));
    } else if (t.hasAttribute('data-gallery-thumb')) {
      var main = document.querySelector('[data-gallery-main]'); if (main) main.src = t.getAttribute('data-gallery-thumb');
      document.querySelectorAll('[data-gallery-thumb]').forEach(function (b) { b.classList.toggle('on', b === t); });
    } else {
      var id = t.getAttribute('data-id'); var items = read();
      var it = items.find(function (i) { return i.variantId === id; }); if (!it) return;
      if (t.hasAttribute('data-cart-remove')) items = items.filter(function (i) { return i !== it; });
      else it.quantity = Math.max(1, Math.min(99, it.quantity + (t.hasAttribute('data-cart-inc') ? 1 : -1)));
      write(items); renderCart();
    }
  });

  function renderCart() {
    var list = document.querySelector('[data-cart-list]'); if (!list) return;
    var items = read(); var summary = document.querySelector('[data-cart-summary]');
    if (!items.length) { list.innerHTML = '<div class="empty">Giỏ hàng đang trống. <a href="/san-pham">Xem sản phẩm</a></div>'; summary.hidden = true; return; }
    list.innerHTML = items.map(function (i) {
      return '<div class="cart-item"><a href="/san-pham/' + esc(i.slug) + '"><img src="' + esc(i.image) + '" alt=""></a>' +
        '<div><h3><a href="/san-pham/' + esc(i.slug) + '">' + esc(i.name) + '</a></h3><div class="price">' + fmt(i.price) + '</div>' +
        '<button class="rm" data-cart-remove data-id="' + esc(i.variantId) + '">Xoá</button></div>' +
        '<div class="qty"><button data-cart-dec data-id="' + esc(i.variantId) + '" aria-label="Giảm">−</button><input value="' + i.quantity + '" readonly aria-label="Số lượng"><button data-cart-inc data-id="' + esc(i.variantId) + '" aria-label="Tăng">+</button></div></div>';
    }).join('');
    summary.hidden = false;
    document.querySelector('[data-cart-subtotal]').textContent = fmt(items.reduce(function (s, i) { return s + i.price * i.quantity; }, 0));
  }

  renderCount(); renderCart();
  window.addEventListener('storage', function (e) { if (e.key === KEY) { renderCount(); renderCart(); } });
})();
