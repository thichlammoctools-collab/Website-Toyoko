// Pop up ghi nhận thanh toán: thêm hoặc bỏ dòng hình thức, tự chấm hàng nghìn, tính số còn phải thu.
(function () {
  var MAX = 5;
  function num(s) { return Number(String(s).replace(/\D/g, '')) || 0; }
  function vnd(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function lines(form) { return form.querySelectorAll('[data-pay-line]'); }
  function amounts(form) { return form.querySelectorAll('input[name=amount]'); }
  function sum(form) { return [].reduce.call(amounts(form), function (s, i) { return s + num(i.value); }, 0); }
  function refresh(form) {
    var due = num(form.getAttribute('data-due')), left = due - sum(form), n = lines(form).length;
    var out = form.querySelector('[data-pay-sum]');
    out.textContent = left < 0 ? 'Vượt ' + vnd(-left) + 'đ so với số còn phải thu' : 'Còn phải thu ' + vnd(left) + 'đ';
    out.classList.toggle('err', left < 0);
    form.classList.toggle('many', n > 1);
    form.querySelector('[data-pay-add]').hidden = n >= MAX;
  }
  function init(form) {
    form.addEventListener('input', function (e) {
      if (e.target.name === 'amount') {
        var v = e.target.value.replace(/\D/g, '').replace(/^0+/, '');
        e.target.value = vnd(v);
      }
      refresh(form);
    });
    form.addEventListener('change', function (e) {
      if (!e.target.hasAttribute('data-pay-target')) return;
      var due = e.target.selectedOptions[0].getAttribute('data-due');
      form.setAttribute('data-due', due);
      // Chọn một đơn thì điền sẵn số còn nợ của đơn; công nợ tổng thì để nhân viên tự nhập
      if (lines(form).length === 1) amounts(form)[0].value = e.target.value ? vnd(due) : '';
      refresh(form);
    });
    form.addEventListener('click', function (e) {
      if (e.target.closest('[data-pay-add]')) {
        var all = lines(form), last = all[all.length - 1], row = last.cloneNode(true);
        [].forEach.call(row.querySelectorAll('input'), function (i) { i.value = ''; i.required = false; });
        var used = [].map.call(form.querySelectorAll('select[name=method]'), function (s) { return s.value; });
        var sel = row.querySelector('select'), free = [].find.call(sel.options, function (o) { return used.indexOf(o.value) < 0; });
        if (free) sel.value = free.value;
        var left = num(form.getAttribute('data-due')) - sum(form);
        if (left > 0) row.querySelector('input[name=amount]').value = vnd(left);
        last.after(row);
        row.querySelector('input[name=amount]').focus();
        refresh(form);
      }
      var rm = e.target.closest('[data-pay-remove]');
      if (rm && lines(form).length > 1) { rm.closest('[data-pay-line]').remove(); amounts(form)[0].required = true; refresh(form); }
    });
    refresh(form);
  }
  [].forEach.call(document.querySelectorAll('[data-pay]'), init);
})();
