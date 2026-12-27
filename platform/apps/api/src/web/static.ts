import { Hono } from 'hono';
import appCss from './assets/app.css';
import adminCss from './assets/admin.css';
import promoCss from './assets/admin-promo.css';
import reportCss from './assets/admin-report.css';
import staffCss from './assets/admin-staff.css';
import salesCss from './assets/admin-sales.css';
import bonusCss from './assets/admin-bonus.css';
import bonusJs from './assets/admin-bonus.client.js';
import pushJs from './assets/admin-push.client.js';
import salesJs from './assets/admin-sales.client.js';
import settingsCss from './assets/admin-settings.css';
import shopConfigJs from './assets/shop-config.client.js';
import promoJs from './assets/admin-promo.client.js';
import appJs from './assets/app.client.js';
import accountCss from './assets/account.css';
import accountJs from './assets/account.client.js';
import adminJs from './assets/admin.client.js';
import postCss from './assets/admin-post.css';
import postJs from './assets/post-form.client.js';
import adminMenuJs from './assets/admin-menu.client.js';
import orderNewCss from './assets/order-new.css';
import orderNewJs from './assets/order-new.client.js';
import orderPrintCss from './assets/order-print.css';
import orderPrintJs from './assets/order-print.client.js';
import orderScanJs from './assets/order-scan.client.js';
import scanCss from './assets/scan.css';
import scanJs from './assets/scan.client.js';
import zxingJs from '@zxing/library/umd/index.min.js';
import stockCss from './assets/admin-stock.css';
import stockJs from './assets/admin-stock.client.js';
import productJs from './assets/product-form.client.js';
import warrantyScanJs from './assets/warranty-scan.client.js';
import webpJs from './assets/webp.client.js';
import paymentJs from './assets/admin-payment.client.js';
import pwaJs from './assets/pwa.client.js';
import iosCss from './assets/ios-install.css';
import iosJs from './assets/ios-install.client.js';
import swJs from './assets/sw.client.js';
import favicon from './assets/favicon.svg';
import placeholder from './assets/placeholder.svg';
import logoSvg from './assets/logo.svg';
import logo from './assets/logo.png';
import touchIcon from './assets/apple-touch-icon.png';
import logo512 from './assets/logo-512.png';
import interLatin from './assets/inter-latin.woff2';
import interVietnamese from './assets/inter-vietnamese.woff2';

const FILES: Record<string, { body: string | ArrayBuffer; type: string }> = {
  'app.css': { body: appCss, type: 'text/css; charset=utf-8' },
  'admin.css': { body: adminCss, type: 'text/css; charset=utf-8' },
  'admin-promo.css': { body: promoCss, type: 'text/css; charset=utf-8' },
  'admin-report.css': { body: reportCss, type: 'text/css; charset=utf-8' },
  'admin-staff.css': { body: staffCss, type: 'text/css; charset=utf-8' },
  'admin-sales.css': { body: salesCss, type: 'text/css; charset=utf-8' },
  'admin-sales.js': { body: salesJs, type: 'text/javascript; charset=utf-8' },
  'admin-bonus.css': { body: bonusCss, type: 'text/css; charset=utf-8' },
  'admin-bonus.js': { body: bonusJs, type: 'text/javascript; charset=utf-8' },
  'admin-push.js': { body: pushJs, type: 'text/javascript; charset=utf-8' },
  'admin-settings.css': { body: settingsCss, type: 'text/css; charset=utf-8' },
  'shop-config.js': { body: shopConfigJs, type: 'text/javascript; charset=utf-8' },
  'admin-promo.js': { body: promoJs, type: 'text/javascript; charset=utf-8' },
  'app.js': { body: appJs, type: 'text/javascript; charset=utf-8' },
  'account.css': { body: accountCss, type: 'text/css; charset=utf-8' },
  'account.js': { body: accountJs, type: 'text/javascript; charset=utf-8' },
  'admin.js': { body: adminJs, type: 'text/javascript; charset=utf-8' },
  'admin-post.css': { body: postCss, type: 'text/css; charset=utf-8' },
  'post-form.js': { body: postJs, type: 'text/javascript; charset=utf-8' },
  'admin-menu.js': { body: adminMenuJs, type: 'text/javascript; charset=utf-8' },
  'order-new.css': { body: orderNewCss, type: 'text/css; charset=utf-8' },
  'order-new.js': { body: orderNewJs, type: 'text/javascript; charset=utf-8' },
  'order-print.css': { body: orderPrintCss, type: 'text/css; charset=utf-8' },
  'order-print.js': { body: orderPrintJs, type: 'text/javascript; charset=utf-8' },
  'order-scan.js': { body: orderScanJs, type: 'text/javascript; charset=utf-8' },
  'scan.css': { body: scanCss, type: 'text/css; charset=utf-8' },
  'scan.js': { body: scanJs, type: 'text/javascript; charset=utf-8' },
  // Chỉ tải khi trình duyệt không có sẵn bộ đọc mã vạch (iPhone, máy tính)
  'zxing.js': { body: zxingJs, type: 'text/javascript; charset=utf-8' },
  'admin-stock.css': { body: stockCss, type: 'text/css; charset=utf-8' },
  'admin-stock.js': { body: stockJs, type: 'text/javascript; charset=utf-8' },
  'product-form.js': { body: productJs, type: 'text/javascript; charset=utf-8' },
  'warranty-scan.js': { body: warrantyScanJs, type: 'text/javascript; charset=utf-8' },
  'webp.js': { body: webpJs, type: 'text/javascript; charset=utf-8' },
  'admin-payment.js': { body: paymentJs, type: 'text/javascript; charset=utf-8' },
  'pwa.js': { body: pwaJs, type: 'text/javascript; charset=utf-8' },
  'ios-install.css': { body: iosCss, type: 'text/css; charset=utf-8' },
  'ios-install.js': { body: iosJs, type: 'text/javascript; charset=utf-8' },
  'favicon.svg': { body: favicon, type: 'image/svg+xml' },
  'placeholder.svg': { body: placeholder, type: 'image/svg+xml' },
  // Phông Inter (giấy phép SIL OFL, xem assets/inter-LICENSE.txt), chỉ gồm chữ Latin và tiếng Việt
  'inter-latin.woff2': { body: interLatin, type: 'font/woff2' },
  'inter-vietnamese.woff2': { body: interVietnamese, type: 'font/woff2' },
  'logo.svg': { body: logoSvg, type: 'image/svg+xml' },
  'logo.png': { body: logo, type: 'image/png' },
  // iPhone tô đen phần trong suốt của biểu tượng, nên dùng bản nền trắng
  'apple-touch-icon.png': { body: touchIcon, type: 'image/png' },
  'logo-512.png': { body: logo512, type: 'image/png' },
};

/** /assets/*: tệp tĩnh đóng gói trong Worker. Đổi nội dung thì tăng ?v= trong layout. */
export const staticAssets = new Hono().get('/:name', (c) => {
  const f = FILES[c.req.param('name')];
  if (!f) return c.notFound();
  return c.body(f.body, 200, { 'Content-Type': f.type, 'Cache-Control': 'public, max-age=604800, s-maxage=2592000' });
});

/** /sw.js phải ở thư mục gốc để có phạm vi toàn site. Không cache lâu để cập nhật nhanh. */
export const serviceWorker = (c: import('hono').Context) => c.body(swJs, 200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' });
