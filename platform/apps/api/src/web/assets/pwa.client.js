// Đăng ký service worker và hiện nút "Cài ứng dụng" khi trình duyệt cho phép.
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
let deferred = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  if (localStorage.getItem('pwa-dismissed')) return;
  deferred = e;
  const bar = document.createElement('div');
  bar.setAttribute('style', 'position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;background:#111;color:#fff;border-radius:12px;padding:12px 14px;display:flex;gap:10px;align-items:center;font:15px sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3)');
  bar.innerHTML = '<span style="flex:1">Cài ứng dụng lên màn hình chính để mở nhanh hơn</span><button id="pwa-yes" style="background:#d70000;color:#fff;border:0;border-radius:8px;padding:8px 14px;font-size:15px">Cài</button><button id="pwa-no" aria-label="Đóng" style="background:none;color:#fff;border:0;font-size:20px">×</button>';
  document.body.appendChild(bar);
  bar.querySelector('#pwa-yes').onclick = async () => { bar.remove(); deferred.prompt(); await deferred.userChoice; deferred = null; };
  bar.querySelector('#pwa-no').onclick = () => { localStorage.setItem('pwa-dismissed', '1'); bar.remove(); };
});
