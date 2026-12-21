// Tự nén ảnh trước khi tải lên: đổi sang WebP, cạnh dài tối đa 1600px (form đặt data-webp="số" để đổi). Lỗi thì gửi nguyên bản (máy chủ vẫn kiểm tra).
(function () {
  var QUALITY = 0.8;
  function toWebp(file, max) {
    return new Promise(function (resolve) {
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return resolve(file);
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(url);
        var k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        if (file.type === 'image/webp' && k === 1) return resolve(file);
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) {
          if (!b || b.type !== 'image/webp' || b.size >= file.size) return resolve(file);
          resolve(new File([b], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp' }));
        }, 'image/webp', QUALITY);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.hasAttribute || !form.hasAttribute('data-webp') || form.__done) return;
    if (form.__busy) return e.preventDefault(); // đang nén, bấm lần nữa không gửi trùng
    var inputs = [].filter.call(form.querySelectorAll('input[type=file]'), function (i) { return i.files && i.files[0]; });
    if (!inputs.length || !window.DataTransfer) return;
    e.preventDefault();
    form.__busy = true;
    var max = Number(form.getAttribute('data-webp')) || 1600;
    Promise.all(inputs.map(function (input) {
      return toWebp(input.files[0], max).then(function (f) { var dt = new DataTransfer(); dt.items.add(f); input.files = dt.files; });
    })).then(function () { form.__done = true; form.submit(); });
  });
})();

// Xác nhận trước khi xoá: form có data-confirm thì hỏi lại, bấm Huỷ là dừng.
(function () {
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (form.hasAttribute && form.hasAttribute('data-confirm') && !window.confirm(form.getAttribute('data-confirm'))) e.preventDefault();
  });
})();
