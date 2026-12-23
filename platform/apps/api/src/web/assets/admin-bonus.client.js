// Thiết lập lương thưởng: đổi cách tính thì đổi chữ và đơn vị trên form, kèm ví dụ tính thử ngay khi gõ. Cách làm tròn giống resultOf trên máy chủ.
(function () {
  var KEYS = ['min_from', 'hit_from', 'over_from', 'min_rate', 'hit_rate', 'over_rate'];
  function vn(n) { return n.toLocaleString('vi-VN'); }
  function vnd(n) { return vn(n) + 'đ'; }
  function num(s) { return Number(String(s).replace(/\./g, '')) || 0; }
  function rate(s) { return Number(String(s).trim().replace(',', '.')) || 0; }
  document.querySelectorAll('form[data-plan]').forEach(function (f) {
    var box = f.querySelector('[data-example]'), sel = f.elements.basis, last = sel.value, kept = {};
    // Mỗi cách tính giữ số riêng: đổi qua đổi lại không mất số đã gõ, cũng không lấy nhầm tiền làm số đơn.
    function swap() {
      var t = JSON.parse(sel.selectedOptions[0].getAttribute('data-text')), sales = sel.value === 'sales', saved = kept[sel.value] || {};
      kept[last] = {}; KEYS.forEach(function (k) { kept[last][k] = f.elements[k].value; }); last = sel.value;
      ['from', 'rate', 'note'].forEach(function (k) { f.querySelector('[data-t="' + k + '"]').textContent = t[k]; });
      KEYS.forEach(function (k, i) {
        var el = f.elements[k], isRate = i > 2;
        el.value = saved[k] || ''; el.placeholder = (isRate ? t.phRate : t.phFrom)[i % 3];
        el.parentNode.setAttribute('data-u', isRate ? t.ru : t.fu);
        if (isRate) el.toggleAttribute('data-money', !sales);
      });
    }
    function paint() {
      var v = function (k) { return f.elements[k].value; };
      var by = sel.value, orders = by === 'delivery' || by === 'packing';
      var hit = num(v('hit_from')), over = num(v('over_from')), r = by === 'sales' ? rate(v('hit_rate')) : num(v('hit_rate')), base = num(v('base_salary'));
      box.hidden = !(hit > 0 && over > hit && r > 0);
      if (box.hidden) return;
      var more = hit + (orders ? Math.max(1, Math.round(hit * 0.07)) : 1e7), x = more < over ? more : hit;
      var bonus = by === 'sales' ? Math.round(x * Math.round(r * 100) / 10000) : by === 'store' ? r : x * r;
      box.children[0].textContent = 'Ví dụ: ' + (orders ? (by === 'delivery' ? 'giao xong ' : 'đóng gói xong ') + vn(x) + ' đơn' : (by === 'store' ? 'cửa hàng thu được ' : 'thu được ') + vnd(x)) + ' trong tháng';
      box.children[1].textContent = 'Đạt mục tiêu, thưởng ' + (by === 'store' ? '' : (orders ? vnd(r) + ' × ' + vn(x) + ' đơn' : vn(r) + '% × ' + vnd(x)) + ' = ') + vnd(bonus) + '. Tổng nhận ' + vnd(base + bonus) + '.';
    }
    sel.addEventListener('change', function () { swap(); paint(); });
    f.addEventListener('input', paint);
    paint();
  });
})();
