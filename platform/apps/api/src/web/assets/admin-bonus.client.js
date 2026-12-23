// Thiết lập lương thưởng: ví dụ tính thử ngay khi gõ. Cách làm tròn giống resultOf trên máy chủ.
(function () {
  function vnd(n) { return n.toLocaleString('vi-VN') + 'đ'; }
  function num(s) { return Number(String(s).replace(/\./g, '')) || 0; }
  function rate(s) { return Number(String(s).trim().replace(',', '.')) || 0; }
  document.querySelectorAll('form[data-plan]').forEach(function (f) {
    var box = f.querySelector('[data-example]');
    function paint() {
      var v = function (k) { return f.elements[k].value; };
      var hit = num(v('hit_from')), over = num(v('over_from')), pct = rate(v('hit_rate')), base = num(v('base_salary'));
      box.hidden = !(hit > 0 && over > hit && pct > 0);
      if (box.hidden) return;
      var rev = hit + 1e7 < over ? hit + 1e7 : hit, bonus = Math.round(rev * Math.round(pct * 100) / 10000);
      box.children[0].textContent = 'Ví dụ: thu được ' + vnd(rev) + ' trong tháng';
      box.children[1].textContent = 'Đạt mục tiêu, thưởng ' + pct.toLocaleString('vi-VN') + '% × ' + vnd(rev) + ' = ' + vnd(bonus) + '. Tổng nhận ' + vnd(base + bonus) + '.';
    }
    f.addEventListener('input', paint);
    paint();
  });
})();
