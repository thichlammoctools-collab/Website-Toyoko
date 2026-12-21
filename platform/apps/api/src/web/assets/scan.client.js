// Quét mã vạch bằng camera. Dùng bộ đọc có sẵn của trình duyệt (Chrome Android), nếu không có thì tải thư viện ZXing.
(function () {
  var FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'];

  function nativeReader() {
    if (!('BarcodeDetector' in window)) return Promise.resolve(null);
    return window.BarcodeDetector.getSupportedFormats().then(function (have) {
      var use = FORMATS.filter(function (f) { return have.indexOf(f) >= 0; });
      if (use.indexOf('ean_13') < 0) return null;
      var d = new window.BarcodeDetector({ formats: use });
      return function (video) { return d.detect(video).then(function (r) { return r.length ? r[0].rawValue : null; }); };
    }).catch(function () { return null; });
  }
  function zxingReader() {
    return new Promise(function (ok, fail) {
      if (window.ZXing) return ok();
      var s = document.createElement('script'); s.src = '/assets/zxing.js?v=1'; s.onload = ok;
      s.onerror = function () { s.remove(); fail(new Error('Không tải được bộ đọc mã, kiểm tra kết nối mạng')); };
      document.head.appendChild(s);
    }).then(function () {
      var Z = window.ZXing, hints = new Map(), canvas = document.createElement('canvas');
      hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, FORMATS.map(function (f) { return Z.BarcodeFormat[f.toUpperCase()]; }));
      hints.set(Z.DecodeHintType.TRY_HARDER, true);
      var reader = new Z.MultiFormatReader(); reader.setHints(hints);
      return function (video) {
        var k = Math.min(1, 1000 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
        canvas.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, canvas.width, canvas.height);
        try { return Promise.resolve(reader.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)))).getText()); }
        catch (e) { return Promise.resolve(null); } // khung hình này không có mã
      };
    });
  }
  function cameraError(e) {
    if (e.name === 'NotAllowedError') return 'Chưa được phép dùng camera. Mở cài đặt trang web của trình duyệt và cho phép Camera.';
    if (e.name === 'NotFoundError') return 'Thiết bị này không có camera.';
    if (e.name === 'NotReadableError') return 'Camera đang được ứng dụng khác sử dụng.';
    return e.message || 'Không mở được camera.';
  }

  /** onCode(mã) trả về { ok, text } để hiện lên màn hình quét. once: đọc được mã đầu tiên thì đóng. */
  window.openScanner = function (onCode, once) {
    var box = document.createElement('dialog'); box.className = 'scan'; box.setAttribute('aria-label', 'Quét mã vạch');
    var video = document.createElement('video'); video.muted = true; video.playsInline = true;
    var frame = document.createElement('div'); frame.className = 'scan-frame';
    var msg = document.createElement('p'); msg.className = 'scan-msg'; msg.setAttribute('role', 'status'); msg.textContent = 'Đang mở camera…';
    var close = document.createElement('button'); close.type = 'button'; close.className = 'scan-close'; close.textContent = 'Xong';
    [video, frame, msg, close].forEach(function (n) { box.appendChild(n); });
    document.body.appendChild(box); box.showModal();
    var stream = null, open = true, last = '', lastSeen = 0;
    box.addEventListener('close', function () { open = false; if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); box.remove(); });
    close.addEventListener('click', function () { box.close(); });

    function hit(code) {
      var now = Date.now(), repeat = code === last && now - lastSeen < 1500;
      last = code; lastSeen = now;
      if (repeat) return; // vẫn đang chĩa vào cùng một mã: đưa ra rồi đưa lại mới tính thêm
      var r = onCode(code) || { ok: true, text: code };
      msg.textContent = r.text;
      if (navigator.vibrate) navigator.vibrate(r.ok ? 80 : [60, 60, 60]);
      frame.classList.toggle('hit', r.ok); setTimeout(function () { frame.classList.remove('hit'); }, 600);
      if (once) box.close();
    }
    function loop(read) {
      if (!open) return;
      var next = function () { setTimeout(function () { loop(read); }, 120); };
      if (video.readyState < 2) return next();
      read(video).then(function (code) { if (open && code) hit(code.trim()); }).catch(function () { /* khung hình lỗi: thử khung sau */ }).then(next);
    }
    if (!navigator.mediaDevices) { msg.textContent = 'Trình duyệt này không mở được camera.'; return; }
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }).then(function (s) {
      stream = s;
      if (!open) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      video.srcObject = s;
      return video.play().then(nativeReader).then(function (r) { return r || zxingReader(); }).then(function (read) { msg.textContent = 'Đưa mã vạch vào khung'; loop(read); });
    }).catch(function (e) { if (open) msg.textContent = cameraError(e); });
  };

  // Nút "Quét" cạnh ô nhập (trang sản phẩm): đọc một mã rồi điền vào ô
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-scan-into]');
    if (!b) return;
    var input = document.getElementById(b.getAttribute('data-scan-into'));
    window.openScanner(function (code) { input.value = code; input.dispatchEvent(new Event('input', { bubbles: true })); }, true);
  });
})();
