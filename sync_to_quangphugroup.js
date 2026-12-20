const fs = require('fs');
const path = require('path');
const https = require('https');

const BASE_URL = 'https://quangphugroup.com';
const ADMIN_USER = 'quangphu';
const ADMIN_PASS = process.env.ADMIN_PASSWORD; // đặt biến môi trường trước khi chạy
if (!ADMIN_PASS) { console.error('Thiếu ADMIN_PASSWORD'); process.exit(1); }

function request(urlPath, method, data, token) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, BASE_URL);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const req = https.request(url, {
      method: method,
      headers: headers
    }, res => {
      let body = '';
      res.on('data', d => body += d);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, raw: body });
        }
      });
    });

    req.on('error', reject);
    if (data) req.write(JSON.stringify(data));
    req.end();
  });
}

async function main() {
  console.log('=== ĐỒNG BỘ SẢN PHẨM LÊN https://quangphugroup.com ===\n');

  // 1. Đăng nhập lấy Token
  console.log('1. Đang đăng nhập admin...');
  const authRes = await request('/api/admin/auth', 'POST', { username: ADMIN_USER, password: ADMIN_PASS });
  if (!authRes.data?.ok || !authRes.data?.token) {
    console.error('Đăng nhập thất bại:', authRes);
    process.exit(1);
  }
  const token = authRes.data.token;
  console.log('✓ Đăng nhập thành công, nhận token xác thực.');

  // 2. Tải 11 ảnh lên Cloudflare KV
  console.log('\n2. Đang tải 11 hình ảnh sản phẩm lên Cloudflare...');
  const images = [
    'ae-sac-pin-1-5a-ae1500-lr.png',
    'ae-pin-1-5a-ae1500pin.png',
    'ae-pin-3-0a-ae3000pin.png',
    'ae-pin-4-5a-ae4500pin.png',
    'ae-than-may-khoan-55nm-ae6010-lr.png',
    'ae-than-may-khoan-90nm-ae10013-lr.png',
    'ae-than-bulon-350nm-ae35012-lr.png',
    'ae-bo-khoan-pin-21v-55nm-ag6010g5.png',
    'ae-bo-khoan-pin-21v-55nm-ag6010g10.png',
    'ae-bo-khoan-pin-21v-90nm-ae10013g10.png',
    'ae-bo-bulon-380nm-ae35012g10.png'
  ];

  for (const imgName of images) {
    const imgPath = path.join(__dirname, 'images', 'products', imgName);
    if (!fs.existsSync(imgPath)) {
      console.warn(`! Không tìm thấy ảnh: ${imgPath}`);
      continue;
    }
    const buffer = fs.readFileSync(imgPath);
    const base64 = buffer.toString('base64');
    const uploadRes = await request('/api/admin/upload', 'POST', {
      filename: imgName,
      type: 'image/png',
      data: `data:image/png;base64,${base64}`
    }, token);

    if (uploadRes.data?.ok) {
      console.log(`✓ Đã tải ảnh: ${imgName}`);
    } else {
      console.error(`✗ Lỗi tải ảnh ${imgName}:`, uploadRes);
    }
  }

  // 3. Đọc danh sách sản phẩm AE từ local
  console.log('\n3. Đang cập nhật 11 sản phẩm AE vào database website...');
  const localIndex = JSON.parse(fs.readFileSync('_data/products.json', 'utf8')).data;
  const aeProds = localIndex.filter(p => p.sku && (p.sku.startsWith('AE') || p.sku.startsWith('AG')));

  for (const prod of aeProds) {
    const saveRes = await request('/api/admin/products', 'POST', {
      action: 'save',
      data: prod
    }, token);

    if (saveRes.data?.ok) {
      console.log(`✓ Đã lưu sản phẩm [${prod.sku}] ${prod.name}`);
    } else {
      console.error(`✗ Lỗi lưu sản phẩm [${prod.sku}]:`, saveRes);
    }
  }

  // 4. Kiểm tra lại toàn bộ sản phẩm trên https://quangphugroup.com
  console.log('\n4. Đang xác thực lại từ https://quangphugroup.com/api/products...');
  const checkRes = await request('/api/products', 'GET');
  if (Array.isArray(checkRes.data)) {
    const total = checkRes.data.length;
    const aeCount = checkRes.data.filter(p => p.sku && (p.sku.startsWith('AE') || p.sku.startsWith('AG'))).length;
    console.log(`=======================================================`);
    console.log(`Tổng số sản phẩm trên https://quangphugroup.com : ${total}`);
    console.log(`Số sản phẩm thương hiệu AE đã cập nhật          : ${aeCount}/11`);
    console.log(`=======================================================`);
  } else {
    console.log('Phản hồi:', checkRes);
  }
}

main().catch(console.error);
