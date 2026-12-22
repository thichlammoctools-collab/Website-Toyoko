// Phân công sale: đếm số đại lý đang tích và ô "chọn tất cả". Thanh gán hiện ra bằng CSS (:has).
(function () {
  var all = document.querySelector('[data-all]'), form = document.getElementById('sa-many');
  if (!form) return;
  var boxes = Array.prototype.slice.call(document.querySelectorAll('.sa-ck input[name="id"]'));
  function sync() {
    var n = boxes.filter(function (b) { return b.checked; }).length;
    form.querySelector('[data-picked]').textContent = 'Đã chọn ' + n + ' đại lý';
    form.querySelector('.btn.primary').textContent = 'Gán ' + n + ' đại lý';
    if (all) { all.checked = n > 0 && n === boxes.length; all.indeterminate = n > 0 && n < boxes.length; }
  }
  if (all) all.addEventListener('change', function () { boxes.forEach(function (b) { b.checked = all.checked; }); sync(); });
  boxes.forEach(function (b) { b.addEventListener('change', sync); });
  form.addEventListener('reset', function () { setTimeout(sync); });
  sync();
})();
