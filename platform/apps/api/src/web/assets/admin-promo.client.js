// Khuyến mãi: hiện đúng ô cần nhập, tạo mã tự động, thêm dấu chấm hàng nghìn, tìm sản phẩm, chép mã.
(function () {
  var form = document.querySelector('[data-pm-form]');

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-copy]') : null;
    if (!b || !navigator.clipboard) return;
    var code = b.getAttribute('data-copy');
    navigator.clipboard.writeText(code).then(function () {
      b.textContent = 'Đã chép';
      setTimeout(function () { b.textContent = code; }, 1200);
    }).catch(function () {});
  });
  if (!form) return;

  // data-show="kind=percent,amount": chỉ hiện khi lựa chọn "kind" là một trong các giá trị đó.
  function sync() {
    form.querySelectorAll('[data-show]').forEach(function (el) {
      var rule = el.getAttribute('data-show').split('=');
      var on = form.querySelector('input[name="' + rule[0] + '"]:checked');
      el.hidden = !on || rule[1].split(',').indexOf(on.value) < 0;
    });
  }
  form.addEventListener('change', sync);

  function dots(input) {
    var d = input.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    input.value = d.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  form.querySelectorAll('[data-money]').forEach(function (i) { dots(i); i.addEventListener('input', function () { dots(i); }); });

  var gen = form.querySelector('[data-gen-code]');
  if (gen) {
    gen.hidden = false;
    gen.addEventListener('click', function () {
      // Bỏ các ký tự dễ đọc nhầm: 0 O 1 I L
      var abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', out = 'TYK';
      crypto.getRandomValues(new Uint32Array(6)).forEach(function (n) { out += abc[n % abc.length]; });
      form.elements.code.value = out;
    });
  }

  function plain(s) { return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'); }
  form.querySelectorAll('[data-pick]').forEach(function (box) {
    var rows = [].slice.call(box.querySelectorAll('.pm-pick-list label'));
    var search = box.querySelector('[data-pick-search]');
    function count() { var n = box.querySelectorAll('input[type=checkbox]:checked').length; box.querySelector('[data-pick-count]').textContent = n ? '(đã chọn ' + n + ')' : ''; }
    box.addEventListener('change', count); count();
    if (!search) return;
    search.hidden = false;
    search.addEventListener('keydown', function (e) { if (e.key === 'Enter') e.preventDefault(); });
    search.addEventListener('input', function () {
      var words = plain(search.value).split(/\s+/).filter(Boolean), any = false;
      rows.forEach(function (r) {
        var t = plain(r.textContent), ok = words.every(function (w) { return t.indexOf(w) >= 0; });
        r.hidden = !ok; any = any || ok;
      });
      box.querySelector('[data-pick-empty]').hidden = any;
    });
  });
  sync();
})();
