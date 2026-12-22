// Chạy trước khi vẽ trang để menu đã thu gọn không bị nháy.
try { if (localStorage.getItem('ad-menu') === 'mini') document.documentElement.classList.add('ad-small'); } catch (e) { /* không đọc được thì để menu mở */ }
