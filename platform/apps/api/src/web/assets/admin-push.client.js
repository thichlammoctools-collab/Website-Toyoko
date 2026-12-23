// Thông báo ra màn hình điện thoại cho nhân viên. Mỗi lần đăng nhập lại thì gắn máy này với phiên mới, vì đăng xuất đã gỡ.
(function () {
  var BASE = '/quan-tri/doanh-thu-cua-toi/';
  var csrf = (document.querySelector('input[name="_csrf"]') || {}).value;
  var card = document.querySelector('[data-push]');
  var text = card && card.querySelector('[data-push-text]'), on = card && card.querySelector('[data-push-on]'), off = card && card.querySelector('[data-push-off]'), test = card && card.querySelector('[data-push-test]');
  function say(t, showOn, showOff) { if (!card) return; card.hidden = false; if (t) text.textContent = t; on.hidden = !showOn; off.hidden = test.hidden = !showOff; }
  if (!csrf) return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    return say(ios ? 'Trên iPhone: mở trang này bằng Safari, bấm Chia sẻ, chọn "Thêm vào MH chính". Sau đó mở ứng dụng từ màn hình chính và bật thông báo ở đây.' : 'Trình duyệt này không nhận được thông báo. Anh chị mở bằng Chrome trên điện thoại để bật.', false, false);
  }
  function post(path, data) { data._csrf = csrf; return fetch(BASE + path, { method: 'POST', credentials: 'same-origin', body: new URLSearchParams(data) }).then(function (r) { if (!r.ok || r.redirected) throw new Error('save'); }); }
  function b64(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function save(s) { return post('bat-thong-bao', { endpoint: s.endpoint, p256dh: b64(s.getKey('p256dh')), auth: b64(s.getKey('auth')) }).then(function () { localStorage.setItem('push-sync', csrf.slice(0, 12)); }); }
  var ready = function () { say('Máy này đang nhận thông báo lương thưởng.', false, true); };
  var ask = function () { say(text && text.getAttribute('data-push-text'), true, false); };
  var blocked = function () { say('Thông báo đang bị chặn trên máy này. Anh chị mở cài đặt của trình duyệt, cho phép thông báo cho trang này rồi tải lại.', false, false); };
  var reg = navigator.serviceWorker.register('/sw.js').then(function () { return navigator.serviceWorker.ready; });
  reg.then(function (r) { return r.pushManager.getSubscription(); }).then(function (s) {
    if (Notification.permission === 'denied') return blocked();
    if (!s) return ask();
    if (localStorage.getItem('push-sync') === csrf.slice(0, 12)) return ready();
    return save(s).then(ready);
  }).catch(ask);
  if (!card) return;
  on.addEventListener('click', function () {
    on.disabled = true;
    Notification.requestPermission().then(function (p) {
      if (p === 'denied') return blocked();
      if (p !== 'granted') return;
      return Promise.all([reg, fetch(BASE + 'khoa-thong-bao', { credentials: 'same-origin' }).then(function (r) { return r.json(); })]).then(function (x) {
        var k = atob(x[1].key.replace(/-/g, '+').replace(/_/g, '/')), key = new Uint8Array(k.length);
        for (var i = 0; i < k.length; i++) key[i] = k.charCodeAt(i);
        return x[0].pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      }).then(save).then(ready);
    }).catch(function () { say('Chưa bật được thông báo. Anh chị kiểm tra mạng rồi bấm lại.', true, false); }).then(function () { on.disabled = false; });
  });
  test.addEventListener('click', function () {
    test.disabled = true;
    reg.then(function (r) { return r.pushManager.getSubscription(); }).then(function (s) {
      if (!s) return ask();
      return fetch(BASE + 'thu-thong-bao', { method: 'POST', credentials: 'same-origin', body: new URLSearchParams({ _csrf: csrf, endpoint: s.endpoint }) }).then(function (r) { return r.json(); })
        .then(function (r) { say(r.ok ? 'Đã gửi. Thông báo thử sẽ hiện trên máy này trong vài giây.' : r.error, false, true); });
    }).catch(function () { say('Chưa gửi được thông báo thử. Anh chị kiểm tra mạng rồi bấm lại.', false, true); }).then(function () { test.disabled = false; });
  });
  off.addEventListener('click', function () {
    reg.then(function (r) { return r.pushManager.getSubscription(); }).then(function (s) {
      if (!s) return ask();
      return post('tat-thong-bao', { endpoint: s.endpoint }).then(function () { return s.unsubscribe(); }).then(function () { localStorage.removeItem('push-sync'); ask(); });
    }).catch(function () { say('Chưa tắt được thông báo. Anh chị kiểm tra mạng rồi bấm lại.', false, true); });
  });
})();
